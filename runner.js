/*
 * Advisor mode — the review runner.
 *
 * Owns the per-task in-flight call registry (so a user message or a Dock click
 * can interrupt the current review), the route metadata cache, the model call
 * with streaming progress, and `executeReview` which turns the live session
 * into one redacted, budgeted advisor request and settles the task's counters
 * only on a real verdict.
 *
 * @module dsh-advisor-mode/runner
 */

import {
  getLiveStatus,
  recordAdvisorUsage,
  routeLabel,
  setLiveStatus,
  setTaskBudget,
  setTaskReviews,
  setTaskUsage,
} from './state.js'
import {
  MAX_CONSECUTIVE_FAILURES,
  clip,
  routeIdentity,
  selectionForKind,
} from './shared.js'
import { collectRepositoryEvidence } from './git.js'
import { isUntrustedRoute, RESTRICTED_ROUTE_NOTE } from './trust.js'
import { estimateCallCostUsd, hasCost } from './pricing.js'
import { fitTranscript, fitTranscriptWithSummary, transcriptBudgetOf, transcriptEntries } from './transcript.js'
import { createRollingSummarizer, createRollingSummaryState } from './summary.js'
import {
  VERDICT_FORMAT_REQUEST,
  formatRepoRulesBlock,
  isNoConcerns,
  readRepoRules,
  redactSecrets,
} from './prompts.js'
import {
  adoptionSummary,
  observeToolCall,
  parseAdvisorReply,
  pendingBlockerChecks,
  recordSuggestedChecks,
} from './verdict.js'
import {
  detectChangeFocus,
  extractVerificationCard,
  formatChangeFocusBlock,
  formatVerificationCard,
} from './signals.js'
import {
  REQUIREMENTS_EXTRACT_REQUEST,
  formatRequirementsBlock,
  mergeAdvisorRequirements,
  parseRequirementsPayload,
  requirementsSnapshot,
} from './requirements.js'

/** How long one resolved route's metadata stays reusable. */
const ROUTE_INFO_TTL_MS = 60_000
/** A Host that cannot describe a route quickly must not delay the review. */
const ROUTE_INFO_TIMEOUT_MS = 2_000
const ROUTE_INFO_CACHE_LIMIT = 32
/** Working trees whose last-reviewed snapshot one task may remember. */
const MAX_TRACKED_REVIEW_SNAPSHOTS = 16

/**
 * NEXT-12: whether a partial streamed answer is already known to be nothing
 * more than the bare NO_CONCERNS token.
 *
 * Only trailing whitespace after the complete token (optionally with a final
 * period or exclamation mark) counts: `NO_CONCERNS_FOUND`, `NO_CONC` or a
 * sentence that continues on the same chunk are never cut short. Aborting at
 * this point therefore keeps the verdict while skipping the padding a model
 * may otherwise append after it.
 */
export function shouldEarlyStopNoConcerns(answer) {
  if (typeof answer !== 'string') return false
  // A newline or more than one trailing whitespace character separates the
  // bare token from whatever follows: a single trailing space may still be the
  // prefix of `NO_CONCERNS but ...`, so it waits for the next delta.
  return /^\s*NO_CONCERNS(?:[.!])?(?:\s*\n\s*|\s{2,})$/i.test(answer)
}

/** Whether a stopped stream is the deliberate NO_CONCERNS early stop. */
function isBareNoConcernsAnswer(answer) {
  return /^\s*NO_CONCERNS(?:[.!])?\s*$/i.test(answer)
}

/**
 * Keep at most one small output cap from the route config while preserving the
 * phase effort, so the dispatched options equal the prepared config.
 */
export function buildStreamConfig(callConfig, maxTokens) {
  if (typeof maxTokens !== 'number' || !Number.isFinite(maxTokens) || maxTokens <= 0) return { ...callConfig }
  const requested = Math.round(maxTokens)
  const existing = typeof callConfig?.maxTokens === 'number' && callConfig.maxTokens > 0 ? callConfig.maxTokens : undefined
  return { ...callConfig, maxTokens: existing === undefined ? requested : Math.min(existing, requested) }
}

/**
 * NEXT-22: build the public `advisor/reviewed` event payload.
 *
 * The event is a contract for other plugins (workflow, dashboards, audit
 * logs). It deliberately carries metadata only — never the transcript, the
 * diff, the advisor reply or its summary. Free-form check fields are redacted
 * and clipped, and every array/object is a fresh copy so a listener cannot
 * mutate the runtime's own state.
 *
 * @param input - settled review facts.
 * @returns the JSON-serializable event payload.
 */
export function buildReviewedEvent(input) {
  const numberOrUndefined = value => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
  const rawChecks = Array.isArray(input?.checks) ? input.checks : []
  const checks = rawChecks.slice(0, 8).map((check) => {
    const item = {
      id: String(check?.id ?? ''),
      type: String(check?.type ?? 'command'),
      target: clip(redactSecrets(String(check?.target ?? '')), 200),
    }
    if (typeof check?.path === 'string' && check.path.length > 0) item.path = clip(redactSecrets(check.path), 160)
    if (typeof check?.lines === 'string' && check.lines.length > 0) item.lines = clip(check.lines, 32)
    if (typeof check?.reason === 'string' && check.reason.length > 0) item.reason = clip(redactSecrets(check.reason), 160)
    return item
  })
  const rawUsage = input?.usage
  const usage = {}
  if (rawUsage !== null && typeof rawUsage === 'object') {
    for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']) {
      const value = numberOrUndefined(rawUsage[key])
      if (value !== undefined) usage[key] = value
    }
  }
  const costUsd = numberOrUndefined(input?.costUsd)
  if (costUsd !== undefined) usage.costUsd = costUsd
  return {
    ...(typeof input?.sessionId === 'string' && input.sessionId.length > 0 ? { sessionId: input.sessionId } : {}),
    kind: input?.kind,
    severity: input?.severity,
    checks,
    usage,
    round: input?.round,
    noConcerns: input?.noConcerns === true,
    provider: input?.provider,
    model: input?.model,
    usedFallback: input?.usedFallback === true,
    ...(input?.restricted === true ? { restricted: true } : {}),
    ...(typeof input?.trigger === 'string' && input.trigger.length > 0 ? { trigger: input.trigger } : {}),
    durationMs: numberOrUndefined(input?.durationMs) ?? 0,
    at: numberOrUndefined(input?.at) ?? Date.now(),
  }
}

/**
 * Build the review runner for one preset instance.
 *
 * @param deps - `{ ctx, stateOf, rootIdOf, effectiveFor, timeoutSeconds, adviceMaxChars, toolResultMaxChars }`.
 * @returns `{ describeRoute, runAdvisor, executeReview, trackActiveCall, interruptActiveCalls, hasActiveCall }`.
 */
