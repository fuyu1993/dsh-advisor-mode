/*
 * Advisor core — Host-level cross-preset runtime (v1.1.0+; v1.2.0 cleanup).
 *
 * This module holds everything the advisor needs at runtime: the tools
 * (`consult_advisor` / `advisor_models` / `advisor_select`), the protocol
 * prompt section, the change tracker, the periodic / stuck / final review
 * hooks, the pre-execute gates and the runtime controls used by the Host UI.
 *
 * Since v1.1.0 the default `cordis.patch.yml` mounts this once at the Host
 * level, so any preset (Standard, PTC, Minimal, Cordis, a user-defined
 * composition) inherits it, off by default, with per-Agent dynamic tools and
 * protocol text. The Host UI row (`hostUi: true`) is process-wide and does not
 * depend on which preset carries the core.
 *
 * Since v1.2.0 no agent preset is registered by default. Historical
 * `agentPreset: 'advisor'` sessions can opt into the standalone
 * `legacy-preset.patch.yml`. Mounting this module inside a preset remains
 * supported for custom compositions:
 *
 *   - id: advisor
 *     name: '@fuyu1993/dsh-advisor-mode/core'
 *     config:
 *       intervention: hybrid
 *
 * The user's chosen main model keeps every tool and does all the work. A
 * second, user-chosen model — the advisor — reviews the real conversation at
 * key moments and returns read-only advice with no tools, no filesystem, and no
 * shell access.
 *
 * Three intervention modes (inspired by MiniMax Code Advisor Mode):
 *   - `on_demand` (default): exposes `consult_advisor` so the main model asks
 *     the advisor before multi-step work, when stuck, before switching approach,
 *     and before final delivery.
 *   - `proactive`: hides `consult_advisor` from the main model, runs an
 *     automatic mid-task inspection every N steps (default 10; silent on
 *     `NO_CONCERNS`), and runs a final check before completing a turn.
 *   - `hybrid`: keeps `consult_advisor` AND the same runtime backstop, so a
 *     model that stops asking is still caught; an explicit consultation resets
 *     the weighted step counter instead of double-charging.
 *
 * @module dsh-advisor-mode/core
 */

import {
  DEFAULT_INTERVENTION,
  DEFAULT_REVIEW_EVERY_STEPS,
  emptyUsage,
  loadStore,
  recordAdvisorUsage,
  normalizeIntervention,
  normalizeReviewEverySteps,
  normalizeReviewGuidelines,
  normalizeSelection,
  normalizeExcludedPresets,
  isPresetExcluded,
  preferenceStamp,
  publishSessionEvent,
  resolveEffectiveConfig,
  routeLabel,
  registerRuntimeInstance,
  setRuntimeControls,
  setRuntimeDefaults,
  setLiveStatus,
  subscribeSessionEvents,
  getTaskRequirements,
  setTaskBudget,
  setTaskInterval,
  setTaskRequirements,
  setTaskReviews,
  setTaskUsage,
} from './state.js'
import {
  DEFAULT_TIMEOUT_SECONDS,
  ERROR_STREAK_TRIGGER,
  MAX_CONSECUTIVE_FAILURES,
  MAX_TRACKED_DIRTY_CWDS,
  MAX_TRACKED_TASKS,
  clip,
  normalizeReasoningEffortByKind,
  routeIdentity,
  rootIdOfAgent,
  rootSessionIdOf,
  presetIdOfSession,
} from './shared.js'
import { collectDiffStat, collectRepositoryEvidence, DEFAULT_DIFF_BUDGET_CHARS, workspaceFingerprint } from './git.js'
import { estimateCallCostUsd, formatCostUsd, hasCost, normalizeModelPricing } from './pricing.js'
import { normalizeUntrustedProviders, isUntrustedRoute } from './trust.js'
import { createSideChat } from './sidechat.js'
import { buildReportData } from './report.js'
import {
  ADVISOR_SYSTEM_PROMPT,
  FINAL_CHECK_REQUEST,
  MANUAL_CHECK_REQUEST,
  MIDTASK_CHECK_REQUEST,
  MODE_PROTOCOL,
  RUNTIME_TEXT,
  createFeedbackUserMessage,
  createNoticeMessage,
  detectLanguage,
} from './prompts.js'
import { createAdvisorRunner } from './runner.js'
import { createAdvisorGates, highRiskCategories, normalizeGateConfig } from './gates.js'
import { adoptionSummary, dismissChecksForRound, observeToolCall } from './verdict.js'
import { clearRiskSignals, createRiskSignalState, formatRiskTriggers, normalizeRiskSignalConfig, observeRiskSignal } from './signals.js'
import { buildCompactionRequest, createRequirementsState, findCheckpointSummary, findCompactionSummary, formatRequirementsBlock, markRequirementsStale, nextId, replaceUserRequirements, requirementsSnapshot } from './requirements.js'
import { loadSessionHistory, saveSessionHistory, savePersistedRequirements } from './history.js'
import { isSubagentAgent, registerAdvisorTools } from './tools.js'
import { createRollingSummaryState } from './summary.js'

export { redactSecrets } from './prompts.js'
export { consultationOffered } from './tools.js'

export const name = 'advisor-core'
// The core needs the tool registry. It can be mounted inside any preset: the
// composition decides which other tools the main model gets.
export const inject = ['tools']

/** Read one string argument out of an already-parsed tool execution. */
function stringArgument(execution, names) {
  // DSH exposes parsed arguments as `arguments` on a ToolExecution; some hosts
  // and the presentCall path use `args`, so accept either.
  const args = execution?.arguments ?? execution?.args
  if (args === undefined || args === null) return undefined
  if (typeof args === 'string') {
    try {
      return stringArgument({ arguments: JSON.parse(args) }, names)
    } catch {
      return undefined
    }
  }
  if (typeof args !== 'object') return undefined
  for (const name of names) {
    const value = args[name]
    if (typeof value === 'string' && value.trim().length > 0) return value
  }
  return undefined
}

/** The markdown plan an `exit_plan_mode` call is about to present. */
function planArgument(execution) {
  return stringArgument(execution, ['plan'])
}

/** The command text of a shell tool call. */
function shellCommandArgument(execution) {
  return stringArgument(execution, ['command', 'cmd', 'input'])
}

/** Tools that always write files: a successful call dirties the workspace. */
const FILE_MUTATING_TOOLS = new Set([
  'write', 'edit', 'apply_patch', 'str_replace_editor',
  // Office tools were renamed to `document_*` in DSH 0.2.3-alpha.2; the legacy
  // names stay accepted so a resumed older Session still counts as a change.
  'document_render', 'document_convert', 'document_recalculate',
  'office_write', 'office_edit', 'office_render', 'office_convert', 'office_recalculate',
])

/** Shell tools that may or may not write: judged by the repository fingerprint. */
const SHELL_TOOLS = new Set(['bash', 'pwsh', 'terminal_send'])

/**
 * The advisor's own tools. A consultation that re-armed the dirty flag would
 * immediately demand the very same consultation again, and counting it as a
 * review step would make the periodic backstop fire right after the main model
 * already asked — both are wrong, so these cost nothing and change nothing.
 */
const ADVISOR_TOOLS = new Set(['consult_advisor', 'advisor_models', 'advisor_select'])

/**
 * Interactive tools that only touch session state (todos, questions, goals,
 * agent messaging). Marking the workspace dirty for them would demand a
 * pre-delivery review of a change that never happened.
 *
 * Anything not listed here — delegation, MCP tools, image generators, office
 * writers — stays on the conservative side and still counts as a possible
 * change, because it can write files through work this tracker does not see.
 */
const SESSION_ONLY_TOOLS = new Set([
  'todo_write', 'ask_user_question', 'skill', 'present', 'exit_plan_mode',
  'send_message', 'list_agents', 'wait_agent',
  'get_goal', 'create_goal', 'update_goal', 'job_list', 'job_output', 'job_kill',
])

/**
 * Memory plugins keep their store outside the working tree by convention, so
 * saving a memory is session state, not a repository change. Matching the whole
 * prefix keeps this working for whichever memory plugin the user runs.
 */
function isSessionOnlyTool(name) {
  return SESSION_ONLY_TOOLS.has(name) || name.startsWith('memory_')
}

/**
 * Record an unreviewed workspace change.
 *
 * `dirty` survives the finish reminder: it means "the advisor has not looked at
 * this change yet", which is exactly what decides whether a follow-up
 * consultation should carry repository evidence. `nudgedDirty` is the separate
 * bookkeeping that keeps the reminder from repeating for the same change.
 */
function markChanged(state, cwd) {
  state.dirty = true
  state.nudgedDirty = false
  state.mutationRevision = (state.mutationRevision ?? 0) + 1
  if (typeof cwd === 'string' && cwd.length > 0) {
    const revisions = state.dirtyCwdRevisions instanceof Map ? state.dirtyCwdRevisions : (state.dirtyCwdRevisions = new Map())
    revisions.set(cwd, state.mutationRevision)
  }
  // One task can change more than one working tree: a subagent runs in its own
  // worktree while the root session keeps its own cwd, and both writes reach
  // this same root task state. Remember every changed tree, newest last, so the
  // pre-delivery review asks the trees that actually changed for evidence
  // instead of only the root session's cwd. Bounded: git probes cost money.
  if (typeof cwd === 'string' && cwd.length > 0) {
    const cwds = state.dirtyCwds instanceof Set ? state.dirtyCwds : (state.dirtyCwds = new Set())
    // Re-inserting moves the tree to the newest position, so reconciliation
    // never evicts the one that was changed last.
    cwds.delete(cwd)
    cwds.add(cwd)
    while (cwds.size > MAX_TRACKED_DIRTY_CWDS) {
      const oldest = cwds.values().next().value
      if (oldest === undefined) break
      cwds.delete(oldest)
    }
  }
}



/**
 * Step weight per tool family for the periodic counter.
 *
 * Exploration is cheap to police and rarely drifts, so ten reads costing a
 * review would be waste. A write or a failing call is what predictably precedes
 * a wrong result, so those weigh a full step.
 */
const READ_TOOLS = new Set(['read', 'read_image', 'grep', 'glob', 'list_files', 'web_fetch', 'web_search'])







/**
 * Mount the advisor runtime on a Cordis context (NEXT-21).
 *
 * `inject: ['tools']` makes Cordis call this once the tool registry is
 * available, so mounting the core in a preset only requires the one plugin row.
 */
export function apply(ctx, config = {}) {
  applyAdvisorPreset(ctx, config)
}

/**
 * Whether a Cordis context is scoped to a preset revision (v1.1.0).
 *
 * DSH 0.3 tags preset-scoped contexts with a `Symbol("dsh.scope")` carrier;
 * a Host-level plugin runs on an unscoped context. We walk the prototype chain
 * because some wrappers proxy the tag through inheritance.
 */
function hasPresetScope(ctx) {
  let cursor = ctx
  for (let depth = 0; cursor !== null && cursor !== undefined && depth < 12; depth += 1) {
    try {
      for (const symbol of Object.getOwnPropertySymbols(cursor)) {
        if (symbol.description === 'dsh.scope' && cursor[symbol] !== undefined) return true
      }
    } catch {}
    cursor = Object.getPrototypeOf(cursor)
  }
  return false
}

/**
 * Cordis stores the application's root context under this global symbol
 * (exported as `Context.root`). It is not a service: reading `ctx.root` in a
 * plugin context throws `cannot get property "root" without inject`.
 * `Symbol.for` resolves the same root without importing Cordis.
 */
const CORDIS_ROOT = Symbol.for('cordis.root')

/**
 * Process-wide duplicate-mount guard (v1.1.0 / DECOUPLE-2).
 *
 * Keyed by the Cordis root context (`ctx[Context.root]`), which the Host plugin
 * and every preset-scoped child context share. A Host-level instance serves
 * every preset; if one is active, later Host or preset instances on the same
 * Host stand down. A preset instance created before the Host one is asked to
 * stand down when the Host instance registers.
 */
const hostedMounts = new WeakMap()

/** Read the shared Cordis root context; plain-object harnesses keep the fallback. */
function hostRootOf(ctx) {
  return ctx?.[CORDIS_ROOT] ?? ctx?.tools ?? ctx
}