export function createAdvisorRunner(deps) {
  const {
    ctx, stateOf, rootIdOf, effectiveFor,
    timeoutSeconds, adviceMaxChars, toolResultMaxChars,
    diffBudgetChars, ignoreGlobs, reasoningEffortByKind, maxInputTokensPerCall, maxTaskTokens,
    repoRules, structuredVerdict, autoVerificationCard, autoFocusByChangeType,
    anchorRequirements, setTaskRequirements, persistHistory, saveSessionHistory,
    earlyStopOnNoConcerns, periodicMaxOutputTokens,
    modelPricing, maxTaskCostUsd,
    untrustedProviders = [],
    rollingSummary = false,
    summaryModel,
    summaryMaxChars,
    summaryMaxOutputTokens,
    summaryMinAdvance,
  } = deps

  // NEXT-13: rolling conversation summary. It uses the same runAdvisor path
  // (so fallback, timeout and the in-flight registry all apply), never sends
  // images or repository evidence, and is charged to the usage ledger as kind
  // `summary` without counting as a consultation or emitting advisor/reviewed.
  const summarizer = rollingSummary === true
    ? createRollingSummarizer({
        runAdvisor,
        onUsage: ({ state, rootId, selection: summarySelection, result, durationMs }) => {
          if (rootId === undefined) return
          const costUsd = priceFor(result?.usage, summarySelection)
          recordAdvisorUsage(state.usage, {
            kind: 'summary',
            usage: result?.usage,
            durationMs,
            truncated: result?.truncated === true,
            unavailable: result?.failure !== undefined && (result?.text?.length ?? 0) === 0,
            ...(costUsd === undefined ? {} : { costUsd }),
          })
          setTaskUsage(rootId, state.usage)
          refreshTaskBudget(rootId, state)
        },
      })
    : undefined

  /** The route used for rolling-summary updates: explicit `summaryModel` or the primary selection. */
  function summaryRouteOf(primarySelection) {
    if (summaryModel !== undefined && summaryModel !== null && typeof summaryModel === 'object'
      && typeof summaryModel.provider === 'string' && typeof summaryModel.model === 'string') {
      // Never inherit the primary's reasoning effort unless explicitly set.
      return {
        provider: summaryModel.provider,
        model: summaryModel.model,
        ...(typeof summaryModel.reasoningEffort === 'string' ? { reasoningEffort: summaryModel.reasoningEffort } : {}),
      }
    }
    return { provider: primarySelection.provider, model: primarySelection.model }
  }

  /**
   * NEXT-14: recompute the task budget pause (token cap and/or cost cap) after
   * the ledger changed. Publishes the new state whenever the pause or the
   * reason changed so the selector can say which cap was reached.
   */
  function refreshTaskBudget(rootId, state, extra = {}) {
    const tokenCap = typeof maxTaskTokens === 'number' && maxTaskTokens > 0
    const costCap = typeof maxTaskCostUsd === 'number' && maxTaskCostUsd > 0
    if (!tokenCap && !costCap) return
    const tokenSpent = (state.usage.input ?? 0) + (state.usage.output ?? 0)
    const tokenExceeded = tokenCap && tokenSpent >= maxTaskTokens
    // A cost cap only applies once at least one call was actually priced: an
    // unpriced task must not be paused on a $0 estimate.
    const costSpent = typeof state.usage.costUsd === 'number' ? state.usage.costUsd : 0
    const costExceeded = costCap && hasCost(state.usage) && costSpent >= maxTaskCostUsd
    const paused = Boolean(tokenExceeded || costExceeded)
    const reason = tokenExceeded && costExceeded ? 'both' : costExceeded ? 'cost' : tokenExceeded ? 'tokens' : undefined
    const signature = `${paused}|${reason ?? ''}`
    if (state.budgetPaused !== paused || state.budgetSignature !== signature || extra.force === true) {
      state.budgetPaused = paused
      state.budgetSignature = signature
      state.budgetReason = reason
      setTaskBudget(rootId, {
        paused,
        ...(reason === undefined ? {} : { reason }),
        ...(tokenCap ? { spent: tokenSpent, limit: maxTaskTokens } : {}),
        ...(costCap ? { costSpent: costSpent, costLimit: maxTaskCostUsd } : {}),
      })
    }
  }

  /** Whether a call's reported token usage should be priced against the configured table. */
  const priceFor = (usage, selection) => estimateCallCostUsd(modelPricing, selection, usage)

  /** Active in-flight advisor calls per root task, so a new user message can interrupt them. */
  const activeCalls = new Map()

  function trackActiveCall(rootId, entry, meta = {}) {
    let set = activeCalls.get(rootId)
    if (set === undefined) {
      set = new Set()
      activeCalls.set(rootId, set)
    }
    const record = { ...entry, background: meta.background === true }
    set.add(record)
    return () => {
      set.delete(record)
      if (set.size === 0) activeCalls.delete(rootId)
    }
  }

  /**
   * Cancel background-only advisor calls (NEXT-11) without touching a
   * foreground review. Used before a blocking check or when a turn ends.
   * @returns how many background calls were signalled.
   */
  function interruptBackgroundCalls(rootId, reason = 'superseded') {
    const set = activeCalls.get(rootId)
    if (set === undefined) return 0
    let aborted = 0
    for (const entry of [...set]) {
      if (entry.background !== true) continue
      try {
        // A background call is superseded, not cancelled by the user or
        // interrupted by a new message: it must not announce either.
        if (typeof entry.cancelSilently === 'function') entry.cancelSilently(reason)
        else entry.interruptByUser?.(reason)
        aborted += 1
      } catch {
        // Ignore individual abort errors.
      }
    }
    return aborted
  }

  /**
   * Abort every in-flight review of one task.
   *
   * `reason` distinguishes a new user message (the normal turn interruption)
   * from an explicit Dock cancel, so the live banner and the model-facing text
   * can tell them apart.
   * @returns whether anything was actually aborted.
   */
  function interruptActiveCalls(rootId, reason = 'user_message') {
    const set = activeCalls.get(rootId)
    if (set === undefined) return false
    let aborted = false
    for (const entry of set) {
      try {
        entry.interruptByUser(reason)
        aborted = true
      } catch {
        // Ignore individual abort errors.
      }
    }
    return aborted
  }

  function hasActiveCall(rootId, options = {}) {
    const set = activeCalls.get(rootId)
    if (set === undefined) return false
    if (options.foregroundOnly === true) return [...set].some(entry => entry.background !== true)
    return set.size > 0
  }

/**
 * Resolve one route's metadata, cached and time-bounded.
 *
 * Every review asks the same question about the same route, and the answer
 * (context window, input modalities, efforts) does not change mid-task. The
 * cache keeps the Host round-trip off the review's critical path; the timeout
 * keeps a slow Host from delaying an otherwise ready review, because the only
 * consumer needs the context window and has a conservative fallback.
 */
const routeInfoCache = new Map()

async function describeRoute(selection, signal, options = {}) {
  const llm = ctx.get('llm')
  if (llm === undefined) throw new Error('The llm service is not available in this Host.')
  // Cache per task, not globally: a different conversation may run under a
  // changed provider configuration, and only a repeat within the same task is
  // guaranteed to ask the same question. Without a key the Host is asked
  // directly — the selector just changed the route on purpose.
  const key = options.cacheKey === undefined
    ? undefined
    : `${options.cacheKey}\u0000${selection.provider}\u0000${selection.model}`
  const cached = key === undefined ? undefined : routeInfoCache.get(key)
  if (cached !== undefined && Date.now() - cached.at < ROUTE_INFO_TTL_MS) return cached.info
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  let timer
  let info
  try {
    const resolve = () => llm.resolveModelInfo(selection.provider, selection.model, controller.signal)
    if (options.timeoutMs === undefined) {
      // A caller that needs the answer to act (the selector validating an
      // effort) waits for the Host rather than giving up on a slow one.
      info = await resolve()
    } else {
      info = await Promise.race([
        resolve(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            // Stop the Host work too: a timed-out resolve has no reader left.
            // The timer is deliberately ref'd: an unref'd one would never fire
            // in a quiet Host, and the review would wait forever.
            controller.abort()
            reject(new Error(`describing ${routeLabel(selection.provider, selection.model)} timed out`))
          }, options.timeoutMs)
        }),
      ])
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
  if (info !== undefined && info !== null && key !== undefined) {
    routeInfoCache.delete(key)
    routeInfoCache.set(key, { info, at: Date.now() })
    while (routeInfoCache.size > ROUTE_INFO_CACHE_LIMIT) {
      const oldest = routeInfoCache.keys().next().value
      if (oldest === undefined) break
      routeInfoCache.delete(oldest)
    }
  }
  return info
}

// ---------------------------------------------------------------------------
// Model call + live status tracking
// ---------------------------------------------------------------------------

/**
 * @typedef {object} RunAdvisorResult
 * @property {string} text
 * @property {any} usage
 * @property {number | undefined} contextWindow
 * @property {boolean} interrupted
 * @property {boolean} [cancelled]
 * @property {boolean} [superseded]
 * @property {boolean} truncated
 * @property {boolean} [timedOut]
 * @property {string} [failure]
 * @property {boolean} [earlyStopped]
 */

/**
 * @param {any} selection
 * @param {string} system
 * @param {string} body
 * @param {any[]} images
 * @param {AbortSignal | undefined} signal
 * @param {string | undefined} rootId
 * @param {((progress: { phase: string, written: number, reasoning: number }) => void) | undefined} onProgress
 * @param {{ maxTokens?: number, earlyStopNoConcerns?: boolean, background?: boolean, allowImages?: boolean }} [options]
 * @returns {Promise<RunAdvisorResult>}
 */
async function runAdvisor(selection, system, body, images, signal, rootId, onProgress, options = {}) {
  const llm = ctx.get('llm')
  if (llm === undefined) throw new Error('The llm service is not available in this Host.')

  const controller = new AbortController()
  let timedOut = false
  let interruptedByUser = false
  let interruptReason
  let earlyStopped = false
  // NEXT-11: a background periodic call that a blocking review or the end of
  // the turn supersedes stops quietly — it is not a user cancel, a timeout or
  // an interruption to report.
  let superseded = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutSeconds * 1000)
  const abort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  const untrack = rootId === undefined ? () => {} : trackActiveCall(rootId, {
    interruptByUser: (reason) => {
      interruptedByUser = true
      if (reason === 'user_cancel' && interruptReason === undefined) interruptReason = 'user_cancel'
      controller.abort()
    },
    cancelSilently: (reason) => {
      if (reason === 'superseded') superseded = true
      controller.abort()
    },
  }, { background: options.background === true })

  // A review that was cancelled before dispatch must not reach the provider.
  if (controller.signal.aborted) {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    untrack()
    return {
      text: '',
      usage: undefined,
      contextWindow: undefined,
      interrupted: true,
      cancelled: interruptReason === 'user_cancel',
      ...(superseded ? { superseded: true } : {}),
      truncated: false,
    }
  }

  // NEXT-12: a small output cap for routine periodic check-ins. It belongs in
  // the prepared call config: a prepared handle refuses a dispatch whose config
  // differs from the one it was resolved for.
  const requestedMaxTokens = typeof options.maxTokens === 'number' && options.maxTokens > 0 ? Math.round(options.maxTokens) : undefined
  let prepared
  try {
    prepared = await llm.prepareCall({
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
      ...(requestedMaxTokens === undefined ? {} : { maxTokens: requestedMaxTokens }),
    }, controller.signal)
  } catch (error) {
    if (selection.reasoningEffort !== undefined && !controller.signal.aborted) {
      try {
        prepared = await llm.prepareCall({
          provider: selection.provider,
          model: selection.model,
          ...(requestedMaxTokens === undefined ? {} : { maxTokens: requestedMaxTokens }),
        }, controller.signal)
      } catch (retryError) {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        untrack()
        if (superseded) return supersededResult()
        return { text: '', usage: undefined, contextWindow: undefined, interrupted: interruptedByUser, truncated: false, failure: retryError instanceof Error ? retryError.message : String(retryError) }
      }
    } else {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      untrack()
      if (superseded) return supersededResult()
      return { text: '', usage: undefined, contextWindow: undefined, interrupted: interruptedByUser, truncated: false, failure: error instanceof Error ? error.message : String(error) }
    }
  }
  if (superseded) {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    untrack()
    return supersededResult()
  }

  function supersededResult() {
    return { text: '', usage: undefined, contextWindow: undefined, interrupted: true, cancelled: false, superseded: true, truncated: false, timedOut: false }
  }

  const acceptsImages = Array.isArray(prepared.inputModalities) && prepared.inputModalities.includes('image')
  /** @type {Array<{ type: 'text', text: string } | { type: 'image', attachment: any }>} */
  const content = [{ type: 'text', text: body }]
  // NEXT-20: a restricted route never receives images, regardless of what the
  // model declares it accepts or what the caller passed.
  if (options.allowImages !== false && acceptsImages && Array.isArray(images) && images.length > 0) {
    for (const item of images) {
      if (item?.attachment !== undefined) {
        content.push({ type: 'image', attachment: item.attachment })
      }
    }
  }

  let answer = ''
  let reasoning = ''
  let usage
  let failure
  let truncated = false
  let lastProgressAt = 0
  let lastPhase
  // A reasoning model can be silent for a minute: report which phase it is in
  // and how much it has produced, at most every 1.5s (or immediately on phase
  // transitions so thinking -> writing shows up right away).
  const reportProgress = (phase) => {
    if (onProgress === undefined) return
    const now = Date.now()
    if (phase === lastPhase && now - lastProgressAt < 1_500) return
    lastPhase = phase
    lastProgressAt = now
    try {
      onProgress({ phase, written: answer.length, reasoning: reasoning.length })
    } catch {
      // Progress is decoration; never fail a call over it.
    }
  }
  try {
    const callConfig = prepared.config ?? {
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
    }
    // The prepared config already carries the cap (or the route's default when
    // no cap was requested). buildStreamConfig keeps the lower of the requested
    // and route caps while preserving the phase effort, so the dispatched
    // options equal the prepared config exactly.
    const stream = prepared.stream({
      ...buildStreamConfig(callConfig, requestedMaxTokens),
      system,
      messages: [{ role: 'user', content }],
      signal: controller.signal,
      purpose: 'advisor',
    })
    for await (const chunk of stream) {
      if (chunk.type === 'text-delta') {
        answer += chunk.text
        reportProgress('writing')
        // Stop as soon as the answer is unambiguously the bare NO_CONCERNS
        // token. A continuing sentence (`... However`) never matches, so it
        // streams to completion and keeps its full advice.
        if (options.earlyStopNoConcerns === true && !interruptedByUser && !timedOut
          && shouldEarlyStopNoConcerns(answer)) {
          earlyStopped = true
          controller.abort()
          break
        }
      } else if (chunk.type === 'reasoning-delta') {
        reasoning += chunk.text
        reportProgress('thinking')
      } else if (chunk.type === 'usage') {
        usage = chunk.usage
      } else if (chunk.type === 'finish') {
        if (chunk.reason.kind === 'max-tokens') truncated = true
        if (chunk.reason.kind === 'error') failure = chunk.reason.failure?.message ?? 'the advisor model returned an error'
        if (chunk.reason.kind === 'aborted' && timedOut) failure = `the consultation exceeded ${timeoutSeconds}s`
      }
    }
  } catch (error) {
    if (!interruptedByUser && !earlyStopped) {
      failure = error instanceof Error ? error.message : String(error)
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    untrack()
  }

  if (earlyStopped) {
    // The stream was cut by us right after the bare NO_CONCERNS token: this
    // is a clean, complete verdict — not a timeout, failure or truncation.
    return {
      text: isBareNoConcernsAnswer(answer) ? 'NO_CONCERNS' : answer.trim(),
      usage,
      failure: undefined,
      interrupted: false,
      cancelled: false,
      earlyStopped: true,
      truncated: false,
      timedOut: false,
      contextWindow: prepared.context?.contextWindow,
    }
  }

  if (superseded) {
    // Superseded by a newer blocking review or the end of the turn: report it
    // as a quiet abort so no failure, quota or banner is recorded.
    return {
      text: '',
      usage,
      failure: undefined,
      interrupted: true,
      cancelled: false,
      superseded: true,
      truncated: false,
      timedOut: false,
      contextWindow: prepared.context?.contextWindow,
    }
  }

  return {
    text: answer.trim(),
    usage,
    failure,
    interrupted: interruptedByUser,
    cancelled: interruptReason === 'user_cancel',
    truncated,
    timedOut,
    earlyStopped: false,
    contextWindow: prepared.context?.contextWindow,
  }
}

  /**
   * Record an interruption that happened before the model was called.
   *
   * The review produced no verdict, so nothing is charged and nothing is
   * settled; only the live banner changes, with the reason it changed.
   */
  function finishInterrupted(rootId, baseStatus, selection, round, omitted, reason) {
    const cancelled = reason === 'user_cancel'
    const superseded = reason === 'superseded'
    if (superseded) {
      // NEXT-11: a superseded background periodic call must not show a
      // cancelled/interrupted banner. Clear the running status only when it
      // is still the one this call published (a newer review may own it now).
      try {
        const current = getLiveStatus(rootId)
        if (current?.status === 'running' && current?.startedAt === baseStatus.startedAt) {
          setLiveStatus(rootId, undefined)
        }
      } catch {
        // Status cleanup is best effort.
      }
    } else {
      setLiveStatus(rootId, {
        status: cancelled ? 'cancelled' : 'interrupted',
        ...baseStatus,
      })
    }
    return {
      unavailable: false,
      interrupted: true,
      cancelled,
      ...(superseded ? { superseded: true } : {}),
      truncated: false,
      noConcerns: false,
      text: '',
      round,
      omitted,
      usage: undefined,
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
      usedFallback: false,
    }
  }

  /** NEXT-20: whether a route is restricted by the provider trust policy. */
  const restrictedRoute = candidate => isUntrustedRoute(candidate, untrustedProviders)

  /**
   * NEXT-20: collect repository evidence for one review.
   *
   * Restricted routes never see the diff, so this is only called for trusted
   * routes (or lazily when a failover lands on a trusted backup). Every tree
   * is probed independently and degrades to no evidence on failure.
   */
  async function collectEvidenceFor(cwds, signal, state) {
    const snapshots = state.reviewedSnapshots instanceof Map ? state.reviewedSnapshots : new Map()
    const budget = Math.max(8_000, Math.round(diffBudgetChars / Math.max(1, cwds.length)))
    // The result stays 1:1 with `cwds` (a failed or non-git tree is
    // `undefined`), because reviewed snapshots are committed per index.
    return Promise.all(cwds.map(cwd =>
      collectRepositoryEvidence(cwd, signal, {
        charBudget: budget,
        ignoreGlobs,
        ...(snapshots.has(cwd) ? { previousSnapshot: snapshots.get(cwd) } : {}),
      }).catch(() => undefined)))
  }

  /** Earlier blocker checks the main model has not acted on yet (NEXT-2). */
  function pendingBlockersText(state) {
    const pending = pendingBlockerChecks(state.adoption)
    if (pending.length === 0) return ''
    return `\n\n[unexecuted blocker checks from earlier advice — verify whether each was addressed, or explicitly follow up]\n${pending
      .map(check => `- [round ${check.round}] ${check.type}: ${check.target}${check.reason === undefined ? '' : ` (${check.reason})`}`)
      .join('\n')}`
  }

  /**
   * @typedef {object} ExecuteReviewParams
   * @property {any} agent
   * @property {any} selection
   * @property {string} systemPrompt
   * @property {string} requestText
   * @property {string} kind
   * @property {number} [step]
   * @property {AbortSignal} [signal]
   * @property {boolean} [withEvidence]
   * @property {string} [trigger]
   * @property {boolean} [background]
   */

  /**
   * @typedef {object} ReviewResult
   * @property {boolean} unavailable
   * @property {boolean} interrupted
   * @property {boolean} [cancelled]
   * @property {boolean} [superseded]
   * @property {boolean} truncated
   * @property {boolean} [noConcerns]
   * @property {string} text
   * @property {string} [cleanText]
   * @property {any} [failure]
   * @property {number} round
   * @property {any} omitted
   * @property {any} usage
   * @property {any} [verdict]
   * @property {string} [severity]
   * @property {number} [durationMs]
   * @property {any} [changeFocus]
   * @property {any} [verification]
   * @property {boolean} [compactionAudit]
   * @property {string} [provider]
   * @property {string} [model]
   * @property {string} [reasoningEffort]
   * @property {boolean} [usedFallback]
   * @property {boolean} [restricted]
   * @property {boolean} [earlyStopped]
   */

  /**
   * @typedef {{ body: string, images: any[], omitted: any, summarized?: number } | { cancelled: true }} BuiltRequest
   */

  /**
   * Build transcript + execute one advisor review while updating live Host status.
   *
   * Returns the route that actually answered (`provider` / `model` /
   * `reasoningEffort` / `usedFallback`), so callers report the truth even when
   * the primary route failed over to the backup.
   *
   * @param {ExecuteReviewParams} params
   * @returns {Promise<ReviewResult>}
   */
  async function executeReview({ agent, selection, systemPrompt, requestText, kind, step, signal, withEvidence, trigger, background }) {
    const rootId = rootIdOf(agent)
    const state = stateOf(rootId)
    const round = state.advice.length + 1
    const startedAt = Date.now()
    const effectiveSelection = effectiveFor(agent)
    const fallbackSelection = effectiveSelection.fallback
    // NEXT-20: the provider trust policy can come from the mounted config or
    // from the effective settings, so both sources are honoured.
    const activeUntrustedProviders = untrustedProviders.length > 0
      ? untrustedProviders
      : (Array.isArray(effectiveSelection.untrustedProviders) ? effectiveSelection.untrustedProviders : [])
    // NEXT-11: background periodic reviews settle only what they saw. Capture
    // the task revisions before the first await; anything the main model does
    // while the review runs stays dirty / counted for the next check.
    const startSnapshot = {
      mutationRevision: state.mutationRevision ?? 0,
      errorRevision: state.errorRevision ?? 0,
      stepsSinceReview: state.stepsSinceReview ?? 0,
      stepsSinceEndCheck: state.stepsSinceEndCheck ?? 0,
    }

    // Register the whole review (route info + evidence + model call) before the
    // first await: a Dock cancel or a new user message can then interrupt it
    // even while git is still being probed, and "is a review running?" is true
    // from the moment a caller awaits us.
    // NEXT-11: a blocking review (consult, stuck, final, plan, risk, manual)
    // supersedes any background periodic check still running for this task.
    if (background !== true && rootId !== undefined) interruptBackgroundCalls(rootId, 'superseded')
    const reviewController = new AbortController()
    let reviewInterrupt
    /** @type {boolean} assigned from the active-call callbacks below */
    let reviewSuperseded = false
    const reviewAbort = () => reviewController.abort()
    if (signal?.aborted) reviewController.abort()
    signal?.addEventListener('abort', reviewAbort, { once: true })
    const untrackReview = rootId === undefined ? () => {} : trackActiveCall(rootId, {
      interruptByUser: (reason) => {
        // A superseded background call is aborted quietly; a later user
        // cancel / message on the same review still records its own reason.
        if (reviewInterrupt === undefined) reviewInterrupt = reason ?? 'user_message'
        reviewController.abort()
      },
      cancelSilently: (reason) => {
        if (reason === 'superseded') reviewSuperseded = true
        if (reviewInterrupt === undefined) reviewInterrupt = 'superseded'
        reviewController.abort()
      },
    }, { background: background === true })
    const reviewSignal = reviewController.signal

    const baseStatus = {
      kind,
      provider: selection.provider,
      model: selection.model,
      startedAt,
      round,
      ...(step === undefined ? {} : { step }),
    }
    setLiveStatus(rootId, {
      status: 'running',
      ...baseStatus,
    })

    try {
      // Two independent reads: the route's context window and the ground truth
      // the advisor cannot obtain itself. Running them together keeps a cold
      // route from adding its own latency on top of the git probe; each one
      // degrades on its own (a fallback window, no evidence) instead of failing
      // the review.
      const evidenceCwds = state.dirtyCwds instanceof Set && state.dirtyCwds.size > 0
        ? [...state.dirtyCwds]
        : [agent.session.header.cwd]
      // FEAT-3: when the primary route already failed twice this turn, the
      // backup route is the one that will be called from the start. Resolve it
      // BEFORE collecting evidence, route metadata or updating a rolling
      // summary, so a sticky restricted backup never triggers a git probe and
      // a summary is never sent to the known-broken primary (NEXT-20 / NEXT-13).
      const initialRoutesDiffer = fallbackSelection !== undefined
        && routeIdentity(selectionForKind(fallbackSelection, kind, reasoningEffortByKind, undefined))
          !== routeIdentity(selectionForKind(selection, kind, reasoningEffortByKind, undefined))
      const stickyFallback = initialRoutesDiffer && state.useFallbackForTurn === true
      const initialSelection = stickyFallback ? fallbackSelection : selection
      // NEXT-20: a route the user marked untrusted gets no repository content
      // at all. Decide before touching git, so a restricted provider never even
      // triggers the diff probe. A trusted backup reached through runtime
      // failover collects its evidence lazily in `switchToFallback`.
      const primaryRestricted = isUntrustedRoute(initialSelection, activeUntrustedProviders)
      // FEAT-6: a tree the task already reviewed successfully sends an
      // incremental diff (only what changed since that snapshot, plus the full
      // diff --stat), so consecutive reviews do not re-pay for the same lines.
      const [info, evidenceParts] = await Promise.all([
        describeRoute(initialSelection, reviewSignal, { cacheKey: rootId, timeoutMs: ROUTE_INFO_TIMEOUT_MS }).catch(() => undefined),
        withEvidence === true && !primaryRestricted
          ? collectEvidenceFor(evidenceCwds, reviewSignal, state)
          : Promise.resolve([]),
      ])
      // 1:1 with evidenceCwds: used for snapshot commits below.
      let evidencePartsNow = evidenceParts
      // One section per working tree: the review must be able to tell which
      // tree a change came from when a subagent worked in its own worktree.
      const evidenceText = parts => parts.filter(part => typeof part === 'object' && part !== null).map(part => part.text).join('\n\n') || undefined
      let evidence = evidenceText(evidencePartsNow)

      // A cancellation or a new user message may have arrived while the route
      // metadata and the git probe were in flight. Stop here: calling the model
      // now would spend a call for a review nobody is waiting for, and could even
      // fail over to the backup route on behalf of a cancelled review.
      if (reviewInterrupt !== undefined || reviewSignal.aborted) {
        return finishInterrupted(rootId, baseStatus, selection, round, 0, reviewSuperseded ? 'superseded' : reviewInterrupt)
      }

      const messages = agent.session.deriveMessages()
      const { system, entries } = transcriptEntries(messages, { toolResultMaxChars })
      // NEXT-4: a verification evidence card extracted from the transcript.
      const verificationCard = autoVerificationCard === false ? undefined : extractVerificationCard(messages)
      // NEXT-5: automatic review focus points from the changed paths of the
      // evidence collected for this review.
      const changeFocusOf = parts => (autoFocusByChangeType === false
        ? []
        : detectChangeFocus(parts.flatMap(part => (Array.isArray(part?.changedPaths) ? part.changedPaths : []))))
      let changeFocus = changeFocusOf(evidencePartsNow)

      // Long-lived review focus (from UI preferences or preset config): appended
      // to the request instead of rewriting the shared system prompt so provider
      // prefix caching keeps hitting.
      const activeGuidelines = effectiveSelection.reviewGuidelines
      const guidelineLines = typeof activeGuidelines === 'string' && activeGuidelines.length > 0
        ? activeGuidelines.split('\n').map(line => line.trim()).filter(Boolean).map(line => `- ${line}`).join('\n')
        : ''
      const guidelinesBlock = guidelineLines.length === 0
        ? ''
        : `\n\nAdditional review focus set by the user:\n${guidelineLines}`
      // NEXT-1: the structured-output instructions live at the very end of the
      // request (never in the system prompt), so the cached prefix is untouched.
      const verdictBlock = structuredVerdict === false ? '' : `\n\n${VERDICT_FORMAT_REQUEST}`
      const blockersBlock = kind === 'final' || kind === 'consult' || kind === 'manual'
        ? pendingBlockersText(state)
        : ''
      // NEXT-3: the anchored requirement list travels with every review, and the
      // advisor is asked to derive/update it while the list is empty or stale.
      const wantsRequirements = anchorRequirements !== false && kind !== 'compaction' && kind !== 'risk'
        && (state.requirements === undefined || state.requirements.items.length === 0 || state.requirements.stale === true)
      // A compaction audit carries the anchored list (it compares the summary
      // against it) but never asks for a re-extraction.
      const requirementsBlock = (anchorRequirements === false ? '' : formatRequirementsBlock(state.requirements))
        + (wantsRequirements ? `\n\n${REQUIREMENTS_EXTRACT_REQUEST}` : '')
      const verificationBlock = formatVerificationCard(verificationCard)

      // The phase-specific effort (FEAT-5) is resolved against the route's own
      // effort list; an unsupported value degrades to the base selection.
      const routeSelection = selectionForKind(initialSelection, kind, reasoningEffortByKind, info)

      /**
       * NEXT-20: assemble the request for one actual route. A restricted route
       * gets the redacted conversation plus user rules/requirements/verdict
       * format only: no repository evidence, no repository rules file, no
       * change-focus hints (they are derived from changed paths) and no images.
       * A short note tells the advisor why the diff is missing.
       */
      /**
       * Fit + redact the request for one actual route, optionally with a rolling summary (NEXT-13).
       * @returns {Exclude<BuiltRequest, { cancelled: true }>}
       */
      const buildRequest = (contextWindow, restricted, summary) => {
        const focusBlock = restricted ? '' : formatChangeFocusBlock(changeFocus)
        const repoRulesBlock = restricted || repoRules === undefined
          ? ''
          : formatRepoRulesBlock(repoRules.relPath, readRepoRules(agent.session?.header?.cwd, repoRules))
        const evidenceBlock = restricted || evidence === undefined ? '' : `\n\n${evidence}`
        const restrictedNote = restricted ? `\n\n${RESTRICTED_ROUTE_NOTE}` : ''
        const fullRequest = `${requestText}${guidelinesBlock}${requirementsBlock}${blockersBlock}${focusBlock}${repoRulesBlock}${evidenceBlock}${verificationBlock}${restrictedNote}${verdictBlock}`
        const windowBudget = Math.max(8_000, Math.floor((contextWindow - 8_000) * 0.72))
        const capBudget = typeof maxInputTokensPerCall === 'number' ? maxInputTokensPerCall : Infinity
        const inputBudget = Math.min(windowBudget, capBudget)
        const fitted = summary === undefined
          ? fitTranscript(system, entries, inputBudget, fullRequest)
          : fitTranscriptWithSummary(system, entries, inputBudget, fullRequest, summary)
        // Last line of defence, and the only one that has to be complete:
        // everything the advisor receives — transcript, tool output, diff,
        // excerpted files and the caller's own request — passes through here,
        // so one pass over the assembled body covers them all.
        return {
          body: redactSecrets(fitted.body),
          images: restricted ? [] : fitted.images,
          omitted: fitted.omitted,
          ...(fitted.summarized === undefined ? {} : { summarized: fitted.summarized }),
        }
      }

      /**
       * NEXT-13: update (or reuse) the rolling summary, then build the request.
       * The summarizer only sees redacted conversation text, never images or
       * repository evidence. Any failure leaves the previous valid summary (or
       * none) in place and the fitter falls back to the existing omission
       * markers. Returns `{ cancelled: true }` when the review was interrupted
       * while the summary was being produced.
       * @returns {Promise<BuiltRequest>}
       */
      const prepareRequest = async (contextWindow, restricted, targetSelection) => {
        if (summarizer === undefined) return buildRequest(contextWindow, restricted, undefined)
        const windowBudget = Math.max(8_000, Math.floor((contextWindow - 8_000) * 0.72))
        const capBudget = typeof maxInputTokensPerCall === 'number' ? maxInputTokensPerCall : Infinity
        const inputBudget = Math.min(windowBudget, capBudget)
        // Charge the request with EVERY block the fitter will receive (evidence,
        // repository rules, change focus, restricted note), so the summary
        // planner and the fitter agree on the transcript budget (NEXT-13).
        const repoRulesBlockForBudget = restricted || repoRules === undefined
          ? ''
          : formatRepoRulesBlock(repoRules.relPath, readRepoRules(agent.session?.header?.cwd, repoRules))
        const focusBlockForBudget = restricted ? '' : formatChangeFocusBlock(changeFocus)
        const evidenceBlockForBudget = restricted || evidence === undefined ? '' : `\n\n${evidence}`
        const restrictedNoteForBudget = restricted ? `\n\n${RESTRICTED_ROUTE_NOTE}` : ''
        const fullRequestForBudget = `${requestText}${guidelinesBlock}${requirementsBlock}${blockersBlock}${focusBlockForBudget}${repoRulesBlockForBudget}${evidenceBlockForBudget}${verificationBlock}${restrictedNoteForBudget}${verdictBlock}`
        const budget = transcriptBudgetOf(system, inputBudget, fullRequestForBudget)
        let summary
        try {
          summary = await summarizer.update({
            state,
            entries,
            transcriptBudget: budget,
            selection: summaryRouteOf(targetSelection ?? callSelection),
            signal: reviewSignal,
            rootId,
            background: background === true,
            ...(summaryMaxChars === undefined ? {} : { maxChars: summaryMaxChars }),
            ...(summaryMaxOutputTokens === undefined ? {} : { maxOutputTokens: summaryMaxOutputTokens }),
            ...(summaryMinAdvance === undefined ? {} : { minAdvance: summaryMinAdvance }),
          })
        } catch {
          summary = undefined
        }
        if (reviewInterrupt !== undefined || reviewSignal.aborted) return { cancelled: true }
        return buildRequest(contextWindow, restricted, summary)
      }

      let usedFallback = stickyFallback
      let callSelection = routeSelection
      let callInfo = info
      let callRestricted = primaryRestricted
      if (stickyFallback) {
        setLiveStatus(rootId, {
          status: 'running',
          ...baseStatus,
          provider: callSelection.provider,
          model: callSelection.model,
          fallback: true,
          ...(callRestricted ? { restricted: true } : {}),
        })
      }
      // Without the rolling summarizer the request is built synchronously, so
      // no extra microtask delays reaching the model call (existing timing).
      /** @type {BuiltRequest} */
      let request
      if (summarizer === undefined) {
        request = buildRequest(info?.context?.contextWindow ?? 128_000, callRestricted, undefined)
      } else {
        request = await prepareRequest(info?.context?.contextWindow ?? 128_000, callRestricted)
        if ('cancelled' in request) {
          return finishInterrupted(rootId, baseStatus, selection, round, 0, reviewSuperseded ? 'superseded' : (reviewInterrupt ?? 'user_message'))
        }
      }

      /**
       * Switch the in-flight call to the backup route (once per review).
       *
       * NEXT-20: the trust tier of the backup decides what it may receive. A
       * trusted primary failing over to a restricted backup must never send
       * the evidence it already collected; a restricted primary failing over
       * to a trusted backup collects the evidence it was not allowed to send
       * before. Same tier keeps the cached-prefix optimisation.
       */
      const switchToFallback = async () => {
        const backupInfo = await describeRoute(fallbackSelection, reviewSignal, { cacheKey: rootId, timeoutMs: ROUTE_INFO_TIMEOUT_MS }).catch(() => undefined)
        const backupSelection = selectionForKind(fallbackSelection, kind, reasoningEffortByKind, backupInfo)
        const backupWindow = backupInfo?.context?.contextWindow ?? 128_000
        const primaryWindow = callInfo?.context?.contextWindow ?? 128_000
        const backupRestricted = isUntrustedRoute(backupSelection, activeUntrustedProviders)
        const tierChanged = backupRestricted !== callRestricted
        if (tierChanged && !backupRestricted && withEvidence === true && evidencePartsNow.length === 0) {
          // A trusted backup is allowed to see repository evidence the
          // restricted primary could not: collect it now for this route.
          evidencePartsNow = await collectEvidenceFor(evidenceCwds, reviewSignal, state)
          evidence = evidenceText(evidencePartsNow)
          changeFocus = changeFocusOf(evidencePartsNow)
        }
        // Re-fit when the window shrank or the trust tier changed: a larger
        // same-tier backup keeps the primary's body so the cached prefix matches.
        if (tierChanged || backupWindow < primaryWindow) {
          if (summarizer === undefined) {
            request = buildRequest(backupWindow, backupRestricted, undefined)
          } else {
            // The summary request must go to the backup route itself.
            const prepared = await prepareRequest(backupWindow, backupRestricted, backupSelection)
            if ('cancelled' in prepared) return false
            request = prepared
          }
        }
        usedFallback = true
        callSelection = backupSelection
        callInfo = backupInfo
        callRestricted = backupRestricted
        return true
      }

      let startedCall = Date.now()
      const onProgress = (progress) => {
        setLiveStatus(rootId, {
          status: 'running',
          ...baseStatus,
          provider: callSelection.provider,
          model: callSelection.model,
          ...(usedFallback ? { fallback: true } : {}),
          ...(callRestricted ? { restricted: true } : {}),
          phase: progress.phase,
          progress: progress.written,
          ...(progress.reasoning > 0 ? { reasoning: progress.reasoning } : {}),
        })
      }
      // NEXT-12: routine check-ins get a small output budget and stop as soon
      // as the answer is only the NO_CONCERNS token. When the anchored
      // requirements still ask for an extraction block the advisor may have to
      // append it after the token, so early stop stays off for that call.
      // Built per call so a failover that changes the trust tier re-evaluates
      // whether images may be forwarded (NEXT-20).
      const callOptionsFor = restricted => ({
        ...(kind === 'periodic'
          ? {
              ...(typeof periodicMaxOutputTokens === 'number' && periodicMaxOutputTokens > 0 ? { maxTokens: periodicMaxOutputTokens } : {}),
              ...(earlyStopOnNoConcerns !== false && !wantsRequirements ? { earlyStopNoConcerns: true } : {}),
              ...(background === true ? { background: true } : {}),
            }
          : {}),
        // NEXT-20: belt and braces — a restricted route gets no image blocks.
        allowImages: !restricted,
      })
      let callOptions = callOptionsFor(callRestricted)
      let result = await runAdvisor(callSelection, systemPrompt, request.body, request.images, reviewSignal, rootId, onProgress, callOptions)

      // Fallback (FEAT-3): a transport failure or timeout with no text on the
      // primary route is retried once on the configured backup route. Never on
      // a user interruption, never when the backup is the same route.
      // Failover compares the effective routes (after the phase effort is
      // applied), so a backup that would resolve to the same call is skipped.
      const routesDiffer = fallbackSelection !== undefined
        && routeIdentity(selectionForKind(fallbackSelection, kind, reasoningEffortByKind, info))
          !== routeIdentity(routeSelection)
      if (result.failure !== undefined && result.text.length === 0 && !result.interrupted
        && !usedFallback && routesDiffer && reviewInterrupt === undefined && !reviewSignal.aborted) {
        state.primaryFailures = (state.primaryFailures ?? 0) + 1
        if (state.primaryFailures >= MAX_CONSECUTIVE_FAILURES) state.useFallbackForTurn = true
        recordAdvisorUsage(state.usage, {
          kind,
          usage: result.usage,
          durationMs: Date.now() - startedCall,
          truncated: result.truncated,
          unavailable: true,
          costUsd: priceFor(result.usage, callSelection),
        })
        setTaskUsage(rootId, state.usage)
        if (!(await switchToFallback())) {
          return finishInterrupted(rootId, { ...baseStatus, provider: callSelection.provider, model: callSelection.model, fallback: true }, callSelection, round, request.omitted, reviewSuperseded ? 'superseded' : (reviewInterrupt ?? 'user_message'))
        }
        setLiveStatus(rootId, {
          status: 'running',
          ...baseStatus,
          provider: callSelection.provider,
          model: callSelection.model,
          fallback: true,
          ...(callRestricted ? { restricted: true } : {}),
          summary: clip(redactSecrets(String(result.failure)), 120),
        })
        startedCall = Date.now()
        callOptions = callOptionsFor(callRestricted)
        result = await runAdvisor(callSelection, systemPrompt, request.body, request.images, reviewSignal, rootId, onProgress, callOptions)
      }
      const durationMs = Date.now() - startedCall

      const finalStatus = {
        ...baseStatus,
        provider: callSelection.provider,
        model: callSelection.model,
        ...(usedFallback ? { fallback: true } : {}),
        ...(callRestricted ? { restricted: true } : {}),
      }
      const routeFields = {
        provider: callSelection.provider,
        model: callSelection.model,
        ...(callSelection.reasoningEffort === undefined ? {} : { reasoningEffort: callSelection.reasoningEffort }),
        usedFallback,
        ...(callRestricted ? { restricted: true } : {}),
      }

      const callCostUsd = priceFor(result.usage, callSelection)
      // A superseded background call produced no verdict, even when it was
      // superseded before dispatch or during prepareCall: it is never charged
      // to the task ledger nor allowed to trip the budget breaker.
      // `reviewSuperseded` is flipped by the active-call callbacks, which the
      // control-flow analysis cannot see; Boolean() keeps the check honest.
      const wasSuperseded = Boolean(reviewSuperseded) || Boolean(result.superseded)
      if (!wasSuperseded) {
        recordAdvisorUsage(state.usage, {
          kind,
          usage: result.usage,
          durationMs,
          truncated: result.truncated,
          unavailable: result.failure !== undefined && result.text.length === 0,
          ...(callCostUsd === undefined ? {} : { costUsd: callCostUsd }),
        })
        // Share the ledger with the Host UI: numbers only, never transcript text.
        setTaskUsage(rootId, state.usage)
        // Task-level budget (FEAT-4 / NEXT-14): once the ledger crosses the token
        // or estimated-cost cap, automatic reviews pause and explicit
        // consultations are refused; the pause is published with its reason.
        refreshTaskBudget(rootId, state)
      }

      if (result.interrupted || reviewInterrupt !== undefined || reviewSignal.aborted || wasSuperseded) {
        // The user sent a message or cancelled the consultation: nothing was
        // reviewed, so the workspace stays unreviewed and no counter is
        // settled. A Dock cancel says so explicitly instead of pretending the
        // turn was interrupted. A superseded background check is quiet.
        const interruptReason = wasSuperseded
          ? 'superseded'
          : (reviewInterrupt ?? (result.cancelled === true ? 'user_cancel' : 'user_message'))
        return {
          ...finishInterrupted(rootId, finalStatus, callSelection, round, request.omitted, interruptReason),
          usage: result.usage,
          ...routeFields,
        }
      }

      if (result.failure !== undefined && result.text.length === 0) {
        // A transport failure or timeout produced no verdict: it must not spend
        // the task's consultation quota nor make an unreviewed change look
        // reviewed. The streak stops the runtime from retrying every step.
        state.lastUnavailable = true
        state.consecutiveFailures += 1
        setLiveStatus(rootId, {
          status: 'unavailable',
          ...finalStatus,
          summary: clip(redactSecrets(String(result.failure)), 120),
          ...(result.timedOut === true ? { timedOut: true } : {}),
          consecutiveFailures: state.consecutiveFailures,
          breakerTripped: state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES,
        })
        return {
          unavailable: true,
          interrupted: false,
          truncated: false,
          failure: result.failure,
          text: '',
          round,
          omitted: request.omitted,
          usage: result.usage,
          ...routeFields,
        }
      }

      // FEAT-6: remember what this review actually saw, so the next review of
      // the same tree can send only the delta. Snapshots are committed only on a
      // real verdict: an interrupted or failed review saw nothing to remember.
      // NEXT-20: a restricted route never saw the diff, so committing a
      // snapshot would make the next trusted review skip those files.
      if (state.reviewedSnapshots instanceof Map && !callRestricted && !(result.truncated === true && result.text.trim().length === 0)) {
        evidenceCwds.forEach((cwd, index) => {
          // `evidencePartsNow` is 1:1 with evidenceCwds and includes evidence
          // collected lazily for a trusted backup after a restricted primary.
          const part = evidencePartsNow[index]
          if (part !== undefined && part !== null && part.snapshot !== undefined) {
            state.reviewedSnapshots.set(cwd, part.snapshot)
            while (state.reviewedSnapshots.size > MAX_TRACKED_REVIEW_SNAPSHOTS) {
              const oldest = state.reviewedSnapshots.keys().next().value
              if (oldest === undefined) break
              state.reviewedSnapshots.delete(oldest)
            }
          }
        })
      }

      state.lastUnavailable = false
      state.consecutiveFailures = 0
      state.consultations += 1
      // NEXT-12: truncated with no prose at all (for example a reasoning model
      // whose whole budget went to thinking) has nothing to show. Do not turn
      // it into a fake "empty answer" advice for the main model.
      const emptyTruncated = result.truncated === true && result.text.trim().length === 0
      const mutatedSince = (state.mutationRevision ?? 0) > startSnapshot.mutationRevision
      const errorSince = (state.errorRevision ?? 0) > startSnapshot.errorRevision
      const stepsSinceReview = state.stepsSinceReview ?? 0
      const stepsSinceEndCheck = state.stepsSinceEndCheck ?? 0
      // NEXT-11: settle only the drift this review actually saw. A write,
      // failed tool call or step that happened while the review was running
      // (typical for a background periodic check) stays counted for the next
      // check instead of being cleared by a stale answer.
      if (!emptyTruncated && !mutatedSince) {
        state.dirty = false
        if (state.dirtyCwds instanceof Set) state.dirtyCwds.clear()
        if (state.dirtyCwdRevisions instanceof Map) state.dirtyCwdRevisions.clear()
        state.nudgedDirty = false
      } else if (!emptyTruncated && state.dirtyCwds instanceof Set && state.dirtyCwdRevisions instanceof Map) {
        // Keep only the trees changed after this review started.
        for (const cwd of [...state.dirtyCwds]) {
          const revision = state.dirtyCwdRevisions.get(cwd)
          if (revision === undefined || revision <= startSnapshot.mutationRevision) {
            state.dirtyCwds.delete(cwd)
            state.dirtyCwdRevisions.delete(cwd)
          }
        }
      }
      if (!emptyTruncated) {
        if (!mutatedSince && !errorSince && stepsSinceReview <= startSnapshot.stepsSinceReview) state.nudges = 0
        state.stepsSinceReview = Math.max(0, stepsSinceReview - startSnapshot.stepsSinceReview)
        state.stepsSinceEndCheck = Math.max(0, stepsSinceEndCheck - startSnapshot.stepsSinceEndCheck)
        if (!errorSince) state.errorStreak = 0
      }

      // NEXT-1: parse the trailing machine-readable blocks out of the reply.
      // `parsed.verdict` degrades to plain-text behaviour when absent/malformed.
      const parsed = result.truncated
        ? { cleanText: result.text, verdict: { parsed: false, severity: 'major', checks: [] }, requirements: undefined }
        : parseAdvisorReply(result.text, round)
      const verdict = parsed.verdict
      const cleanText = parsed.cleanText.length > 0 || result.text.length === 0 ? parsed.cleanText : result.text

      // NEXT-3: an advisor-derived requirements list is merged into the task's
      // anchored list (user-pinned items are preserved); the stale flag clears.
      if (anchorRequirements !== false && kind !== 'compaction' && parsed.requirements !== undefined) {
        const incoming = parseRequirementsPayload(parsed.requirements)
        if (incoming !== undefined && incoming.length > 0) {
          if (state.requirements === undefined) state.requirements = { items: [], stale: false, version: 0, updatedAt: 0 }
          mergeAdvisorRequirements(state.requirements, incoming)
          state.requirements.stale = false
          setTaskRequirements(rootId, requirementsSnapshot(state.requirements))
        }
      }
      const noConcerns = kind !== 'consult' && !result.truncated
        && (isNoConcerns(cleanText) || (verdict.parsed && verdict.severity === 'none' && cleanText.length === 0))
      // NEXT-12: empty-truncated is not a verdict; keep the provisional flag for
      // settlement/return while stats and live status treat it neutrally.
      const effectiveNoConcerns = noConcerns || emptyTruncated

      // NEXT-2: remember the concrete checks so later tool calls can be matched
      // against them, and clear the ones this review already settled.
      if (state.adoption === undefined) state.adoption = { checks: [] }
      if (!noConcerns && verdict.checks.length > 0) {
        recordSuggestedChecks(state.adoption, verdict.checks, round, verdict.severity)
      }
      if (verdict.severity === 'blocker') state.unresolvedBlockerRound = round
      else if (!noConcerns && state.unresolvedBlockerRound === round) state.unresolvedBlockerRound = undefined
      else if (noConcerns || (verdict.parsed && verdict.severity !== 'blocker')) {
        // A later clean review clears the outstanding blocker flag.
        state.unresolvedBlockerRound = undefined
      }

      // NEXT-12: a truncated reply with zero visible prose (the budget was
      // spent thinking) is recorded as a truncated attempt, not counted as an
      // advised round or a major finding — the main model has nothing to act on.
      if (!emptyTruncated) {
        state.reviewStats.reviews += 1
        if (noConcerns) state.reviewStats.noConcerns += 1
        else state.reviewStats.advised += 1
        if (!noConcerns) {
          if (verdict.severity === 'blocker') state.reviewStats.blockers = (state.reviewStats.blockers ?? 0) + 1
          else if (verdict.severity === 'major') state.reviewStats.majors = (state.reviewStats.majors ?? 0) + 1
          else if (verdict.severity === 'minor') state.reviewStats.minors = (state.reviewStats.minors ?? 0) + 1
        }
      }
      // FEAT-7: keep an expandable history entry per review (in memory, last 20).
      const summaryLine = cleanText.split('\n').find(line => line.trim().length > 0) ?? ''
      const historyEntry = {
        round,
        kind,
        ...(trigger === undefined ? {} : { trigger }),
        severity: emptyTruncated ? 'none' : noConcerns ? 'none' : verdict.severity,
        ...(verdict.parsed && !emptyTruncated ? { parsed: true } : {}),
        noConcerns: noConcerns || emptyTruncated,
        summary: clip(redactSecrets(emptyTruncated ? '(truncated, no visible answer)' : noConcerns ? 'NO_CONCERNS' : (summaryLine.trim() || clip(cleanText, 160))), 160),
        body: noConcerns ? '' : clip(cleanText, 4000),
        ...(verdict.checks.length === 0 ? {} : { checks: verdict.checks }),
        provider: callSelection.provider,
        model: callSelection.model,
        ...(usedFallback ? { usedFallback: true } : {}),
        ...(result.usage?.inputTokens === undefined ? {} : { inputTokens: result.usage.inputTokens }),
        ...(result.usage?.outputTokens === undefined ? {} : { outputTokens: result.usage.outputTokens }),
        durationMs,
        ...(result.truncated ? { truncated: true } : {}),
        ...(callRestricted ? { restricted: true } : {}),
        at: Date.now(),
      }
      state.reviewRecent.push(historyEntry)
      while (state.reviewRecent.length > 20) state.reviewRecent.shift()
      setTaskReviews(rootId, {
        ...state.reviewStats,
        adoption: adoptionSummary(state.adoption),
        recent: state.reviewRecent,
      })
      // FEAT-7: keep a lightweight durable copy of the task's history so a
      // Host restart does not clear the ledger, statistics or requirements.
      if (persistHistory !== false && typeof saveSessionHistory === 'function') {
        try {
          saveSessionHistory(rootId, {
            usage: state.usage,
            reviewStats: state.reviewStats,
            adoption: adoptionSummary(state.adoption),
            recent: state.reviewRecent,
            requirements: requirementsSnapshot(state.requirements),
          })
        } catch {
          // Persistence is best effort: a failed write must not fail a review.
        }
      }
      if (noConcerns) {
        setLiveStatus(rootId, {
          status: 'no_concerns',
          ...finalStatus,
        })
      } else {
        const clipped = clip(emptyTruncated ? '' : cleanText.length === 0 ? '(the advisor returned an empty answer)' : cleanText, adviceMaxChars)
        if (!emptyTruncated && cleanText.length > 0) {
          state.advice.push({ round, text: clip(cleanText, 2000) })
        }
        setLiveStatus(rootId, {
          status: emptyTruncated ? 'no_concerns' : 'advice',
          ...finalStatus,
          ...(result.truncated ? { truncated: true } : {}),
          severity: emptyTruncated ? 'none' : verdict.severity,
          summary: clip(redactSecrets(clipped.split('\n').find(l => l.trim().length > 0) ?? ''), 120),
        })
      }

      // NEXT-22: announce the settled review to other plugins. Only a real
      // verdict reaches this point (interrupted, unavailable, superseded and
      // empty-truncated calls returned earlier), and a failing listener must
      // never break the review or the tool result.
      if (!emptyTruncated && typeof ctx?.emit === 'function') {
        try {
          ctx.emit('advisor/reviewed', buildReviewedEvent({
            sessionId: rootId,
            kind,
            severity: effectiveNoConcerns ? 'none' : verdict.severity,
            checks: verdict.checks,
            usage: result.usage,
            costUsd: callCostUsd,
            round,
            noConcerns,
            provider: callSelection.provider,
            model: callSelection.model,
            usedFallback,
            restricted: callRestricted,
            durationMs,
            at: Date.now(),
            trigger,
          }))
        } catch {
          // A broken subscriber must not affect the review or its result.
        }
      }

      return {
        unavailable: false,
        interrupted: false,
        truncated: result.truncated,
        noConcerns,
        text: emptyTruncated ? '' : cleanText,
        failure: result.failure,
        round,
        omitted: request.omitted,
        usage: result.usage,
        ...(result.earlyStopped === true ? { earlyStopped: true } : {}),
        verdict,
        severity: effectiveNoConcerns ? 'none' : verdict.severity,
        cleanText,
        durationMs,
        ...(changeFocus.length === 0 ? {} : { changeFocus }),
        ...(verificationCard === undefined || verificationCard.latest.length === 0 ? {} : { verification: verificationCard }),
        ...(kind === 'compaction' ? { compactionAudit: true } : {}),
        ...routeFields,
        restricted: callRestricted,
      }
    } finally {
      untrackReview()
      signal?.removeEventListener('abort', reviewAbort)
    }
  }
  return { describeRoute, runAdvisor, executeReview, trackActiveCall, interruptActiveCalls, interruptBackgroundCalls, hasActiveCall, refreshTaskBudget }
}