function applyAdvisorPreset(ctx, config = {}) {
  // -------------------------------------------------------------------------
  // v1.1.0 (DECOUPLE-2): Host-level cross-preset mount detection & dedup.
  // -------------------------------------------------------------------------
  const presetScoped = hasPresetScope(ctx)
  const servicePresets = ctx.get?.('agentPresets')
  const hostMounted = !presetScoped && (config.hostMode === true
    || typeof config.defaultEnabled === 'boolean'
    || Array.isArray(config.excludedPresets)
    || servicePresets !== undefined)
  const mountKey = hostRootOf(ctx)
  let hostState = hostedMounts.get(mountKey)
  if (hostState === undefined) {
    hostState = { hostCount: 0, standDown: new Set() }
    hostedMounts.set(mountKey, hostState)
  }
  if (hostMounted) {
    if (hostState.hostCount > 0) {
      try { ctx.logger?.warn?.('advisor-core: already mounted at Host level; skipping duplicate registration') } catch {}
      return
    }
    // A preset-scoped instance mounted before us on this Host steps aside.
    for (const standDown of [...hostState.standDown]) {
      try { standDown() } catch {}
    }
    hostState.hostCount += 1
  } else if (hostState.hostCount > 0) {
    try { ctx.logger?.warn?.('advisor-core: a Host-level instance already serves this Host; skipping preset-level duplicate') } catch {}
    return
  }
  // v1.1.0 (DECOUPLE-2): every registration made by this instance is tracked
  // so a preset-scoped instance created BEFORE the Host-level one can actually
  // stand down (dispose its tools, prompt section, hooks and runtime record)
  // when the Host instance takes over the same Host root.
  let stoodDown = false
  const disposers = []
  const trackEffect = (fn, label) => {
    const dispose = ctx.effect(fn, label)
    if (typeof dispose === 'function') disposers.push(dispose)
    return dispose
  }
  ctx.effect(() => () => {
    if (hostMounted) hostState.hostCount = Math.max(0, hostState.hostCount - 1)
  }, 'advisor-core.mount-count')
  if (!hostMounted) {
    const standDown = () => {
      if (stoodDown) return
      stoodDown = true
      for (const dispose of [...disposers].reverse()) {
        try { dispose() } catch {}
      }
      disposers.length = 0
    }
    hostState.standDown.add(standDown)
    trackEffect(() => () => { hostState.standDown.delete(standDown) }, 'advisor-core.stand-down')
  }


  const timeoutSeconds = Number.isFinite(config.timeoutSeconds) && config.timeoutSeconds > 0
    ? config.timeoutSeconds
    : DEFAULT_TIMEOUT_SECONDS
  const consultOnFinish = config.consultOnFinish ?? true
  const maxConsultations = Number.isInteger(config.maxConsultations) ? config.maxConsultations : 30
  const maxNudges = Number.isInteger(config.maxNudges) ? config.maxNudges : 2
  const maxProactiveEndReviews = Number.isInteger(config.maxProactiveEndReviews) ? config.maxProactiveEndReviews : 3
  const toolResultMaxChars = Number.isInteger(config.toolResultMaxChars) ? config.toolResultMaxChars : 6000
  const adviceMaxChars = Number.isInteger(config.adviceMaxChars) ? config.adviceMaxChars : 12000
  const defaultGuidelines = normalizeReviewGuidelines(config.reviewGuidelines)
  // FEAT-3: optional backup advisor route, tried when the primary route fails
  // with no answer (timeout, transport error, retired route).
  const fallback = normalizeSelection(config.fallback) ?? undefined
  // NEXT-20: providers whose routes receive only the redacted conversation
  // (no diff, no untracked excerpts, no repository rules, no images).
  const untrustedProviders = normalizeUntrustedProviders(config.untrustedProviders)
  // NEXT-13: rolling conversation summary replacing mid-transcript elision.
  // Opt-in for now (the NEXT-23 replay evaluation is the yardstick before it
  // becomes the default); failures degrade to the existing omission markers.
  const rollingSummary = config.rollingSummary === true
  const summaryModel = normalizeSelection(config.summaryModel) ?? undefined
  const summaryMaxChars = Number.isFinite(config.summaryMaxChars) ? Math.round(config.summaryMaxChars) : undefined
  const summaryMaxOutputTokens = Number.isFinite(config.summaryMaxOutputTokens) ? Math.round(config.summaryMaxOutputTokens) : undefined
  const summaryMinAdvance = Number.isFinite(config.summaryMinAdvance) ? Math.round(config.summaryMinAdvance) : undefined
  // FEAT-4: optional token guards. `maxInputTokensPerCall` caps the per-call
  // context budget (useful with very large windows); `maxTaskTokens` pauses
  // automatic reviews and refuses explicit ones once the task ledger crosses it.
  const maxInputTokensPerCall = Number.isFinite(config.maxInputTokensPerCall) && config.maxInputTokensPerCall > 0
    ? Math.max(4_000, Math.round(config.maxInputTokensPerCall))
    : undefined
  const maxTaskTokens = Number.isFinite(config.maxTaskTokens) && config.maxTaskTokens > 0
    ? Math.round(config.maxTaskTokens)
    : undefined
  // NEXT-14: per-model pricing table (USD per million tokens) and an optional
  // task-level estimated-cost cap that pauses automatic reviews like maxTaskTokens.
  const modelPricing = normalizeModelPricing(config.modelPricing)
  const rawCostCap = config.maxTaskCostUsd ?? config.maxTaskCost
  const maxTaskCostUsd = Number.isFinite(rawCostCap) && rawCostCap > 0 ? rawCostCap : undefined
  // NEXT-1: structured <verdict> blocks are requested by default; set
  // `structuredVerdict: false` to keep the old plain-text-only behaviour.
  const structuredVerdict = config.structuredVerdict !== false
  // NEXT-4/NEXT-5: verification cards and change-type focus are on by default.
  const autoVerificationCard = config.autoVerificationCard !== false
  const autoFocusByChangeType = config.autoFocusByChangeType !== false
  // NEXT-3/NEXT-9: anchored requirements and the post-compaction audit are on
  // by default.
  const anchorRequirements = config.anchorRequirements !== false
  const checkAfterCompaction = config.checkAfterCompaction !== false
  // FEAT-7: lightweight review history persistence (on by default).
  const persistHistory = config.persistHistory !== false
  // NEXT-12: early stop on a bare NO_CONCERNS and a smaller output budget for
  // routine periodic check-ins. Both can be switched off; 0/false disables the cap.
  const earlyStopOnNoConcerns = config.earlyStopOnNoConcerns !== false
  const periodicMaxOutputTokens = config.periodicMaxOutputTokens === false || config.periodicMaxOutputTokens === 0
    ? 0
    : Number.isFinite(config.periodicMaxOutputTokens)
      ? Math.min(4_096, Math.max(128, Math.round(config.periodicMaxOutputTokens)))
      : 600
  // NEXT-11: routine periodic check-ins run in the background and deliver
  // their advice at the next pre-step instead of blocking the main model.
  const asyncPeriodicReview = config.asyncPeriodicReview !== false
  // NEXT-7: the review interval adapts to the verdicts — longer after clean
  // check-ins, shorter after a major/blocker. `reviewEverySteps` stays the base.
  const adaptiveInterval = config.adaptiveInterval !== false
  const adaptiveIntervalExpandAfter = Number.isInteger(config.adaptiveIntervalExpandAfter)
    ? Math.min(10, Math.max(1, config.adaptiveIntervalExpandAfter))
    : 2
  const ADAPTIVE_MAX_MULTIPLIER = 3
  const ADAPTIVE_TIGHT_MULTIPLIER = 0.5

  /** Current review interval for a task state and base setting. */
  function effectiveReviewInterval(state, baseSteps) {
    if (!adaptiveInterval) return baseSteps
    const multiplier = typeof state.intervalMultiplier === 'number' ? state.intervalMultiplier : 1
    return Math.max(1, Math.min(100, Math.round(baseSteps * multiplier)))
  }

  /** Publish the adaptive interval when it differs from the base setting. */
  function publishInterval(state, rootId, baseSteps) {
    if (typeof rootId !== 'string' || rootId.length === 0) return
    const effective = effectiveReviewInterval(state, baseSteps)
    if (effective === baseSteps && (state.intervalMultiplier ?? 1) === 1) {
      setTaskInterval(rootId, { base: baseSteps, effective, multiplier: 1 })
    } else {
      setTaskInterval(rootId, { base: baseSteps, effective, multiplier: state.intervalMultiplier ?? 1 })
    }
  }

  /**
   * Feed one settled verdict into the adaptive interval (NEXT-7). Only real
   * verdicts move it: clean check-ins lengthen the interval step by step after
   * `adaptiveIntervalExpandAfter` consecutive NO_CONCERNS, while a major or
   * blocker tightens it to half the base until one clean review clears it.
   */
  function recordAdaptiveVerdict(state, outcome, kind) {
    if (!adaptiveInterval) return
    if (kind === 'plan' || kind === 'risk' || kind === 'compaction') return
    if (outcome === 'unavailable' || outcome === 'interrupted' || outcome === 'minor') return
    if (outcome === 'clean') {
      state.cleanPeriodicStreak = (state.cleanPeriodicStreak ?? 0) + 1
      if ((state.intervalMultiplier ?? 1) < 1) {
        // One clean review ends the tightened period.
        state.intervalMultiplier = 1
        state.cleanPeriodicStreak = 0
        return
      }
      if (state.cleanPeriodicStreak >= adaptiveIntervalExpandAfter) {
        const next = Number(((state.intervalMultiplier ?? 1) * 1.5).toFixed(2))
        state.intervalMultiplier = Math.min(ADAPTIVE_MAX_MULTIPLIER, next)
        // Reset the streak so each further stretch needs K more clean reviews.
        state.cleanPeriodicStreak = 0
      }
      return
    }
    // major / blocker (or any text-bearing verdict): tighten to half the base.
    state.cleanPeriodicStreak = 0
    state.intervalMultiplier = ADAPTIVE_TIGHT_MULTIPLIER
  }
  // NEXT-8: early risk signals that feed the stuck review channel. Each can be
  // switched off individually; `riskSignals: false` disables all four.
  const riskSignals = normalizeRiskSignalConfig(config.riskSignals, {
    thrashEdits: config.riskThrashEdits,
    repeatedCommands: config.riskRepeatedCommands,
    largeDeletionLines: config.riskLargeDeletionLines,
  })
  // FEAT-5: per-review-kind reasoning effort (e.g. periodic: 'low', final: 'high').
  const reasoningEffortByKind = normalizeReasoningEffortByKind(config.reasoningEffortByKind)
  // FEAT-6: the unified-diff character budget (default 24k).
  const diffBudgetChars = Number.isFinite(config.diffBudgetChars)
    ? Math.min(120_000, Math.max(4_000, Math.round(config.diffBudgetChars)))
    : DEFAULT_DIFF_BUDGET_CHARS
  // FEAT-6: custom ignore globs, applied to the diff chunks and to the
  // untracked excerpts before the budget is spent (lockfiles keep their own
  // built-in deprioritisation; credential files keep their masking).
  // FEAT-2: pre-execute gates. The plan gate is on by default (the plan is
  // reviewed before the user is asked to approve it); the high-risk command gate
  // is opt-in because it spends an advisor call mid-task.
  const gateConfig = normalizeGateConfig({
    reviewPlanBeforeExit: config.reviewPlanBeforeExit,
    reviewHighRiskCommands: config.reviewHighRiskCommands,
    highRiskCommandPatterns: config.highRiskCommandPatterns,
    maxPreExecuteDenies: config.maxPreExecuteDenies,
  })
  // FEAT-8: opt-in repository rules file. Off by default, because a repository
  // the user did not write is where a prompt injection would be planted.
  const repoRules = config.loadRepoRules === true
    ? {
        relPath: typeof config.repoRulesPath === 'string' && config.repoRulesPath.trim().length > 0
          ? config.repoRulesPath.trim()
          : '.dsh/advisor-rules.md',
        maxChars: Number.isFinite(config.repoRulesMaxChars) ? Math.round(config.repoRulesMaxChars) : 4_000,
      }
    : undefined
  const ignoreGlobs = Array.isArray(config.ignoreGlobs)
    ? config.ignoreGlobs
      .filter(glob => typeof glob === 'string' && glob.trim().length > 0)
      .slice(0, 64)
      .map(glob => glob.trim().slice(0, 200))
    : []

  // v1.1.0: Host-level mounts default to OFF (installing the plugin must not
  // change any un-enabled session); a preset-mounted/bare harness keeps the
  // historical "advisor preset is on by default" behaviour.
  const configDefaultEnabled = typeof config.defaultEnabled === 'boolean' ? config.defaultEnabled : !hostMounted
  const configExcludedPresets = normalizeExcludedPresets(config.excludedPresets)
  const configDefaults = {
    hostMounted,
    defaultEnabled: configDefaultEnabled,
    excludedPresets: configExcludedPresets,
    selection: normalizeSelection(
      typeof config.provider === 'string' && typeof config.model === 'string'
        ? { provider: config.provider, model: config.model, reasoningEffort: config.reasoningEffort }
        : undefined,
    ),
    intervention: normalizeIntervention(config.intervention) ?? DEFAULT_INTERVENTION,
    reviewEverySteps: normalizeReviewEverySteps(config.reviewEverySteps) ?? DEFAULT_REVIEW_EVERY_STEPS,
    // Published so the dock can state the real per-call limit instead of a
    // hardcoded five minutes.
    timeoutSeconds,
    ...(maxTaskTokens === undefined ? {} : { maxTaskTokens }),
    ...(maxTaskCostUsd === undefined ? {} : { maxTaskCostUsd }),
    ...(repoRules === undefined ? {} : { repoRules: true, repoRulesPath: repoRules.relPath }),
    ...(anchorRequirements ? { anchorRequirements: true } : {}),
    ...(structuredVerdict ? { structuredVerdict: true } : {}),
    ...(fallback === undefined ? {} : { fallback }),
    ...(untrustedProviders.length > 0 ? { untrustedProviders } : {}),
    ...(rollingSummary ? { rollingSummary: true } : {}),
    ...(defaultGuidelines !== undefined && defaultGuidelines.length > 0 ? { reviewGuidelines: defaultGuidelines } : {}),
  }

  // The Host UI half is a separate plugin row and cannot read this preset's
  // config, so publish the resolved defaults through the shared registry: the
  // selector then shows what the runtime will actually do, not a hardcoded guess.
  // The disposer is registered with the instance below so a disposed core
  // withdraws its defaults as well.
  const disposeDefaults = setRuntimeDefaults(configDefaults)

  let cachedStore = loadStore()
  let cachedStamp = preferenceStamp()
  /** Root session id → its live root Agent (bounded; no task state allocated). */
  const agentsByRoot = new Map()
  /** Session object → cached preset id keyed by the durable event-log length. */
  const presetCache = new WeakMap()

  function presetOfSession(session) {
    if (session === undefined || session === null) return undefined
    // Preferred O(1) path: the Host's preset projection (DSH 0.3 does not
    // encourage synchronous full-log snapshotEvents() reads on hot paths).
    try {
      const presets = ctx.get?.('agentPresets')
      if (typeof presets?.presetForSession === 'function') {
        const projected = presets.presetForSession(session)
        if (typeof projected === 'string' && projected.length > 0) return projected
      }
    } catch {
      // Fall through to the event log / header.
    }
    let length = -1
    try { length = session.snapshotEvents?.()?.length ?? -1 } catch {}
    const cached = presetCache.get(session)
    if (cached !== undefined && cached.length === length && length >= 0) return cached.preset
    const preset = presetIdOfSession(session)
    if (length >= 0) presetCache.set(session, { length, preset })
    return preset
  }

  function presetOfAgent(agent) {
    if (agent === undefined || agent === null) return undefined
    const preset = presetOfSession(agent.session)
    if (preset !== undefined) return preset
    const headerPreset = agent.session?.header?.agentPreset
    return typeof headerPreset === 'string' && headerPreset.length > 0 ? headerPreset : undefined
  }

  function freshStore() {
    const next = preferenceStamp()
    if (next !== cachedStamp) {
      cachedStamp = next
      cachedStore = loadStore()
    }
    return cachedStore
  }

  /**
   * Per-task runtime state, keyed by the root session id.
   *   advice              earlier reviews for follow-up checks
   *   consultations       total paid advisor calls made by this task
   *   dirty               workspace changed since the last review/consultation
   *   nudges              on-demand turn-stopping reminders sent
   *   stepsSinceReview    tool-continuation steps since last proactive review
   *   stepsSinceEndCheck  steps executed since last proactive end-of-turn review
   *   proactiveEndReviews proactive end-of-turn reviews performed
   *   declined            user explicitly skipped setup when prompted
   */
  const tasks = new Map()

  /**
   * Root session id → its live root Agent.
   *
   * A review the user triggers from the Dock needs an Agent to read the
   * conversation from, and the Host's own `agents.list()` is not guaranteed on
   * every version, so the runtime remembers the last root Agent it saw.
   */
  function rememberAgent(agent) {
    if (agent === undefined || agent === null) return
    if (agent.session?.header?.parentSession !== undefined) return
    const id = agent.session?.header?.id
    if (typeof id !== 'string' || id.length === 0) return
    agentsByRoot.set(id, agent)
    while (agentsByRoot.size > MAX_TRACKED_TASKS) {
      const oldest = agentsByRoot.keys().next().value
      if (oldest === undefined) break
      agentsByRoot.delete(oldest)
    }
  }

  /**
   * Pure resolution for one Agent: preferences + preset identity + subagent
   * status, WITHOUT allocating per-task state or touching git (v1.1.0).
   */
  function resolvedFor(agent) {
    if (agent === undefined || agent === null) return { enabled: false, enabledScope: 'unagent' }
    let rootId
    try { rootId = rootIdOf(agent) } catch { rootId = undefined }
    return resolveEffectiveConfig(freshStore(), rootId, configDefaults, {
      presetId: presetOfAgent(agent),
      isSubagent: isSubagentAgent(agent),
    })
  }

  /** Whether advisor mode is enabled for one Agent (v1.1.0 zero-cost guard). */
  function isAdvisorEnabled(agent) {
    if (agent === undefined || agent === null) return false
    try {
      return resolvedFor(agent).enabled === true
    } catch {
      return false
    }
  }

  /** Whether a Session is in an excluded preset (default `chat`). */
  function isSessionExcluded(session) {
    return isPresetExcluded(presetOfSession(session), configExcludedPresets)
  }

  /** Whether a root session is enabled from its durable preset + preferences. */
  function isSessionEnabled(session) {
    if (session === undefined || session === null) return false
    if (session.header?.parentSession !== undefined) return false
    const presetId = presetOfSession(session)
    if (isPresetExcluded(presetId, configExcludedPresets)) return false
    const rootId = rootSessionIdOf(ctx, session) ?? session.header?.id
    return resolveEffectiveConfig(freshStore(), rootId, configDefaults, { presetId, isSubagent: false }).enabled === true
  }

  /** Arguments of an observed tool execution: object or JSON string, `arguments` or `args`. */
  function parseObservedArguments(execution) {
    const raw = execution?.arguments ?? execution?.args
    if (raw !== null && typeof raw === 'object') return raw
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw)
        return parsed !== null && typeof parsed === 'object' ? parsed : {}
      } catch {
        return {}
      }
    }
    return {}
  }

  const stateOf = (rootId) => {
    let state = tasks.get(rootId)
    if (state === undefined) {
      state = {
        advice: [],
        consultations: 0,
        dirty: false,
        lastUnavailable: false,
        nudges: 0,
        stepsSinceReview: 0,
        stepsSinceEndCheck: 0,
        lastEndReviewTurn: undefined,
        proactiveEndReviewsInTurn: 0,
        declined: false,
        usage: emptyUsage(),
        // Review history the selector can show: counts plus one-line summaries.
        reviewStats: { reviews: 0, noConcerns: 0, advised: 0, blockers: 0, majors: 0, minors: 0 },
        reviewRecent: [],
        // NEXT-2: checks suggested by earlier reviews and whether the main model
        // actually acted on them.
        adoption: { checks: [] },
        // NEXT-1: round of the latest blocker verdict still awaiting resolution.
        unresolvedBlockerRound: undefined,
        // NEXT-8: early risk-signal history and pending triggers for the stuck channel.
        riskSignals: createRiskSignalState(),
        // FEAT-7: adoption totals restored from disk until the next review
        // rebuilds the checks list (persisted entries carry no check bodies).
        hydratedAdoption: undefined,
        // NEXT-3: anchored user requirements derived by the advisor (user-editable).
        requirements: createRequirementsState(),
        // NEXT-9: between compaction/summary and compaction/end, the pending summary.
        pendingCompactionSummary: undefined,
        // NEXT-13: rolling summary of the oldest transcript entries (in memory only).
        rollingSummary: createRollingSummaryState(),
        // Whether the finish reminder was already sent for the current change:
        // the reminder no longer clears `dirty`, so this keeps it from nagging
        // while still letting a follow-up consultation carry repository evidence.
        nudgedDirty: false,
        // Consecutive advisor calls that produced no verdict (transport error,
        // timeout, retired route). Bounded per turn; never charged to quota.
        consecutiveFailures: 0,
        // Consecutive failed tool calls: a reliable "stuck" signal that reaches
        // the advisor before the plain step counter would.
        errorStreak: 0,
        // The working trees whose unreviewed change the gate already knows
        // about, oldest first (see `markChanged`).
        dirtyCwds: new Set(),
        // The route that was active when the skip state was last settled, so a
        // model switch or a Web-UI re-enable clears a stale `declined` flag and
        // the failure circuit breaker. `undefined` means "not observed yet".
        lastRouteKey: undefined,
        // FEAT-3: consecutive primary-route failures this turn and whether the
        // backup route should now be tried first for the rest of the turn.
        primaryFailures: 0,
        useFallbackForTurn: false,
        // FEAT-4: task token budget reached (automatic reviews pause) and
        // whether the pause has been announced to the model.
        budgetPaused: false,
        budgetNoticed: false,
        // FEAT-6: last successfully reviewed working-tree snapshots per cwd.
        reviewedSnapshots: new Map(),
        // NEXT-11: mutation/error revisions let a background periodic review
        // settle only the work it actually saw: a write or failure that landed
        // while it ran must stay dirty / counted for the next check.
        mutationRevision: 0,
        dirtyCwdRevisions: new Map(),
        errorRevision: 0,
        // NEXT-11: pending background periodic advice delivered at the next pre-step.
        pendingPeriodicNotices: [],
        backgroundPeriodic: { status: 'idle', runId: 0, stepAtStart: undefined, promise: undefined },
        // Incremented on a new user turn / turn end: a late background result
        // from an earlier turn is discarded instead of surfacing stale advice.
        turnGeneration: 0,
        // NEXT-7: adaptive interval state and the base interval it was last
        // adjusted for (a manual change of the base resets the multiplier).
        cleanPeriodicStreak: 0,
        intervalMultiplier: 1,
        lastBaseInterval: undefined,
      }
      // FEAT-7: hydrate from the persisted lightweight history so a Host
      // restart or a reopened session keeps its usage ledger, review stats and
      // anchored requirements.
      let hydrated = false
      // Hydrated ledger figures used when the restored budget pause is published.
      let hydratedTokenSpent = 0
      if (persistHistory) {
        const saved = loadSessionHistory(rootId)
        if (saved !== undefined) {
          hydrated = true
          if (saved.usage !== undefined) state.usage = { ...emptyUsage(), ...saved.usage }
          if (saved.reviewStats !== undefined) {
            state.reviewStats = { reviews: 0, noConcerns: 0, advised: 0, blockers: 0, majors: 0, minors: 0, ...saved.reviewStats }
          }
          if (Array.isArray(saved.recent)) state.reviewRecent = saved.recent.map(entry => ({ ...entry }))
          if (saved.adoption !== null && typeof saved.adoption === 'object') state.hydratedAdoption = { ...saved.adoption }
          if (saved.requirements !== undefined) {
            state.requirements = {
              items: (saved.requirements.items ?? []).map(item => ({ ...item })),
              stale: saved.requirements.stale === true,
              version: saved.requirements.version ?? 0,
              updatedAt: saved.requirements.updatedAt ?? 0,
            }
          }
          // The persisted review count also bounds the consultation quota after
          // a restart; the budget pause is re-derived from the hydrated ledger.
          state.consultations = saved.reviewStats?.reviews ?? 0
          const tokenSpent = (state.usage.input ?? 0) + (state.usage.output ?? 0)
          hydratedTokenSpent = tokenSpent
          const tokenExceeded = typeof maxTaskTokens === 'number' && tokenSpent >= maxTaskTokens
          const costExceeded = typeof maxTaskCostUsd === 'number' && hasCost(state.usage) && state.usage.costUsd >= maxTaskCostUsd
          state.budgetPaused = tokenExceeded || costExceeded
          state.budgetReason = tokenExceeded && costExceeded ? 'both' : costExceeded ? 'cost' : tokenExceeded ? 'tokens' : undefined
        }
      }
      tasks.set(rootId, state)
      // Bounded: a long-lived Host serves many tasks and their history is only
      // useful while the task itself is open.
      if (tasks.size > MAX_TRACKED_TASKS) {
        const oldest = tasks.keys().next().value
        if (oldest !== undefined && oldest !== rootId) tasks.delete(oldest)
      }
      // Publish the hydrated state so a panel opened after a restart sees the
      // restored numbers immediately. A fresh task publishes nothing here: its
      // registries stay empty until a review actually happens.
      if (hydrated) {
        try {
          if (state.usage.calls > 0) setTaskUsage(rootId, state.usage)
          const adoption = state.adoption.checks.length > 0 ? adoptionSummary(state.adoption) : state.hydratedAdoption
          setTaskReviews(rootId, { ...state.reviewStats, ...(adoption === undefined ? {} : { adoption }), recent: state.reviewRecent })
          if (state.requirements.items.length > 0) setTaskRequirements(rootId, requirementsSnapshot(state.requirements))
          if (state.budgetPaused === true) {
            setTaskBudget(rootId, {
              paused: true,
              ...(state.budgetReason === undefined ? {} : { reason: state.budgetReason }),
              ...(typeof maxTaskTokens === 'number' ? { spent: hydratedTokenSpent, limit: maxTaskTokens } : {}),
              ...(typeof maxTaskCostUsd === 'number' ? { costSpent: state.usage.costUsd ?? 0, costLimit: maxTaskCostUsd } : {}),
            })
          }
        } catch {}
      }
    }
    return state
  }

  /** Walk durable parent links so subagents share the root task's advisor & budget. */
  function rootIdOf(agent) {
    return rootIdOfAgent(ctx, agent)
  }

  // The review runner owns the in-flight call registry, the route cache, the
  // model call and `executeReview` (see runner.js).
  const runner = createAdvisorRunner({
    ctx,
    stateOf,
    rootIdOf,
    effectiveFor,
    timeoutSeconds,
    adviceMaxChars,
    toolResultMaxChars,
    diffBudgetChars,
    ignoreGlobs,
    repoRules,
    reasoningEffortByKind,
    maxInputTokensPerCall,
    maxTaskTokens,
    modelPricing,
    maxTaskCostUsd,
    structuredVerdict,
    earlyStopOnNoConcerns,
    periodicMaxOutputTokens,
    autoVerificationCard,
    autoFocusByChangeType,
    anchorRequirements,
    setTaskRequirements,
    persistHistory,
    saveSessionHistory,
    untrustedProviders,
    rollingSummary,
    summaryModel,
    summaryMaxChars,
    summaryMaxOutputTokens,
    summaryMinAdvance,
  })
  const { describeRoute, executeReview, interruptActiveCalls, interruptBackgroundCalls } = runner

  // NEXT-16: the user-facing side conversation (direct questions to the
  // advisor). It shares the route, the redaction path and the usage ledger,
  // but never touches the main transcript, the gate counters or the dock status.
  const sideChat = createSideChat({
    stateOf,
    effectiveFor,
    agentForRoot,
    describeRoute,
    runAdvisor: runner.runAdvisor,
    collectEvidence: collectRepositoryEvidence,
    maxInputTokensPerCall,
    diffBudgetChars,
    ignoreGlobs,
    fallback,
    untrustedProviders,
    estimateCost: (callSelection, usage) => estimateCallCostUsd(modelPricing, callSelection, usage),
    recordUsage: (rootId, callSelection, result, durationMs, unavailable, costUsd) => {
      const sideState = stateOf(rootId)
      recordAdvisorUsage(sideState.usage, {
        kind: 'sidechat',
        usage: result.usage,
        durationMs,
        truncated: result.truncated,
        unavailable,
        ...(costUsd === undefined ? {} : { costUsd }),
      })
      setTaskUsage(rootId, sideState.usage)
      runner.refreshTaskBudget(rootId, sideState)
      if (persistHistory) {
        try {
          saveSessionHistory(rootId, {
            usage: sideState.usage,
            reviewStats: sideState.reviewStats,
            adoption: adoptionSummary(sideState.adoption),
            recent: sideState.reviewRecent,
            requirements: requirementsSnapshot(sideState.requirements),
          })
        } catch {
          // Persistence is best effort.
        }
      }
    },
  })

  /**
   * NEXT-18: gather everything the Markdown report needs for one task. The
   * diff stat covers every working tree the task changed (or the session cwd).
   */
  async function exportReport(rootId, options = {}) {
    const agent = agentForRoot(rootId)
    const effective = agent === undefined ? undefined : effectiveFor(agent)
    const state = stateOf(rootId)
    const cwd = agent?.session?.header?.cwd
    const cwds = state.dirtyCwds instanceof Set && state.dirtyCwds.size > 0 ? [...state.dirtyCwds] : (typeof cwd === 'string' ? [cwd] : [])
    const stats = await Promise.all(cwds.map(tree => collectDiffStat(tree, undefined, { ignoreGlobs, maxChars: 4_000 }).catch(() => undefined)))
    const sections = stats.map((stat, index) => stat === undefined ? undefined
      : (cwds.length > 1 ? `### ${cwds[index]}\n${stat}` : stat)).filter(Boolean)
    return buildReportData(rootId, state, effective, {
      locale: options.locale === 'en' ? 'en' : 'zh',
      diffStat: sections.join('\n\n'),
    })
  }

  /** The side conversation control surface used by the Host UI routes. */
  function askSideChat(rootId, options) {
    if (typeof rootId !== 'string' || rootId.length === 0) return Promise.resolve({ ok: false, status: 400, error: 'sessionId is required' })
    return sideChat.ask(rootId, options)
  }
  function getSideChat(rootId) {
    if (typeof rootId !== 'string' || rootId.length === 0) return { messages: [], busy: false }
    return sideChat.snapshot(rootId)
  }
  function clearSideChat(rootId) {
    if (typeof rootId !== 'string' || rootId.length === 0) return { ok: false, status: 400, error: 'sessionId is required' }
    return sideChat.clear(rootId)
  }
  function cancelSideChat(rootId) {
    if (typeof rootId !== 'string' || rootId.length === 0) return { ok: false, status: 400, error: 'sessionId is required' }
    return sideChat.cancel(rootId)
  }

  const tools = registerAdvisorTools({
    ctx,
    trackEffect,
    maxConsultations,
    collectDiffStat,
    adviceMaxChars,
    timeoutSeconds,
    stateOf,
    effectiveFor,
    resolvedFor,
    getStore: freshStore,
    setStore: (store) => {
      cachedStore = store
      cachedStamp = preferenceStamp()
    },
    describeRoute,
    executeReview,
    liveAgents,
  })
  const { offerConsultation, syncAgentTools, syncAllAgents: syncToolsOnly } = tools

  const gates = createAdvisorGates({
    ctx,
    stateOf,
    effectiveFor,
    executeReview,
    gateConfig,
    maxConsultations,
  })

  /** The live root Agent for a task, needed to run a review the user asked for. */
  function agentForRoot(rootId) {
    if (typeof rootId !== 'string' || rootId.length === 0) return undefined
    for (const candidate of liveAgents()) {
      if (candidate === undefined || candidate === null) continue
      if (isSubagentAgent(candidate)) continue
      try {
        if (rootIdOf(candidate) === rootId) return candidate
      } catch {
        // An Agent disposed mid-walk simply does not match.
      }
    }
    return agentsByRoot.get(rootId)
  }

  /**
   * FEAT-1: run one review because the user asked for it.
   *
   * Works in every intervention mode without switching it, and is a human
   * override: it bypasses `declined`, the failure breaker and a paused token
   * budget (only the task's consultation limit still applies).
   */
  function triggerManualReview(rootId, options = {}) {
    const agent = agentForRoot(rootId)
    if (agent === undefined) {
      return { ok: false, status: 409, error: 'no live session is available to review' }
    }
    const effective = effectiveFor(agent)
    if (effective.enabled !== true) {
      return { ok: false, status: 409, error: 'advisor mode is disabled for this session' }
    }
    const selection = effective.activeSelection
    if (selection === undefined) {
      return { ok: false, status: 400, error: 'no advisor model is selected for this session' }
    }
    const state = stateOf(effective.rootId ?? rootId)
    // A background periodic check never blocks a user-requested review: the
    // manual review supersedes it (executeReview cancels background calls).
    if (runner.hasActiveCall(effective.rootId ?? rootId, { foregroundOnly: true })) {
      return { ok: false, status: 409, error: 'an advisor review is already running' }
    }
    if (state.consultations >= maxConsultations) {
      return { ok: false, status: 429, error: `this task already used its ${maxConsultations} advisor consultations` }
    }

    const question = typeof options.question === 'string' && options.question.trim().length > 0
      ? clip(options.question.trim(), 1_000)
      : undefined
    const cwd = agent.session?.header?.cwd
    const request = [
      '[review requested by the user from the advisor panel]',
      ...cwd === undefined ? [] : [`Working directory: ${cwd}`],
      question ?? 'The user asked for a review of the current progress. Check the work so far against their request.',
      '',
      MANUAL_CHECK_REQUEST,
    ].join('\n')

    // Start the review and answer immediately: the browser dismisses its busy
    // state and the result arrives through the live status, SSE and reviews.
    void executeReview({
      agent,
      selection,
      systemPrompt: ADVISOR_SYSTEM_PROMPT,
      requestText: request,
      kind: 'manual',
      signal: undefined,
      withEvidence: true,
    }).then((reviewed) => {
      if (reviewed.interrupted || reviewed.unavailable || reviewed.noConcerns || reviewed.text.length === 0) return
      // NEXT-1: a "minor" verdict is recorded, never pushed at the model.
      if (reviewed.severity === 'minor') return
      try {
        const runtimeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
        const badge = reviewed.severity === 'blocker' ? '[BLOCKER] ' : ''
        agent.steer(createNoticeMessage(
          `${badge}[Advisor manual review (${routeLabel(reviewed.provider ?? selection.provider, reviewed.model ?? selection.model)})]\n\n${clip(reviewed.text, adviceMaxChars)}`,
          runtimeText.manualSummary(reviewed.model ?? selection.model),
        ))
      } catch {
        // Steering is best effort: the live banner already carries the advice.
      }
    }).catch(() => {
      // The live status reports the failure; a detached review never rejects.
    })
    return { ok: true, status: 202 }
  }

  /**
   * NEXT-3: replace the anchored requirement list from the settings panel.
   * Every submitted item is pinned as user-authored and never overwritten by a
   * later advisor merge.
   */
  function updateRequirements(rootId, items) {
    if (typeof rootId !== 'string' || rootId.length === 0) return { ok: false, status: 400, error: 'sessionId is required' }
    const state = stateOf(rootId)
    const incoming = Array.isArray(items) ? items : []
    // Every submitted item was invalid: keep the previous list untouched.
    if (incoming.length > 0 && incoming.every(item => typeof item === 'string' ? item.trim().length === 0 : (typeof item !== 'object' || item === null || typeof item.text !== 'string' || item.text.trim().length === 0))) {
      return { ok: true, status: 200 }
    }
    replaceUserRequirements(state.requirements, incoming)
    setTaskRequirements(rootId, requirementsSnapshot(state.requirements))
    if (persistHistory) {
      try {
        savePersistedRequirements(rootId, requirementsSnapshot(state.requirements))
      } catch {
        // Best effort.
      }
    }
    return { ok: true, status: 200 }
  }

  /**
   * NEXT-9: audit a freshly compacted history against the anchored
   * requirements. Runs detached and quietly; skipped unless there is a list,
   * a summary, and an available advisor within budget/quota.
   */
  function triggerCompactionAudit(rootId, summary, agent) {
    if (!checkAfterCompaction || anchorRequirements === false) return
    if (typeof summary !== 'string' || summary.trim().length === 0) return
    const state = stateOf(rootId)
    if (state.requirements.items.length === 0) return
    const effective = effectiveFor(agent)
    if (effective.activeSelection === undefined) return
    if (state.declined || state.budgetPaused === true) return
    if (state.consultations >= maxConsultations) return
    if (state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) return
    if (runner.hasActiveCall(rootId)) return
    const request = buildCompactionRequest(state.requirements, summary)
    void executeReview({
      agent,
      selection: effective.activeSelection,
      systemPrompt: ADVISOR_SYSTEM_PROMPT,
      requestText: request,
      kind: 'compaction',
      signal: undefined,
      withEvidence: false,
      trigger: 'compaction',
    }).then((reviewed) => {
      if (reviewed.interrupted || reviewed.unavailable || reviewed.noConcerns || reviewed.text.length === 0) return
      if (reviewed.severity === 'minor') return
      try {
        const runtimeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
        const heading = reviewed.severity === 'blocker' ? '[BLOCKER — post-compaction check]' : '[Advisor post-compaction check]'
        agent.steer(createNoticeMessage(
          `${heading}\n\n${clip(reviewed.text, adviceMaxChars)}\n\nSome user requirements may have been lost in the compaction summary; verify them against the requirements list.`,
          runtimeText.compactionSummary(reviewed.model ?? effective.activeSelection.model),
        ))
      } catch {
        // Steering is best effort: the history entry already records the result.
      }
    }).catch(() => {})
  }

  /**
   * NEXT-15: the user adopted or dismissed one round of advisor advice.
   *
   * Records the stance on the review entry, applies its gate consequences
   * (dismissing a round releases any unresolved blocker flag and marks that
   * round's pending checks as dismissed) and writes a REAL user message into
   * the main conversation, so the choice becomes a requirement the main model
   * and future reviews see. The message is sent with `agent.followup` when
   * available, falling back to `agent.steer`.
   */
  function decideFeedback(rootId, options = {}) {
    const round = options.round
    const action = options.action === 'adopt' ? 'adopt' : options.action === 'dismiss' ? 'dismiss' : undefined
    if (typeof rootId !== 'string' || rootId.length === 0) return { ok: false, status: 400, error: 'sessionId is required' }
    if (!Number.isInteger(round) || round <= 0) return { ok: false, status: 400, error: 'round must be a positive integer' }
    if (action === undefined) return { ok: false, status: 400, error: 'action must be adopt or dismiss' }
    if (options.excerpt !== undefined && typeof options.excerpt !== 'string') return { ok: false, status: 400, error: 'excerpt must be a string' }
    const agent = agentForRoot(rootId)
    if (agent === undefined) return { ok: false, status: 409, error: 'no live session is available' }
    const state = stateOf(rootId)
    const entry = [...state.reviewRecent].reverse().find(item => item.round === round)
    if (entry === undefined) return { ok: false, status: 404, error: `no review round ${round} is recorded for this task` }
    const userAction = action === 'adopt' ? 'adopted' : 'dismissed'
    // Validate delivery capability before anything is mutated.
    const deliver = typeof agent.followup === 'function' ? 'followup' : typeof agent.steer === 'function' ? 'steer' : undefined
    if (deliver === undefined) return { ok: false, status: 409, error: 'this session cannot accept a new message right now' }
    let language = 'zh'
    try {
      language = detectLanguage(agent.session?.deriveMessages?.() ?? [])
    } catch {}
    const excerpt = typeof options.excerpt === 'string' && options.excerpt.trim().length > 0
      ? options.excerpt.trim()
      : (entry.summary ?? '')
    // Write the user's message FIRST: if the queue rejects it, nothing is
    // recorded, no blocker is released and the caller sees the failure.
    try {
      const message = createFeedbackUserMessage(action === 'adopt' ? 'adopt' : 'dismiss', round, excerpt, language)
      if (deliver === 'followup') agent.followup(message)
      else agent.steer(message)
    } catch (error) {
      return { ok: false, status: 409, error: error instanceof Error ? error.message : String(error) }
    }

    const now = Date.now()
    entry.userAction = userAction
    entry.userActionAt = now
    if (action === 'dismiss') {
      // Dismissing a round is an explicit human decision: it releases the forced
      // pre-delivery re-check for that blocker and stops pending checks from
      // being treated as outstanding.
      if (state.unresolvedBlockerRound === round) state.unresolvedBlockerRound = undefined
      if (state.adoption !== undefined) {
        dismissChecksForRound(state.adoption, round, now)
        state.hydratedAdoption = undefined
      }
    }
    // Either stance may change what the task must (or must not) do, so the
    // anchored requirements are re-checked at the next review.
    const staleChanged = markRequirementsStale(state.requirements)
    try {
      setTaskReviews(rootId, {
        ...state.reviewStats,
        adoption: adoptionSummary(state.adoption),
        recent: state.reviewRecent,
      })
      if (staleChanged) setTaskRequirements(rootId, requirementsSnapshot(state.requirements))
    } catch {}
    if (persistHistory) {
      try {
        saveSessionHistory(rootId, {
          usage: state.usage,
          reviewStats: state.reviewStats,
          adoption: adoptionSummary(state.adoption),
          recent: state.reviewRecent,
          requirements: requirementsSnapshot(state.requirements),
        })
      } catch {
        // Persistence is best effort.
      }
    }
    return {
      ok: true,
      status: 200,
      round,
      action: userAction,
      queued: true,
      reviews: {
        ...state.reviewStats,
        adoption: adoptionSummary(state.adoption),
        recent: state.reviewRecent,
      },
    }
  }

  /** FEAT-1: abort the in-flight advisor review because the user clicked cancel. */
  function cancelReview(rootId) {
    if (typeof rootId !== 'string' || rootId.length === 0) return { ok: false, status: 400, error: 'sessionId is required' }
    const cancelled = interruptActiveCalls(rootId, 'user_cancel')
    return cancelled ? { ok: true, status: 200 } : { ok: false, status: 409, error: 'no advisor review is running' }
  }

  // Publish the controls for the Host UI half, which owns the buttons.
  // NEXT-21: also register this mounted core as a runtime instance so a Host
  // running several advisor-enabled presets routes each task to its owner.
  /**
   * v1.1.0: re-sync every Agent's tool set after an enable/disable/mode
   * change and stop any in-flight advisor work for sessions that just turned
   * off. `targetRootId` limits it to one task when known.
   */
  function syncAfterPreferenceChange(targetRootId) {
    const seen = new Set()
    const agents = [...liveAgents(), ...agentsByRoot.values()]
    for (const agent of agents) {
      if (agent === undefined || agent === null || seen.has(agent)) continue
      seen.add(agent)
      try {
        const rootId = rootIdOf(agent)
        if (targetRootId !== undefined && rootId !== targetRootId) continue
        syncAgentTools(agent)
        if (isSubagentAgent(agent)) continue
        if (!isAdvisorEnabled(agent) && tasks.has(rootId)) {
          interruptActiveCalls(rootId, 'user_cancel')
          const state = tasks.get(rootId)
          if (state !== undefined) state.pendingPeriodicNotices = []
          setLiveStatus(rootId, undefined)
        }
      } catch {
        // A disposed or half-constructed Agent must not break the toggle.
      }
    }
    // Keep the plain "live agents" loop for hosts where ctx.agents appears later.
    if (targetRootId === undefined) syncToolsOnly()
  }

  const controls = {
    cancelReview,
    triggerManualReview,
    updateRequirements,
    askSideChat,
    getSideChat,
    clearSideChat,
    cancelSideChat,
    decideFeedback,
    exportReport,
    syncAllAgents: syncAfterPreferenceChange,
  }
  trackEffect(() => {
    const disposeControls = setRuntimeControls(controls)
    const disposeInstance = registerRuntimeInstance({
      controls,
      defaults: configDefaults,
      hostMounted,
      hasSession: (rootId) => tasks.has(rootId) || agentsByRoot.has(rootId),
    })
    return () => {
      disposeInstance()
      disposeControls()
      if (typeof disposeDefaults === 'function') disposeDefaults()
    }
  }, 'advisor-mode.controls')

  // v1.1.0: any preference write (UI toggle, /select, another runtime) emits
  // a config event; re-sync tools/hooks immediately instead of waiting for the
  // next step or poll.
  trackEffect(() => subscribeSessionEvents((event) => {
    if (event?.config === true) {
      try { syncAfterPreferenceChange(typeof event.sessionId === 'string' && event.sessionId.length > 0 ? event.sessionId : undefined) } catch {}
    }
  }), 'advisor-mode.config-sync')

  /** Pick the pause notice that matches the cap the task actually reached. */
  function budgetNoticeText(runtimeText, state) {
    // The runner records the active signature (`paused|reason`); the hydrated
    // pause only stores the reason, so both sources are checked.
    const reason = state.budgetReason ?? (typeof state.budgetSignature === 'string' ? state.budgetSignature.split('|')[1] : undefined)
    if (reason === 'cost' || reason === 'both') {
      const costPart = runtimeText.costBudgetNotice(formatCostUsd(state.usage?.costUsd ?? 0), formatCostUsd(maxTaskCostUsd))
      if (reason === 'cost') {
        return { body: costPart, summary: runtimeText.costBudgetNoticeSummary }
      }
      return { body: `${runtimeText.budgetNotice}\n${costPart}`, summary: runtimeText.costBudgetNoticeSummary }
    }
    return { body: runtimeText.budgetNotice, summary: runtimeText.budgetNoticeSummary }
  }

  function effectiveFor(agent) {
    const rootId = rootIdOf(agent)
    const store = freshStore()
    const resolved = resolveEffectiveConfig(store, rootId, configDefaults, {
      presetId: presetOfAgent(agent),
      isSubagent: isSubagentAgent(agent),
    })
    // selection === null means user explicitly disabled advisor ("None");
    // `resolved.enabled === false` (v1.1.0) disables the whole capability for
    // the session without discarding the saved model.
    const activeSelection = resolved.selection === null || resolved.enabled !== true ? undefined : resolved.selection
    if (rootId !== undefined && resolved.enabled === true) {
      const state = stateOf(rootId)
      // Keep `null` (None) distinct from `undefined` (not chosen): only a real
      // transition between usable routes may clear the skip/breaker state.
      const nextRoute = routeIdentity(resolved.selection)
      const previousRoute = state.lastRouteKey
      state.lastRouteKey = nextRoute
      // A skip/timeout must hold until the user actually changes the route: an
      // unchanged route is not evidence that the advisor was re-enabled. A real
      // change to a usable route also proves the new one is healthy enough to
      // try, so the failure breaker resets within the same turn.
      if (previousRoute !== undefined && previousRoute !== nextRoute
        && nextRoute !== 'none' && nextRoute !== 'unset') {
        state.declined = false
        state.consecutiveFailures = 0
        state.lastUnavailable = false
        state.primaryFailures = 0
        state.useFallbackForTurn = false
        // NEXT-7: a new advisor route starts from the plain base interval.
        state.cleanPeriodicStreak = 0
        state.intervalMultiplier = 1
      }
    }
    return {
      ...resolved,
      rootId,
      activeSelection,
      ...(fallback === undefined ? {} : { fallback }),
      ...(maxTaskCostUsd === undefined ? {} : { maxTaskCostUsd }),
      ...(untrustedProviders.length > 0 ? { untrustedProviders } : {}),
    }
  }

  /**
   * Whether the session is in plan mode.
   *
   * Plan mode keeps the same tool catalog, so exploration and unfinished edits
   * are expected there: the step counter must not interrupt it. In the shipped
   * preset, `planMode` lives inside an isolated Cordis group, so we also read
   * the durable `plan/mode` session event as a fallback.
   */
  function planModeActive(agent) {
    const planMode = ctx.get('planMode')
    if (planMode !== undefined) {
      try {
        if (typeof planMode.get === 'function') {
          const value = planMode.get(agent)
          if (value === true) return true
          if (value !== null && typeof value === 'object' && value.active === true) return true
        }
      } catch {
        // Fall through to the session event log.
      }
    }
    try {
      const events = agent?.session?.snapshotEvents?.()
      if (Array.isArray(events)) {
        for (let index = events.length - 1; index >= 0; index -= 1) {
          const event = events[index]
          if (event?.type === 'plan/mode') {
            return event.data?.active === true
          }
        }
      }
    } catch {
      // Unknown session shape: stay conservative and keep reviewing.
    }
    return false
  }

  /** Agents currently registered with the Host (used to refresh the tool gate). */
  function liveAgents() {
    try {
      const agents = ctx.get('agents')
      return agents?.list?.() ?? []
    } catch {
      return []
    }
  }

  // ---------------------------------------------------------------------------
  // Prompt section
  // ---------------------------------------------------------------------------

  // v1.1.0 (DECOUPLE-3): a per-Agent dynamic section. Disabled sessions get an
  // empty string (zero admitted blocks, zero tokens, safe for complete presets).
  // `retirement` explains why the instructions vanish when the Host disposes
  // this row; ordinary on/off transitions are tracked by the system prompt
  // service itself (we deliberately leave `replacement` unset so both
  // directions get the right built-in notice).
  trackEffect(() => {
    const systemPrompt = ctx.get('systemPrompt')
    if (systemPrompt === undefined) return () => {}
    return systemPrompt.section({
      name: 'advisor-mode-protocol',
      order: 120,
      retirement: 'Advisor mode has been turned off for this session. Its instructions no longer apply.',
      text: (context) => {
        const agent = context?.agent
        return agent !== undefined && isAdvisorEnabled(agent) ? MODE_PROTOCOL : ''
      },
    })
  }, 'advisor-mode.protocol')


  // ---------------------------------------------------------------------------
  // Lifecycle: change tracking, proactive periodic review, and finish checks
  // ---------------------------------------------------------------------------

  // A main-model switch changes whether the advisor still offers a second
  // opinion, and the selector's hint has to say so. DSH 0.3 does not forward
  // `model/selection` to the browser, so the Host pushes a config event over the
  // stream the selector already listens to instead of waiting for the next poll.
  trackEffect(() => ctx.on('session/event', (session, event) => {
    const sessionId = session?.header?.id
    if (typeof sessionId !== 'string' || sessionId.length === 0) return
    if (event?.type === 'agent-preset/selected') {
      // The preset changed: drop the cached id, re-sync every Agent and let the
      // Host UI re-read the new availability.
      try { presetCache.delete(session) } catch {}
      syncAfterPreferenceChange()
      publishSessionEvent({ sessionId, config: true })
      return
    }
    if (event?.type === 'model/selection') {
      publishSessionEvent({ sessionId, config: true })
      return
    }
    // NEXT-9: a compaction finished. The summary event is cached until the end
    // marker, then one detached audit compares it against the anchored
    // requirements. Subagents and failed compactions are skipped.
    // A subagent's own history compaction is not the root conversation's: its
    // requirements list lives with the parent, so the event is ignored entirely.
    if (session?.header?.parentSession !== undefined) return
    // v1.1.0 zero-overhead guard: disabled/excluded sessions allocate nothing.
    if (event?.type === 'compaction/summary' || event?.type === 'compaction/end') {
      if (!isSessionEnabled(session)) return
    }
    if (event?.type === 'compaction/summary') {
      const summary = event.data?.summary ?? event.data?.text ?? event.data?.content
      if (typeof summary === 'string' && summary.length > 0) {
        try { stateOf(sessionId).pendingCompactionSummary = summary } catch {}
      }
      return
    }
    if (event?.type === 'compaction/end') {
      const failed = event.data?.error !== undefined || event.data?.ok === false || event.data?.status === 'error' || event.data?.status === 'failed' || event.data?.aborted === true
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId
      const state = stateOf(rootId)
      const summary = state.pendingCompactionSummary ?? findCompactionSummary(session) ?? findCheckpointSummary(agentForRoot(rootId)?.session?.deriveMessages?.() ?? [])
      state.pendingCompactionSummary = undefined
      if (failed) return
      const agent = agentForRoot(rootId)
      if (agent === undefined || isSubagentAgent(agent)) return
      if (agent.session?.header?.parentSession !== undefined) return
      triggerCompactionAudit(rootId, summary, agent)
    }
  }, { global: true }), 'advisor-mode.model-selection')

  // Cancel any in-flight advisor call immediately when the user sends a new message.
  trackEffect(() => ctx.on('agent/inbox/inserted', ({ agent, message }) => {
    if (agent === undefined) return
    // v1.1.0 zero-overhead guard: disabled sessions allocate no task state.
    if (!isAdvisorEnabled(agent)) return
    if (message?.role === 'user' && message?.source?.kind === 'user') {
      const rootId = rootIdOf(agent)
      // NEXT-11: a background periodic check belongs to the previous state of
      // the conversation; a new user message drops its pending notice.
      const state = stateOf(rootId)
      state.pendingPeriodicNotices = []
      state.turnGeneration = (state.turnGeneration ?? 0) + 1
      interruptActiveCalls(rootId, 'user_message')
      // A new user message starts a new turn: the backup-route stickiness from
      // the previous turn must not carry over, and any plan approval cache is
      // stale once the user has spoken again.
      state.primaryFailures = 0
      state.useFallbackForTurn = false
      // NEXT-7: a new user message may change direction, so do not keep an
      // artificially long interval from the earlier work; a tightened interval
      // stays until a clean review clears it.
      state.cleanPeriodicStreak = 0
      if ((state.intervalMultiplier ?? 1) > 1) state.intervalMultiplier = 1
      // NEXT-3: a new user message may add or change requirements, so the
      // anchored list is marked possibly stale until the next review updates it.
      if (markRequirementsStale(state.requirements)) setTaskRequirements(rootId, requirementsSnapshot(state.requirements))
      // `budgetNoticed` is deliberately NOT reset: the token budget is a task
      // cap, so its pause is announced once for the whole task.
      if (state.preExecGate !== undefined) {
        state.preExecGate.planHash = undefined
        state.preExecGate.planDenies = 0
      }
    }
  }), 'advisor-mode.user-interrupt')

  // Remember the live root Agent per task so a user-triggered review can find
  // the conversation to read (FEAT-1).
  trackEffect(() => ctx.on('agent/created', ({ agent }) => {
    rememberAgent(agent)
    syncAgentTools(agent)
  }), 'advisor-mode.agent-index')
  trackEffect(() => ctx.on('agent/disposed', ({ agent }) => {
    if (agent === undefined || agent === null) return
    const rootId = rootIdOf(agent)
    if (rootId !== undefined && agentsByRoot.get(rootId) === agent) agentsByRoot.delete(rootId)
  }), 'advisor-mode.agent-disposed')

  // FEAT-2: review a plan before it is submitted to the user, and (opt-in)
  // pre-check a high-risk shell command. Both fail open: a missing, failing or
  // interrupted advisor never blocks the call, and an upstream deny/ask decision
  // is preserved untouched.
  trackEffect(() => ctx.on('tools/pre-execute', async (execution, next) => {
    const agent = execution?.agent
    // v1.1.0 zero-overhead guard: disabled sessions never evaluate gates or
    // run anything; pass straight through to the next policy handler.
    if (agent !== undefined) {
      if (isSubagentAgent(agent) || !isAdvisorEnabled(agent)) {
        return typeof next === 'function' ? await next() : { kind: 'allow' }
      }
    }
    const upstream = typeof next === 'function' ? await next() : { kind: 'allow' }
    const decision = upstream ?? { kind: 'allow' }
    if (decision.kind === 'deny' || decision.kind === 'cancel') return decision
    if (agent === undefined) return decision
    if (execution.signal?.aborted) return { kind: 'cancel' }

    const wantsPlan = gateConfig.reviewPlanBeforeExit && execution.name === 'exit_plan_mode'
    const wantsRisk = gateConfig.reviewHighRiskCommands && SHELL_TOOLS.has(execution.name)
    if (!wantsPlan && !wantsRisk) return decision

    try {
      if (wantsPlan) {
        const plan = planArgument(execution)
        if (plan === undefined) return decision
        const verdict = await gates.reviewPlan(agent, plan, execution.signal)
        // The turn was cancelled while the plan was under review: cancel the
        // call rather than letting it reach the user for approval.
        if (execution.signal?.aborted) return { kind: 'cancel' }
        if (verdict.ok) return decision
        return { kind: 'deny', reason: verdict.reason }
      }
      const command = shellCommandArgument(execution)
      if (command === undefined) return decision
      // Only commands that actually look hazardous spend a review.
      const categories = highRiskCategories(command, gateConfig.highRiskCommandPatterns)
      if (categories.length === 0) return decision
      const verdict = await gates.reviewRisk(agent, command, execution.signal)
      if (execution.signal?.aborted) return { kind: 'cancel' }
      if (verdict.ok) return decision
      return { kind: 'deny', reason: verdict.reason }
    } catch {
      // Never block a tool call on an unexpected gate failure.
      return decision
    }
  }), 'advisor-mode.pre-execute')

  trackEffect(() => ctx.on('tools/execute', async (execution, next) => {
    const agent = execution.agent
    if (agent === undefined) {
      return await next()
    }
    // The advisor's own tools never change the workspace. Counting them would
    // re-arm the dirty flag right after a consultation and demand the same
    // review again, so they are settled before any bookkeeping happens.
    if (ADVISOR_TOOLS.has(execution.name)) {
      return await next()
    }
    // v1.1.0 zero-overhead guard: disabled sessions allocate no task state and
    // never run a git workspace fingerprint. Subagents of an ENABLED root do
    // count (their writes must mark the parent dirty), so they fall through
    // with the root's enabled state below.
    if (!isAdvisorEnabled(agent)) {
      // A subagent's own preferences resolve off (FIX-4); check its root's
      // enabled state before deciding it is unmonitored.
      let rootEnabled = false
      if (isSubagentAgent(agent)) {
        try {
          // Walk all the way to the root task (handles nested subagents too).
          const rootId = rootIdOf(agent)
          const rootSession = rootId === undefined ? undefined : ctx.get?.('sessions')?.get?.(rootId)
          const rootPreset = rootSession === undefined ? presetOfAgent(agent) : presetOfSession(rootSession)
          rootEnabled = resolveEffectiveConfig(freshStore(), rootId, configDefaults, {
            presetId: rootPreset,
            isSubagent: false,
          }).enabled === true
        } catch {
          rootEnabled = false
        }
      }
      if (!rootEnabled) return await next()
    }
    // A completed plan review (`exit_plan_mode` ran, whatever the user
    // answered) ends that gate round: the next plan is reviewed on its own
    // merits instead of inheriting the previous deny count.
    if (execution.name === 'exit_plan_mode') {
      const planState = stateOf(rootIdOf(agent))
      if (planState.preExecGate !== undefined) {
        planState.preExecGate.planHash = undefined
        planState.preExecGate.planDenies = 0
        planState.preExecGate.planApprovedHash = undefined
      }
    }
    const rootId = rootIdOf(agent)
    const state = stateOf(rootId)
    const isWrite = FILE_MUTATING_TOOLS.has(execution.name)
    const isShell = SHELL_TOOLS.has(execution.name)
    // Reads and session-only interactions are exploration, not change.
    const isReadLike = READ_TOOLS.has(execution.name) || isSessionOnlyTool(execution.name)
    const cwd = agent.session?.header?.cwd

    // Sample before a shell call only while THIS tree is still believed clean.
    // Another worktree's change must not turn every later shell call in a clean
    // tree into an unprovable one: the probe fails closed, so it would record a
    // tree that never changed and could evict the one that did.
    const cwdKnownDirty = typeof cwd === 'string'
      && state.dirtyCwds instanceof Set
      && state.dirtyCwds.has(cwd)
    const sampleBefore = isShell && cwd !== undefined && !cwdKnownDirty
    const before = sampleBefore ? await workspaceFingerprint(cwd, execution.signal).catch(() => undefined) : undefined

    const result = await next()

    // NEXT-2/NEXT-8: both trackers expect a parsed argument object; the host
    // may hand us `args`, or `arguments` as a JSON string.
    const observedArguments = parseObservedArguments(execution)
    // NEXT-2: adopt the observed call against the checks earlier advice asked
    // for. Both passing and failing runs count: running the suggested check and
    // seeing it fail is acting on the advice.
    observeToolCall(state.adoption, {
      name: execution.name,
      arguments: observedArguments,
      isError: result?.isError === true,
      at: Date.now(),
    })
    if (state.adoption !== undefined) {
      const summary = adoptionSummary(state.adoption)
      if (summary.total > 0) {
        state.hydratedAdoption = undefined
        setTaskReviews(rootId, { ...state.reviewStats, adoption: summary, recent: state.reviewRecent })
      }
    }
    // NEXT-8: record risk signals on the same completed call (thrash, repeated
    // commands, a large deletion, or a critical-path modification).
    observeRiskSignal(state.riskSignals, riskSignals, {
      name: execution.name,
      arguments: observedArguments,
      isError: result?.isError === true,
      at: Date.now(),
    })

    if (result?.isError === true) {
      // A failing call repeats the same mistake until something interrupts the
      // loop, so it counts double and feeds the stuck signal.
      state.errorStreak += 1
      state.errorRevision = (state.errorRevision ?? 0) + 1
      state.stepsSinceEndCheck += 1
      state.stepsSinceReview += isReadLike ? 0.5 : 2
      return result
    }
    state.errorStreak = 0

    // Exploration is not progress toward a wrong result; a write is.
    if (!isWrite && isReadLike) {
      state.stepsSinceEndCheck += 1
      state.stepsSinceReview += 0.5
      return result
    }

    state.stepsSinceEndCheck += 1
    state.stepsSinceReview += 1

    if (isWrite) {
      markChanged(state, cwd)
      return result
    }

    if (isShell && cwd !== undefined) {
      // A shell call is judged by what it left on disk. Without a comparable
      // sample (no git, no cwd) the conservative answer is "assume it changed".
      if (before === undefined) {
        markChanged(state, cwd)
        return result
      }
      const after = await workspaceFingerprint(cwd, execution.signal).catch(() => undefined)
      if (after !== undefined && after === before) return result
      markChanged(state, cwd)
      return result
    }

    markChanged(state, cwd)
    return result
  }), 'advisor-mode.change-tracker')

  /** Build the notice that delivers background periodic advice at the next step. */
  function deferredPeriodicNotice(item, agent, step) {
    const reviewed = item.reviewed
    const selection = item.selection
    const reviewedRoute = routeLabel(reviewed.provider ?? selection.provider, reviewed.model ?? selection.model)
    const fallbackNote = reviewed.usedFallback === true ? ' — backup route' : ''
    const badge = reviewed.severity === 'blocker' ? '[BLOCKER] ' : ''
    const truncNote = reviewed.truncated ? '\n\n[Note: advisor output reached token limit and was truncated.]' : ''
    const header = `${badge}[Advisor periodic review — based on step ${item.step} (started in the background; delivered at step ${step}) (${reviewedRoute}${fallbackNote})]`
    const note = `Note: this check ran in the background from the state at step ${item.step}; later steps may already have addressed a point — verify before acting on it.`
    const runtimeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
    return createNoticeMessage(
      `${header}\n\n${clip(reviewed.text, adviceMaxChars)}${truncNote}\n\n${note}`,
      runtimeText.periodicDeferredSummary(item.step, reviewed.model ?? selection.model),
    )
  }

  /**
   * NEXT-11: start a routine periodic review in the background. The main model
   * keeps working; a major/blocker verdict is queued and delivered as a notice
   * at the next pre-step, while NO_CONCERNS and minor verdicts stay silent.
   * Returns undefined when another advisor call is already running.
   */
  function startBackgroundPeriodic({ agent, selection, request, step, trigger, state }) {
    if (state.backgroundPeriodic?.status === 'running' || runner.hasActiveCall(rootIdOf(agent))) return false
    const runId = (state.backgroundPeriodic?.runId ?? 0) + 1
    const turnGen = state.turnGeneration ?? 0
    const backgroundPeriodic = { status: 'running', runId, stepAtStart: step, promise: undefined }
    state.backgroundPeriodic = backgroundPeriodic
    state.rootIdForInterval = rootIdOf(agent)
    // Do NOT forward the pre-step signal: that signal is aborted when the step
    // or turn ends, which would cancel the very background check we just
    // started. A new user message, a Dock cancel, a newer blocking review and
    // the end of the turn each cancel it explicitly instead.
    const promise = executeReview({
      agent,
      selection,
      systemPrompt: ADVISOR_SYSTEM_PROMPT,
      requestText: request,
      kind: 'periodic',
      step,
      signal: undefined,
      background: true,
      trigger,
    }).then((reviewed) => {
      if (state.turnGeneration !== turnGen) return
      if (reviewed.superseded === true || reviewed.interrupted || reviewed.unavailable) return
      // NEXT-7: a settled check-in feeds the adaptive interval (clean ones
      // lengthen it, findings tighten it); only findings are delivered.
      if (reviewed.noConcerns) recordAdaptiveVerdict(state, 'clean', 'periodic')
      else if (reviewed.severity === 'minor') recordAdaptiveVerdict(state, 'minor', 'periodic')
      else if (reviewed.text.length > 0) recordAdaptiveVerdict(state, 'findings', 'periodic')
      if (state.lastBaseInterval !== undefined) publishInterval(state, state.rootIdForInterval, state.lastBaseInterval)
      if (reviewed.noConcerns || reviewed.text.length === 0) return
      if (reviewed.severity === 'minor') return
      state.pendingPeriodicNotices.push({ step, reviewed, selection, createdAt: Date.now() })
      while (state.pendingPeriodicNotices.length > 2) state.pendingPeriodicNotices.shift()
    }).catch(() => {
      // A detached review never blocks or rejects the main model.
    }).finally(() => {
      if (state.backgroundPeriodic === backgroundPeriodic) {
        backgroundPeriodic.status = 'idle'
        backgroundPeriodic.promise = undefined
      }
    })
    backgroundPeriodic.promise = promise
    return true
  }

  trackEffect(() => ctx.on('agent/pre-step', async (payload, next) => {
    // The mode lives in preferences the UI can change at any time, so every
    // proposed step re-derives this Agent's consultation tool set. This is
    // pure resolution (no task state, no git).
    const agent = payload?.agent
    if (agent === undefined) return await next()
    // Remember the live root Agent even when disabled (bounded pointer only),
    // so enabling mid-conversation and pressing "Review now" finds it at once.
    rememberAgent(agent)
    syncAgentTools(agent)
    // v1.1.0 zero-overhead guard: disabled sessions pass straight through.
    if (!isAdvisorEnabled(agent)) return await next()
    const decision = await next()
    if (!decision || decision.kind !== 'enter') return decision
    if (agent.session?.header?.parentSession !== undefined) return decision
    if (payload.signal?.aborted) return decision

    try {
      const effective = effectiveFor(agent)
      const state = stateOf(effective.rootId)
      const selection = effective.activeSelection
      const deliver = (messages) => (messages.length === 0 ? decision : { ...decision, messages: [...(decision.messages ?? []), ...messages] })

      // NEXT-11: deliver advice from a background periodic check finished since
      // the last step. Even if this step would not start a new check (mode
      // switched, budget paused, interval not reached), a completed verdict
      // from the current turn is still worth handing to the main model.
      const deferred = []
      if (state.pendingPeriodicNotices.length > 0) {
        const queued = state.pendingPeriodicNotices.splice(0)
        // Already-paid background advice is delivered even when this review was
        // the last allowed consultation (quota is checked before STARTING a
        // new check, never before delivering a finished verdict). Explicitly
        // disabled/declined advisors drop it, same as a fresh check would not run.
        if (selection !== undefined && !state.declined) {
          for (const item of queued) deferred.push(deferredPeriodicNotice(item, agent, payload.step))
        }
      }

      // `hybrid` keeps the on-demand tool and adds this runtime backstop, so a
      // main model that stopped asking still gets caught.
      if (effective.intervention === 'on_demand') return deliver(deferred)
      if (selection === undefined) return deliver(deferred)
      if (state.declined || state.consultations >= maxConsultations) return deliver(deferred)
      if (state.budgetPaused === true) {
        // FEAT-4: the task token budget is reached; automatic check-ins stop
        // and the model is told once, so it knows to finish with its own
        // judgement instead of waiting for a review that will not come.
        if (state.budgetNoticed !== true) {
          state.budgetNoticed = true
          const runtimeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
          const notice = budgetNoticeText(runtimeText, state)
          deferred.push(createNoticeMessage(notice.body, notice.summary))
        }
        return deliver(deferred)
      }
      if (state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        // The route is broken this turn; retrying every step burns tokens with
        // no verdict. A new turn resets the streak.
        state.stepsSinceReview = 0
        return deliver(deferred)
      }

      // Step weight is accumulated per tool call in the change tracker (reads
      // cost less, writes and failures cost more); this only decides whether the
      // accumulated drift is enough to interrupt.
      const failedStreak = state.errorStreak
      const triggeredRisks = state.riskSignals.pendingTriggers
      const riskTriggered = triggeredRisks.length > 0
      const stuck = failedStreak >= ERROR_STREAK_TRIGGER || riskTriggered
      // NEXT-7: a manually changed base interval starts the adaptation afresh.
      if (state.lastBaseInterval !== effective.reviewEverySteps) {
        state.lastBaseInterval = effective.reviewEverySteps
        state.cleanPeriodicStreak = 0
        state.intervalMultiplier = 1
      }
      state.rootIdForInterval = effective.rootId
      // Publish the current adaptive interval so an open panel can show it.
      publishInterval(state, effective.rootId, effective.reviewEverySteps)
      const reviewInterval = effectiveReviewInterval(state, effective.reviewEverySteps)
      if (!stuck && state.stepsSinceReview < reviewInterval) return deliver(deferred)
      // Planning explores before acting: keep the step counter from firing
      // during it, while a real failure streak or a risk signal still gets caught.
      // The plan is reviewed at the pre-delivery check before it is presented.
      if (!stuck && planModeActive(agent)) return deliver(deferred)

      // The counters are NOT cleared here: a review that is interrupted or
      // cannot reach the advisor produced no verdict, so the drift it was sent
      // to check is still unreviewed. A successful review settles them itself
      // (`executeReview`); until then the next step retries within the failure
      // budget instead of silently dropping the check.
      const cwd = agent.session.header.cwd
      const stuckReason = failedStreak >= ERROR_STREAK_TRIGGER
        ? `${failedStreak} consecutive tool calls have failed`
        : formatRiskTriggers(triggeredRisks).replace(/^Early-review triggers detected by the runtime: /, '').replace(/\.$/, '')
      const request = [
        stuck
          ? `[mid-task periodic review at step ${payload.step}: ${stuckReason}]`
          : `[mid-task periodic review at step ${payload.step}]`,
        ...cwd === undefined ? [] : [`Working directory: ${cwd}`],
        ...(riskTriggered ? ['', formatRiskTriggers(triggeredRisks)] : []),
        ...state.advice.length === 0 ? [] : [
          '',
          'Earlier advice in this task:',
          ...state.advice.slice(-2).map(item => `[round ${item.round}] ${item.text}`),
        ],
        '',
        MIDTASK_CHECK_REQUEST,
      ].join('\n')

      const trigger = stuck ? (failedStreak >= ERROR_STREAK_TRIGGER ? `failure streak: ${failedStreak}` : `risk: ${triggeredRisks.map(item => item.kind).join(', ')}`) : undefined

      // NEXT-11: routine periodic check-ins run in the background by default;
      // stuck checks (failure streak / risk signals) stay synchronous so a
      // compounding failure is caught before the next action.
      if (!stuck && asyncPeriodicReview) {
        startBackgroundPeriodic({ agent, selection, request, step: payload.step, trigger, state })
        return deliver(deferred)
      }

      const reviewed = await executeReview({
        agent,
        selection,
        systemPrompt: ADVISOR_SYSTEM_PROMPT,
        requestText: request,
        kind: stuck ? 'stuck' : 'periodic',
        step: payload.step,
        signal: payload.signal,
        trigger,
      })
      // A real verdict settles the risk signals; an interrupted or failed review
      // keeps them so the next step retries within the failure budget.
      if (!reviewed.interrupted && !reviewed.unavailable) clearRiskSignals(state.riskSignals)
      // NEXT-7: a stuck review that found something tightens the interval; a
      // clean one behaves like any other clean check-in.
      if (!reviewed.interrupted && !reviewed.unavailable) {
        if (reviewed.noConcerns) recordAdaptiveVerdict(state, 'clean', stuck ? 'stuck' : 'periodic')
        else if (reviewed.severity === 'minor') recordAdaptiveVerdict(state, 'minor', stuck ? 'stuck' : 'periodic')
        else if (reviewed.text.length > 0) recordAdaptiveVerdict(state, 'findings', stuck ? 'stuck' : 'periodic')
        publishInterval(state, effective.rootId, effective.reviewEverySteps)
      }

      if (reviewed.interrupted || reviewed.unavailable || reviewed.noConcerns || reviewed.text.length === 0) {
        return deliver(deferred)
      }

      // NEXT-1: a "minor" verdict is recorded in history and the live status
      // only; it never interrupts the main model.
      if (reviewed.severity === 'minor') return deliver(deferred)
      const truncNote = reviewed.truncated ? '\n\n[Note: advisor output reached token limit and was truncated.]' : ''
      const reviewedRoute = routeLabel(reviewed.provider ?? selection.provider, reviewed.model ?? selection.model)
      const fallbackNote = reviewed.usedFallback === true ? ' — backup route' : ''
      const badge = reviewed.severity === 'blocker' ? '[BLOCKER] ' : ''
      const noticeText = `${badge}[Advisor periodic review — step ${payload.step} (${reviewedRoute}${fallbackNote})]\n\n${clip(reviewed.text, adviceMaxChars)}${truncNote}`
      const runtimeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
      const summary = (stuck ? runtimeText.stuckSummary : runtimeText.periodicSummary)(payload.step, reviewed.model ?? selection.model)
      const notice = createNoticeMessage(noticeText, summary)
      return deliver([...deferred, notice])
    } catch {
      // Never block a main-model step if periodic review throws unexpectedly.
      return decision
    }
  }), 'advisor-mode.periodic-review')

  /** Hand any queued background periodic notices to the live agent directly. */
  function flushDeferredPeriodic(agent, state) {
    if (!Array.isArray(state.pendingPeriodicNotices) || state.pendingPeriodicNotices.length === 0) return
    const queued = state.pendingPeriodicNotices.splice(0)
    for (const item of queued) {
      try {
        agent.steer(deferredPeriodicNotice(item, agent, item.step))
      } catch {
        // Steering is best effort; the live banner already carries the advice.
      }
    }
  }

  trackEffect(() => ctx.on('agent/turn-stopping', async ({ agent, turn, signal }) => {
    if (agent === undefined || agent.session?.header?.parentSession !== undefined) return
    // v1.1.0 zero-overhead guard: disabled/excluded sessions allocate nothing.
    if (!isAdvisorEnabled(agent)) return
    rememberAgent(agent)
    const effective = effectiveFor(agent)
    const selection = effective.activeSelection
    const state = stateOf(effective.rootId)

    if (turn !== undefined && turn !== state.lastEndReviewTurn) {
      state.lastEndReviewTurn = turn
      // NEXT-11: a background check started before this turn end is stale now.
      state.turnGeneration = (state.turnGeneration ?? 0) + 1
      state.proactiveEndReviewsInTurn = 0
      // The nudge budget is per turn: a long session must not exhaust it in its
      // first task and then never remind again.
      state.nudges = 0
      // A new turn may reach the advisor through a recovered route.
      state.consecutiveFailures = 0
      // Backup-route stickiness is per turn: a new turn gives the primary route
      // a fresh chance.
      state.primaryFailures = 0
      state.useFallbackForTurn = false
      // The task token budget, once reached, is not re-announced every turn.
    }

    // NEXT-11: the turn is ending; a background periodic check has nothing
    // left to report into. Supersede it quietly (it never spends quota or a
    // failure), and hand any queued advice to the model below if no blocking
    // pre-delivery review will cover the same state.
    interruptBackgroundCalls(effective.rootId, 'superseded')

    if (selection === undefined || state.declined) {
      // Advisor disabled / user declined: queued advice from earlier in the
      // turn is dropped, consistent with the pre-step gate.
      state.pendingPeriodicNotices = []
      return
    }
    if (state.consultations >= maxConsultations) {
      // Quota exhausted: no new blocking review may start, but advice that
      // already finished and was paid for is still handed to the model.
      flushDeferredPeriodic(agent, state)
      return
    }

    // FEAT-4: once the task token budget is reached, automatic pre-delivery
    // reviews and finish nudges stop, and the pause is announced once for the
    // whole task (not once per turn).
    if (state.budgetPaused === true) {
      flushDeferredPeriodic(agent, state)
      if (state.budgetNoticed !== true) {
        state.budgetNoticed = true
        const runtimeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
        const notice = budgetNoticeText(runtimeText, state)
        agent.steer(createNoticeMessage(notice.body, notice.summary))
      }
      return
    }

    // NEXT-1: a BLOCKER verdict returned by an earlier review (an on_demand
    // `consult_advisor` call, a periodic check, or a previous final review)
    // must not be bypassed by simply closing the turn. That verdict cleared
    // `dirty`, so the normal pre-delivery trigger would stay silent; here a
    // resolution check is forced instead, bounded by the per-turn review budget
    // and the failure circuit breaker. It applies to every intervention mode.
    if (state.unresolvedBlockerRound !== undefined) {
      if (state.proactiveEndReviewsInTurn >= maxProactiveEndReviews) { flushDeferredPeriodic(agent, state); return }
      if (state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) { flushDeferredPeriodic(agent, state); return }
      // The blocking pre-delivery re-check covers the state a queued periodic
      // notice would report, so drop the older notice to avoid duplicates.
      state.pendingPeriodicNotices = []
      try {
        const cwd = agent.session.header.cwd
        const request = [
          `[pre-delivery re-check: review round ${state.unresolvedBlockerRound} returned a BLOCKER verdict that has not been resolved]`,
          ...cwd === undefined ? [] : [`Working directory: ${cwd}`],
          ...state.advice.length === 0 ? [] : [
            '',
            'Earlier advice in this task (check each point: adopted, reasonably rejected, or ignored):',
            ...state.advice.slice(-3).map(item => `[round ${item.round}] ${item.text}`),
          ],
          '',
          FINAL_CHECK_REQUEST,
        ].join('\n')

        const reviewed = await executeReview({
          agent,
          selection,
          systemPrompt: ADVISOR_SYSTEM_PROMPT,
          requestText: request,
          kind: 'final',
          signal,
          withEvidence: true,
          trigger: `unresolved blocker from round ${state.unresolvedBlockerRound}`,
        })
        if (!reviewed.interrupted && !reviewed.unavailable) state.proactiveEndReviewsInTurn += 1

        if (reviewed.interrupted || reviewed.unavailable || reviewed.noConcerns || reviewed.text.length === 0) {
          return
        }
        // A minor verdict is recorded only and never blocks delivery.
        if (reviewed.severity === 'minor') return
        const truncNote = reviewed.truncated ? '\n\n[Note: advisor output reached token limit and was truncated.]' : ''
        const reviewedRoute = routeLabel(reviewed.provider ?? selection.provider, reviewed.model ?? selection.model)
        const fallbackNote = reviewed.usedFallback === true ? ' — backup route' : ''
        const isBlocker = reviewed.severity === 'blocker'
        const heading = isBlocker
          ? `[BLOCKER — advisor pre-delivery review (${reviewedRoute}${fallbackNote})]`
          : `[Advisor pre-delivery review (${reviewedRoute}${fallbackNote})]`
        const closing = isBlocker
          ? 'This is a BLOCKER verdict: do NOT deliver yet. Fix or verify the issue above first, then consult the advisor again before reporting completion.'
          : 'The earlier BLOCKER was not confirmed resolved; address any missing requirement or unverified check above before delivering your final answer.'
        const noticeText = `${heading}\n\n${clip(reviewed.text, adviceMaxChars)}${truncNote}\n\n${closing}`
        const runtimeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
        agent.steer(createNoticeMessage(noticeText, runtimeText.finalSummary(reviewed.model ?? selection.model)))
      } catch {
        // Never block turn completion on an unexpected advisor error.
      }
      return
    }

    if (effective.intervention !== 'on_demand') {
      if (!state.dirty && state.stepsSinceEndCheck === 0) {
        flushDeferredPeriodic(agent, state)
        return
      }
      if (state.proactiveEndReviewsInTurn >= maxProactiveEndReviews) { flushDeferredPeriodic(agent, state); return }
      if (state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) { flushDeferredPeriodic(agent, state); return }
      // A blocking pre-delivery review supersedes any queued periodic notice.
      state.pendingPeriodicNotices = []

      try {
        const cwd = agent.session.header.cwd
        const request = [
          '[pre-delivery periodic review before closing the turn]',
          ...cwd === undefined ? [] : [`Working directory: ${cwd}`],
          ...state.advice.length === 0 ? [] : [
            '',
            'Earlier advice in this task (check each point: adopted, reasonably rejected, or ignored):',
            ...state.advice.slice(-3).map(item => `[round ${item.round}] ${item.text}`),
          ],
          '',
          FINAL_CHECK_REQUEST,
        ].join('\n')

        const reviewed = await executeReview({
          agent,
          selection,
          systemPrompt: ADVISOR_SYSTEM_PROMPT,
          requestText: request,
          kind: 'final',
          signal,
          withEvidence: true,
        })

        // Only a real verdict consumes this turn's pre-delivery budget: an
        // interrupted or unavailable call must not use up one of the limited
        // checks, or a transient outage would leave the turn effectively
        // unreviewed. The failure circuit breaker still stops a retry storm.
        if (!reviewed.interrupted && !reviewed.unavailable) state.proactiveEndReviewsInTurn += 1

        if (reviewed.interrupted || reviewed.unavailable || reviewed.noConcerns || reviewed.text.length === 0) {
          return
        }

        // NEXT-1: a "minor" verdict is recorded only; it must not interrupt delivery.
        if (reviewed.severity === 'minor') return
        const truncNote = reviewed.truncated ? '\n\n[Note: advisor output reached token limit and was truncated.]' : ''
        const reviewedRoute = routeLabel(reviewed.provider ?? selection.provider, reviewed.model ?? selection.model)
        const fallbackNote = reviewed.usedFallback === true ? ' — backup route' : ''
        const isBlocker = reviewed.severity === 'blocker'
        const heading = isBlocker
          ? `[BLOCKER — advisor pre-delivery review (${reviewedRoute}${fallbackNote})]`
          : `[Advisor pre-delivery review (${reviewedRoute}${fallbackNote})]`
        const closing = isBlocker
          ? 'This is a BLOCKER verdict: do NOT deliver yet. Fix or verify the issue above first, then consult the advisor again before reporting completion.'
          : 'Address any missing requirement or unverified check above before delivering your final answer.'
        const noticeText = `${heading}\n\n${clip(reviewed.text, adviceMaxChars)}${truncNote}\n\n${closing}`
        const runtimeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
        agent.steer(createNoticeMessage(noticeText, runtimeText.finalSummary(reviewed.model ?? selection.model)))
      } catch {
        // Never block turn completion on an unexpected advisor error.
      }
      return
    }

    flushDeferredPeriodic(agent, state)
    if (!consultOnFinish) return
    if (!state.dirty || state.nudgedDirty || state.lastUnavailable || state.nudges >= maxNudges) return
    if (state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) return
    state.nudges += 1
    // `dirty` stays set on purpose: the consultation the reminder asks for must
    // still see that the workspace has unreviewed changes and carry the diff.
    state.nudgedDirty = true
    const nudgeText = RUNTIME_TEXT[detectLanguage(agent.session.deriveMessages())]
    agent.steer(createNoticeMessage(
      'Before this turn closes: the workspace changed and the advisor has not reviewed it. Call `consult_advisor` now with the real checks you ran as `evidence`, then address anything it raises. If you declined the advisor for this task, or the advisor is unavailable, say so and finish.',
      nudgeText.nudgeSummary,
    ))
  }), 'advisor-mode.turn-stopping')
}
