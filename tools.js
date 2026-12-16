/*
 * Advisor mode — the main-model tools and the per-Agent consultation gate.
 *
 * Registers `advisor_select`, `advisor_models` and `consult_advisor`, and moves
 * `consult_advisor` into a per-Agent tool registry when the Host supports it
 * (DSH 0.2.3-alpha.2 removed `ctx.tools.register(tool, { when })`).
 *
 * @module dsh-advisor-mode/tools
 */

import {
  normalizeIntervention,
  normalizeReviewEverySteps,
  normalizeReviewGuidelines,
  routeLabel,
  usageLine,
  writeAdvisorPreference,
  syncRuntimeInstances,
} from './state.js'
import {
  MAX_CONSECUTIVE_FAILURES,
  SELECT_WAIT_MS,
  clip,
  effortIds,
  objectSchema,
  readModelCatalogue,
  rootIdOfAgent,
  routeIdentity,
  text,
} from './shared.js'
import {
  ADVISOR_SYSTEM_PROMPT,
  RUNTIME_TEXT,
  detectLanguage,
} from './prompts.js'
import { formatCostUsd } from './pricing.js'
import { isUntrustedRoute } from './trust.js'
import { buildReportData, buildReviewReport } from './report.js'

/** A subagent shares the root task's advisor budget, but not its gates. */
export function isSubagentAgent(agent) {
  return agent?.session?.header?.parentSession !== undefined
}

/**
 * The per-Agent tool names offered to one Agent (v1.1.0 / DECOUPLE-3).
 *
 * - disabled session or subagent: `[]` — zero schema exposure;
 * - enabled `proactive`: only the two maintenance tools, since the runtime
 *   drives the reviews itself;
 * - enabled `on_demand` / `hybrid`: all three tools.
 *
 * @param isSubagent - whether the Agent is a child of another Session.
 * @param enabled - whether advisor mode is enabled for this Agent.
 * @param intervention - the effective intervention mode for that Agent.
 * @returns string[] tool names.
 */
export function offeredToolsFor(isSubagent, enabled, intervention) {
  if (isSubagent === true || enabled !== true) return []
  if (intervention === 'proactive') return ['advisor_models', 'advisor_select']
  return ['consult_advisor', 'advisor_models', 'advisor_select']
}

/**
 * Whether one Agent may call `consult_advisor` under an intervention mode.
 *
 * Kept as the compatibility predicate (v0.7.2+) used by older callers/tests;
 * `offeredToolsFor` is the complete per-Agent set since v1.1.0.
 * @param isSubagent - whether the Agent is a child of another Session.
 * @param intervention - the effective intervention mode for that Agent.
 * @param enabled - whether advisor mode is enabled for this Agent (default true).
 * @returns Whether the tool is offered to the Agent.
 */
export function consultationOffered(isSubagent, intervention, enabled = true) {
  return offeredToolsFor(isSubagent, enabled, intervention).includes('consult_advisor')
}

/**
 * Minimal per-Agent registry used when a Host exposes `ctx.tools.include`
 * but `@deepseek-ai/dsh-tools/pipeline` cannot be imported from plugin code
 * (for example the plain Node process the unit tests run in). It implements
 * the same `register` / `get` / `getAll` / `set` contract for the unscoped
 * test views; the real DSH Host loads the official `AgentToolRegistry`.
 */
class LocalAgentToolRegistry {
  constructor() {
    this.tools = new Map()
    this.added = new WeakMap()
  }
  register(tool) {
    this.tools.set(tool.name, tool)
    return () => {
      if (this.tools.get(tool.name) === tool) this.tools.delete(tool.name)
    }
  }
  get(name, scope) {
    if (scope !== undefined && this.added.get(scope)?.has(name) !== true) return undefined
    return this.tools.get(name)
  }
  getAll(scope) {
    const all = [...this.tools.values()]
    if (scope === undefined) return all
    const names = this.added.get(scope)
    return names === undefined ? [] : all.filter(tool => names.has(tool.name))
  }
  set(agent, names) {
    const registered = new Set(this.tools.keys())
    const unknown = names.filter(name => !registered.has(name))
    if (unknown.length > 0) throw new Error(`cannot add unregistered tool ${unknown.join(', ')}`)
    this.added.set(agent, new Set(names))
  }
}

let HostAgentToolRegistry
try {
  const pipeline = await import('@deepseek-ai/dsh-tools/pipeline')
  HostAgentToolRegistry = pipeline?.AgentToolRegistry
} catch {
  HostAgentToolRegistry = undefined
}

/** The real DSH registry when resolvable, else the local compatible fallback. */
export function resolveAgentToolRegistryClass() {
  return typeof HostAgentToolRegistry === 'function' ? HostAgentToolRegistry : LocalAgentToolRegistry
}

/**
 * Register the three advisor tools on `ctx.tools` and expose the per-Agent
 * tool gate to the runtime's lifecycle hooks.
 *
 * v1.1.0 (DECOUPLE-3): when the Host offers `ctx.tools.include`, all three
 * tools live in one per-instance `AgentToolRegistry`; each Agent receives only
 * what `offeredToolsFor` returns for its own enabled/intervention state.
 * A legacy/fake harness without `ctx.tools.include` keeps plain registration.
 *
 * @param deps - `{ ctx, maxConsultations, adviceMaxChars, timeoutSeconds, stateOf,
 *   effectiveFor, resolvedFor, getStore, setStore, describeRoute, executeReview, liveAgents }`.
 * @returns `{ offerConsultation, syncAgentTools, syncAllAgents }`.
 */
export function registerAdvisorTools(deps) {
  const {
    ctx, maxConsultations, adviceMaxChars, timeoutSeconds,
    stateOf, effectiveFor, resolvedFor, getStore, setStore, describeRoute, executeReview, liveAgents,
    refreshTaskBudget,
  } = deps
  /** Per-instance tool gate (never module-level: several presets may mount core). */
  const toolGate = { registry: undefined }
  const resolveFor = typeof resolvedFor === 'function' ? resolvedFor : (agent) => effectiveFor(agent)
  const track = typeof deps.trackEffect === 'function' ? deps.trackEffect : (fn, label) => ctx.effect(fn, label)

  /** The current durable preference document (fresh within one call). */
  const freshStore = () => getStore()
  const saveStore = (store) => setStore(store)

  async function loadCatalogue() {
    const llm = ctx.get('llm')
    if (llm === undefined) throw new Error('The llm service is not available in this Host, so no advisor model can be called.')
    const { providers } = await readModelCatalogue(llm)
    const routes = []
    for (const provider of providers) {
      if (provider.error !== undefined) {
        routes.push({ provider: provider.provider, providerName: provider.name ?? provider.provider, error: provider.error })
        continue
      }
      for (const model of provider.models ?? []) {
        routes.push({
          provider: provider.provider,
          providerName: provider.name ?? provider.provider,
          model: model.model,
          modelName: model.name ?? model.model,
          description: model.description,
          inputModalities: model.supportsImages ? ['text', 'image'] : undefined,
          efforts: model.efforts,
          contextWindow: model.contextWindow,
        })
      }
    }
    return routes
  }

// ---------------------------------------------------------------------------
// Main-model tools
// ---------------------------------------------------------------------------

const selectTool = {
  name: 'advisor_select',
  description: 'Choose the advisor model or intervention mode for this task, or ask the user to choose one. On the first setup of a task it ALWAYS shows the user a model picker unless the user explicitly named a model in their message (`userNamed: true`). Pass `clear: true` to turn off the advisor for this task or globally.',
  parameters: objectSchema({
    provider: {
      type: 'string',
      description: 'Provider route id, such as commandcode or deepseek. Omit together with model to show the picker.',
    },
    model: {
      type: 'string',
      description: 'Exact model id for that provider, as listed by advisor_models.',
    },
    reasoningEffort: {
      type: 'string',
      description: 'Optional reasoning effort id for the advisor model, as listed by advisor_models. Omit for the model default.',
    },
    intervention: {
      type: 'string',
      enum: ['on_demand', 'proactive', 'hybrid'],
      description: 'Advisor intervention mode: on_demand (default, main model calls consult_advisor), proactive (consult_advisor hidden; periodic review every N steps + final check), or hybrid (consult_advisor kept AND a periodic backstop for when the model stops asking).',
    },
    reviewEverySteps: {
      type: 'number',
      description: 'Step interval for proactive mode (default 10).',
    },
    reviewGuidelines: {
      type: 'string',
      description: 'Optional long-lived review focus for every advisor review, one rule per line. An empty string disables the rules for this scope; omit to leave them unchanged.',
    },
    clear: {
      type: 'boolean',
      description: 'Set true to disable the advisor (None) for the target scope.',
    },
    scope: {
      type: 'string',
      enum: ['global', 'session'],
      description: 'global saves the default for new tasks; session applies only to this task.',
    },
    userNamed: {
      type: 'boolean',
      description: 'Set true ONLY when the user explicitly named this advisor model in their own message. Never set it to avoid asking.',
    },
  }),
  output: {
    schema: objectSchema({
      selection: objectSchema({
        provider: { type: 'string' },
        model: { type: 'string' },
        reasoningEffort: { type: 'string' },
        contextWindow: { type: 'number' },
      }),
      intervention: { type: 'string' },
      reviewEverySteps: { type: 'number' },
      reviewGuidelines: { type: 'string' },
      scope: { type: 'string' },
      pending: { type: 'boolean' },
      cleared: { type: 'boolean' },
      message: { type: 'string' },
      warning: { type: 'string' },
    }),
    render: (_args, value) => {
      if (value.pending === true) return text(value.message ?? 'Waiting for the user to choose an advisor model.')
      if (value.cleared === true) return text(value.message ?? 'Advisor disabled.')
      if (value.selection === undefined) return text(value.message ?? 'No advisor model was chosen.')
      const parts = [
        `Advisor: ${routeLabel(value.selection.provider, value.selection.model)}`,
        value.selection.reasoningEffort === undefined ? undefined : `effort ${value.selection.reasoningEffort}`,
        value.selection.contextWindow === undefined ? undefined : `${value.selection.contextWindow.toLocaleString()} token context`,
        value.intervention === undefined ? undefined : `mode ${value.intervention}`,
        value.reviewGuidelines === undefined
          ? undefined
          : value.reviewGuidelines.length === 0 ? 'review rules disabled here' : 'review rules active',
      ].filter(Boolean)
      return text(`${parts.join(' · ')}${value.warning === undefined ? '' : `\nNote: ${value.warning}`}`)
    },
  },
  timeoutMs: 15 * 60 * 1000,
  async execute(args, exec) {
    const llm = ctx.get('llm')
    if (llm === undefined) throw new Error('The llm service is not available in this Host, so no advisor can be selected.')
    if (exec.agent === undefined) throw new Error('advisor_select needs a calling agent')
    if (resolveFor(exec.agent)?.enabled !== true) {
      throw new Error('Advisor mode is disabled for this session. Enable it in the advisor selector or via /advisor first.')
    }

    const rootId = rootIdOfAgent(ctx, exec.agent)
    const taskState = stateOf(rootId)
    const currentEffective = effectiveFor(exec.agent)
    const intervention = args.intervention !== undefined ? normalizeIntervention(args.intervention) : undefined
    const reviewEverySteps = args.reviewEverySteps !== undefined ? normalizeReviewEverySteps(Number(args.reviewEverySteps)) : undefined
    // `undefined` leaves the rules untouched, `''` disables them for the
    // target scope, any other text replaces them.
    const reviewGuidelines = args.reviewGuidelines !== undefined
      ? normalizeReviewGuidelines(args.reviewGuidelines)
      : undefined

    if (args.clear === true) {
      const scope = args.scope ?? 'session'
      let warning
      try {
        saveStore(writeAdvisorPreference({
          scope,
          sessionId: rootId,
          hasSelection: true,
          selection: null,
          intervention,
          reviewEverySteps,
          reviewGuidelines,
        }))
              } catch (error) {
        warning = error instanceof Error ? error.message : String(error)
      }
      taskState.declined = true
      // Only a persisted clear changes the effective route; record it so the
      // next re-enable is a real transition, not a silent un-decline.
      if (warning === undefined) taskState.lastRouteKey = routeIdentity(null)
      return {
        cleared: true,
        scope,
        intervention: intervention ?? currentEffective.intervention,
        reviewEverySteps: reviewEverySteps ?? currentEffective.reviewEverySteps,
        message: 'Advisor turned off for this scope.',
        ...(warning === undefined ? {} : { warning }),
      }
    }

    const explicit = typeof args.provider === 'string' && typeof args.model === 'string'
    const firstSetup = currentEffective.selection === undefined
    let chosen

    if (!explicit && (intervention !== undefined || reviewEverySteps !== undefined || reviewGuidelines !== undefined)
      && currentEffective.activeSelection !== undefined) {
      // Updating intervention mode / step interval without changing model.
      chosen = currentEffective.activeSelection
    } else if (explicit && (firstSetup === false || args.userNamed === true)) {
      chosen = {
        provider: args.provider,
        model: args.model,
        ...(typeof args.reasoningEffort === 'string' ? { reasoningEffort: args.reasoningEffort } : {}),
      }
    } else {
      const routes = await loadCatalogue()
      const usable = routes.filter(route => route.error === undefined)
      if (usable.length === 0) {
        const failures = routes.filter(route => route.error !== undefined).map(route => `${route.provider}: ${route.error}`)
        throw new Error(`No advisor model is available. ${failures.join('; ')}`)
      }
      const preferred = explicit ? { provider: args.provider, model: args.model } : currentEffective.activeSelection
      const ordered = [...usable].sort((left, right) => {
        if (preferred === undefined) return 0
        const leftPreferred = left.provider === preferred.provider && left.model === preferred.model ? -1 : 0
        const rightPreferred = right.provider === preferred.provider && right.model === preferred.model ? -1 : 0
        return leftPreferred - rightPreferred
      })
      const shown = ordered.slice(0, 14)
      const routeByLabel = new Map()
      const options = shown.map((route) => {
        const label = `${route.modelName} · ${route.provider}`
        routeByLabel.set(label, route)
        return {
          label,
          description: `${route.model}${route.description === undefined ? '' : ` — ${route.description}`}`,
        }
      })
      const userQuestions = ctx.get('userQuestions')
      if (userQuestions === undefined) {
        throw new Error('The userQuestions service is not available, so the advisor picker cannot be shown. Call advisor_select again with provider and model.')
      }
      const runtimeText = RUNTIME_TEXT[detectLanguage(exec.agent.session.deriveMessages())]
      const result = await userQuestions.askTimed({
        questions: [{
          id: 'advisor-model',
          header: runtimeText.pickerHeader,
          question: runtimeText.pickerQuestion,
          detail: runtimeText.pickerDetail,
          options,
        }],
        agent: exec.agent,
        signal: exec.signal,
      }, exec.callId, SELECT_WAIT_MS)

      if (result !== undefined && 'pending' in result) {
        taskState.declined = true
        return {
          pending: true,
          message: 'No advisor model was chosen yet. Continue the task with your own tools; call advisor_select again if the user later names one.',
        }
      }
      const answer = result?.answers?.[0]
      if (answer === undefined || (answer.selected.length === 0 && answer.custom === undefined)) {
        taskState.declined = true
        return {
          pending: false,
          message: 'The user skipped choosing an advisor model. Carry on without one; do not consult it for this task.',
        }
      }
      if (answer.selected.length > 0) {
        const route = routeByLabel.get(answer.selected[0])
        if (route === undefined) throw new Error(`Unknown advisor option ${JSON.stringify(answer.selected[0])}.`)
        chosen = { provider: route.provider, model: route.model }
      } else {
        const custom = String(answer.custom).trim()
        const matched = usable.find(route => route.model === custom || route.modelName === custom || `${route.provider}/${route.model}` === custom)
        if (matched === undefined) throw new Error(`No registered route matches ${JSON.stringify(custom)}. Call advisor_models to list the exact ids.`)
        chosen = { provider: matched.provider, model: matched.model }
      }
    }

    const info = await describeRoute(chosen, exec.signal)
    if (chosen.reasoningEffort !== undefined) {
      const allowed = effortIds(info)
      if (allowed.length > 0 && !allowed.includes(chosen.reasoningEffort)) {
        throw new Error(`Model ${chosen.model} does not accept effort ${JSON.stringify(chosen.reasoningEffort)}. Available: ${allowed.join(', ')}`)
      }
    }
    const selection = {
      provider: chosen.provider,
      model: chosen.model,
      ...(chosen.reasoningEffort === undefined ? {} : { reasoningEffort: chosen.reasoningEffort }),
    }
    const scope = firstSetup ? 'global' : (args.scope ?? 'global')
    taskState.declined = false
    let warning
    try {
      saveStore(writeAdvisorPreference({
        scope,
        sessionId: rootId,
        hasSelection: true,
        selection,
        ...(firstSetup ? {} : { hasEnabled: true, enabled: true }),
        intervention,
        reviewEverySteps,
        reviewGuidelines,
      }))
          } catch (error) {
      warning = error instanceof Error ? error.message : String(error)
    }

    // This call may have switched the mode away from (or back to) periodic
    // review or re-enabled the session, so the next step's tool set is
    // refreshed immediately. The preference write already emitted a config
    // event; calling the runtime sync also covers hosts without a subscriber.
    syncRuntimeInstances(rootId)

    return {
      selection: {
        ...selection,
        ...(info.context === undefined ? {} : { contextWindow: info.context.contextWindow }),
      },
      intervention: intervention ?? currentEffective.intervention,
      reviewEverySteps: reviewEverySteps ?? currentEffective.reviewEverySteps,
      ...(freshStore().sessions?.[rootId]?.reviewGuidelines !== undefined
        ? { reviewGuidelines: freshStore().sessions[rootId].reviewGuidelines }
        : freshStore().reviewGuidelines === undefined ? {} : { reviewGuidelines: freshStore().reviewGuidelines }),
      scope,
      ...(warning === undefined ? {} : { warning }),
    }
  },
}

const modelsTool = {
  name: 'advisor_models',
  description: 'List the registered LLM routes and models that can serve as the advisor, plus the current advisor choice and intervention mode. Read-only and free. Pass `includeReport: true` to also receive this task\'s Markdown review report (requirements, review history, user stances, adoption, diff --stat) for a PR description appendix.',
  parameters: objectSchema({
    includeReport: {
      type: 'boolean',
      description: 'Set true to include the Markdown review report of this task in the result.',
    },
  }),
  output: {
    schema: objectSchema({
      current: objectSchema({
        provider: { type: 'string' },
        model: { type: 'string' },
        reasoningEffort: { type: 'string' },
      }),
      intervention: { type: 'string' },
      reviewEverySteps: { type: 'number' },
      spend: { type: 'string' },
      report: { type: 'string' },
      restricted: { type: 'boolean' },
      providers: {
        type: 'array',
        items: objectSchema({
          provider: { type: 'string' },
          name: { type: 'string' },
          models: {
            type: 'array',
            items: objectSchema({
              model: { type: 'string' },
              name: { type: 'string' },
              efforts: { type: 'array', items: { type: 'string' } },
              contextWindow: { type: 'number' },
              supportsImages: { type: 'boolean' },
              restricted: { type: 'boolean' },
            }),
          },
          error: { type: 'string' },
        }),
      },
    }),
    render: (_args, value) => {
      const lines = []
      const current = value.current
      lines.push(current === undefined
        ? 'Advisor: not chosen (or set to None). Pick one in the UI advisor selector or call advisor_select.'
        : `Advisor now: ${routeLabel(current.provider, current.model)}${current.reasoningEffort === undefined ? '' : ` · effort ${current.reasoningEffort}`} (${value.intervention ?? 'on_demand'}${value.intervention !== 'on_demand' ? ` / every ${value.reviewEverySteps ?? 10} steps` : ''})`)
      // The usage ledger was already returned by `execute` but never shown to
      // the main model: append it so the spend is visible where it is asked for.
      if (value.spend !== undefined) lines.push(value.spend)
      if (typeof value.report === 'string' && value.report.length > 0) {
        lines.push('', '--- review report (Markdown) ---', value.report)
      }
      for (const provider of value.providers) {
        lines.push('', `${provider.name ?? provider.provider} (${provider.provider})`)
        if (provider.error !== undefined) {
          lines.push(`  unavailable: ${provider.error}`)
          continue
        }
        for (const model of provider.models) {
          const extras = [
            model.contextWindow === undefined ? undefined : `${model.contextWindow.toLocaleString()} ctx`,
            model.efforts === undefined || model.efforts.length === 0 ? undefined : `effort: ${model.efforts.join('/')}`,
            model.supportsImages ? 'images' : undefined,
            model.restricted ? 'restricted' : undefined,
          ].filter(Boolean)
          lines.push(`  - ${model.name ?? model.model} — ${model.model}${extras.length === 0 ? '' : ` (${extras.join(' · ')})`}`)
        }
      }
      return text(lines.join('\n'))
    },
  },
  timeoutMs: 120 * 1000,
  async execute(args, exec) {
    // One shared, enriched catalogue (same cache the Host UI selector uses):
    // a provider with dozens of models must not serialize into a minute of
    // awaits, and one hung route must not sink the whole listing.
    const llm = ctx.get('llm')
    if (llm === undefined) throw new Error('The llm service is not available in this Host, so no advisor model can be called.')
    if (exec.agent !== undefined && resolveFor(exec.agent)?.enabled !== true) {
      throw new Error('Advisor mode is disabled for this session. Enable it in the advisor selector or via /advisor first.')
    }
    const effective = effectiveFor(exec.agent)
    const { providers: catalogue } = await readModelCatalogue(llm)
    const providers = catalogue.map(provider => ({
      provider: provider.provider,
      name: provider.name,
      models: (provider.models ?? []).map(model => ({
        model: model.model,
        name: model.name,
        ...(model.efforts === undefined ? {} : { efforts: model.efforts }),
        ...(model.contextWindow === undefined ? {} : { contextWindow: model.contextWindow }),
        ...(model.supportsImages === true ? { supportsImages: true } : {}),
        ...(isUntrustedRoute({ provider: provider.provider, model: model.model }, effective?.untrustedProviders ?? []) ? { restricted: true } : {}),
      })),
      ...(provider.error === undefined ? {} : { error: provider.error }),
    }))
    const taskState = effective.rootId === undefined ? undefined : stateOf(effective.rootId)
    /** @type {{ current?: any, restricted?: boolean, intervention: string, reviewEverySteps: number, spend?: string, providers: any[], report?: string }} */
    const result = {
      ...(effective.activeSelection === undefined ? {} : { current: effective.activeSelection }),
      ...(effective.activeSelection !== undefined && isUntrustedRoute(effective.activeSelection, effective.untrustedProviders ?? []) ? { restricted: true } : {}),
      intervention: effective.intervention,
      reviewEverySteps: effective.reviewEverySteps,
      ...(taskState === undefined || usageLine(taskState.usage) === undefined ? {} : { spend: usageLine(taskState.usage) }),
      providers,
    }
    if (args?.includeReport === true && taskState !== undefined) {
      let diffStat
      if (typeof deps.collectDiffStat === 'function') {
        const cwd = exec.agent?.session?.header?.cwd
        if (typeof cwd === 'string' && cwd.length > 0) {
          try { diffStat = await deps.collectDiffStat(cwd) } catch { diffStat = undefined }
        }
      }
      result.report = buildReviewReport(buildReportData(rootIdOfAgent(ctx, exec.agent), taskState, effective, { diffStat }))
    }
    return result
  },
}

const consultTool = {
  name: 'consult_advisor',
  description: 'Ask the user-chosen advisor model to review the conversation so far. The advisor sees the full conversation including tool results, but it cannot read files, run commands or change anything; it returns advice only. Use it before a multi-step implementation, when stuck, before changing approach, and before reporting completion. When the workspace has unreviewed changes, the runtime also attaches a bounded read-only git diff so the advisor can check what actually landed on disk. If the primary advisor route fails, the runtime may retry on a configured backup route and the result names the route that answered. Call advisor_select first if no advisor model is chosen.',
  parameters: objectSchema({
    question: {
      type: 'string',
      description: 'What the advisor should check now. One or two sentences; the conversation is already included, so do not restate the task.',
    },
    focus: {
      type: 'array',
      items: { type: 'string' },
      description: 'Optional aspects to weigh hardest, such as correctness, missing callers, edge cases, tests, or scope creep.',
    },
    evidence: {
      type: 'string',
      description: 'What was verified and the real outcome: exact commands or tests and what they printed. Omit before implementation. Never claim a check that did not run.',
    },
    includeDiff: {
      type: 'boolean',
      description: 'Force (true) or suppress (false) the read-only repository diff attached to this review. By default it is attached when the workspace has unreviewed changes.',
    },
  }),
  output: {
    schema: objectSchema({
      advice: { type: 'string' },
      provider: { type: 'string' },
      model: { type: 'string' },
      round: { type: 'number' },
      usage: { type: 'string' },
      omitted: { type: 'number' },
      unavailable: { type: 'boolean' },
      interrupted: { type: 'boolean' },
      fallback: { type: 'boolean' },
      severity: { type: 'string' },
      spend: { type: 'string' },
      note: { type: 'string' },
      restricted: { type: 'boolean' },
    }, ['advice', 'provider', 'model', 'round']),
    render: (_args, value) => text([
      `Advisor · ${value.provider} / ${value.model}${value.round === undefined ? '' : ` · round ${value.round}`}${value.severity === undefined ? '' : ` · ${value.severity.toUpperCase()}`}`,
      '',
      value.advice,
      ...value.note === undefined ? [] : ['', value.note],
      ...value.usage === undefined ? [] : ['', `usage: ${value.usage}`],
      ...value.spend === undefined ? [] : ['', value.spend],
    ].join('\n')),
  },
  timeoutMs: (timeoutSeconds + 60) * 1000,
  async execute(args, exec) {
    if (exec.agent === undefined) throw new Error('consult_advisor needs a calling agent')
    // A Host that can offer the tool per Agent already keeps it out of these
    // scopes; the check also covers a step that captured its tools before the
    // mode changed, and a Host that cannot narrow the tool set at all.
    if (isSubagentAgent(exec.agent)) {
      throw new Error('A subagent cannot consult the advisor: the review covers the parent task, and a subagent call would settle the parent gate. Report your findings to the parent agent instead.')
    }
    const resolved = resolveFor(exec.agent)
    if (resolved?.enabled !== true) {
      throw new Error('Advisor mode is disabled for this session. Enable it in the advisor selector or via /advisor first.')
    }
    const effective = effectiveFor(exec.agent)
    if (effective.intervention === 'proactive') {
      throw new Error(`The advisor runs in periodic review mode for this task: the runtime reviews every ${effective.reviewEverySteps} weighted steps and before delivery on its own. Do not call consult_advisor; finish the work you are on.`)
    }
    const selection = effective.activeSelection
    if (selection === undefined) {
      throw new Error('No advisor model is chosen for this task. Tell the user to pick one in the advisor selector (or call advisor_select), then consult_advisor again.')
    }
    const rootId = effective.rootId
    const state = stateOf(rootId)
    if (state.consultations >= maxConsultations) {
      throw new Error(`This task already used its ${maxConsultations} advisor consultations. Stop consulting, report the disagreement or unresolved risk to the user, and finish with your own judgement.`)
    }
    if (state.budgetPaused === true) {
      // NEXT-14: name the cap that was actually reached (tokens and/or cost).
      const reason = state.budgetReason ?? (typeof state.budgetSignature === 'string' ? state.budgetSignature.split('|')[1] : undefined)
      if (reason === 'cost' || reason === 'both') {
        const maxCost = effective.maxTaskCostUsd
        throw new Error(`This task has reached its advisor estimated-cost cap (${formatCostUsd(state.usage?.costUsd ?? 0)}${typeof maxCost === 'number' ? ` / ${formatCostUsd(maxCost)}` : ''}${reason === 'both' ? ', and its token budget' : ''}). Automatic and explicit advisor reviews are paused; the user can still trigger a manual review from the advisor panel. Finish with your own judgement and tell the user the budget is used up.`)
      }
      throw new Error(`This task has reached its advisor token budget (${(state.usage?.input ?? 0) + (state.usage?.output ?? 0)} tokens). Automatic and explicit advisor reviews are paused; the user can still trigger a manual review from the advisor panel. Finish with your own judgement and tell the user the budget is used up.`)
    }
    if (state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      throw new Error(`The advisor has failed ${state.consecutiveFailures} times in a row for this task. Stop calling it, continue with your own judgement, and tell the user the advisor is currently unavailable.`)
    }

    const focus = args.focus === undefined || args.focus.length === 0 ? undefined : args.focus.join(', ')
    const cwd = exec.agent.session.header.cwd
    const request = [
      '[review request from the main model]',
      ...cwd === undefined ? [] : [`Working directory: ${cwd}`],
      args.question === undefined ? 'Review the work so far against the user\'s request.' : String(args.question),
      ...focus === undefined ? [] : ['', `Weigh hardest: ${focus}.`],
      ...args.evidence === undefined ? [] : ['', `What was verified (as reported by the main model): ${args.evidence}`],
      ...state.advice.length === 0 ? [] : [
        '',
        'Earlier advice in this task (check each point: adopted, reasonably rejected, or ignored):',
        ...state.advice.slice(-3).map(item => `[round ${item.round}] ${item.text}`),
      ],
      '',
      'Review the conversation above and answer using the required structure. You cannot run commands; for anything that needs inspection, name the exact check the main model should run.',
    ].join('\n')

    const reviewed = await executeReview({
      agent: exec.agent,
      selection,
      systemPrompt: ADVISOR_SYSTEM_PROMPT,
      requestText: request,
      kind: 'consult',
      signal: exec.signal,
      // A consultation of already-changed work deserves the same ground truth
      // as a pre-delivery review; consulting before implementing (clean tree)
      // stays cheap and sends no diff. The caller may override either way.
      withEvidence: args.includeDiff === true
        || (args.includeDiff !== false && state.dirty === true),
    })

    const answeredProvider = reviewed.provider ?? selection.provider
    const answeredModel = reviewed.model ?? selection.model

    if (reviewed.interrupted) {
      return {
        advice: reviewed.cancelled === true
          ? 'Advisor consultation was cancelled by the user. Continue with your own judgement without re-consulting unless the user asks.'
          : 'Advisor consultation was interrupted because the user sent a new message. Read the user\'s new message and decide whether to consult the advisor again.',
        provider: answeredProvider,
        model: answeredModel,
        round: reviewed.round,
        omitted: reviewed.omitted,
        interrupted: true,
      }
    }

    if (reviewed.unavailable) {
      return {
        advice: `Advisor unavailable: ${reviewed.failure}. Continue with your own judgement and say in your reply that the advisor did not answer.`,
        provider: answeredProvider,
        model: answeredModel,
        round: reviewed.round,
        omitted: reviewed.omitted,
        unavailable: true,
      }
    }

    const notes = [
      reviewed.truncated ? 'Truncated: reached advisor output token limit; showing written part.' : undefined,
      reviewed.failure !== undefined ? `partial/timed-out answer: ${reviewed.failure}` : undefined,
      reviewed.usedFallback === true ? 'The primary advisor route failed; this answer came from the configured backup route.' : undefined,
      reviewed.restricted === true ? 'Restricted route: the advisor did not receive the repository diff, repository rules, untracked files or images (provider trust policy).' : undefined,
    ].filter(Boolean)
    const advice = reviewed.text.length === 0
      ? 'The advisor returned no answer. Continue with your own judgement.'
      : clip(reviewed.text, adviceMaxChars)
    const usage = reviewed.usage === undefined
      ? undefined
      : `${reviewed.usage.inputTokens ?? 0} in / ${reviewed.usage.outputTokens ?? 0} out`
    const spend = usageLine(state.usage)
    // NEXT-1: a graded verdict is surfaced next to the advice; a minor one is
    // flagged as non-blocking so the model does not treat it as a delivery stop.
    const severity = reviewed.severity ?? reviewed.verdict?.severity
    const gradeNote = severity === undefined || severity === 'none'
      ? undefined
      : severity === 'minor'
        ? 'Severity: MINOR — optional note, not a delivery blocker.'
        : severity === 'major'
          ? 'Severity: MAJOR — address this before delivering.'
          : 'Severity: BLOCKER — do not deliver until this is fixed or verified. The user cannot accept delivery while a blocker is unresolved; fix it, then consult the advisor again.'
    if (notes.length > 0 && gradeNote !== undefined) notes.push(gradeNote)
    else if (gradeNote !== undefined) notes.push(gradeNote)
    return {
      advice,
      provider: answeredProvider,
      model: answeredModel,
      round: reviewed.round,
      omitted: reviewed.omitted,
      ...(severity === undefined ? {} : { severity }),
      ...(usage === undefined ? {} : { usage }),
      ...(spend === undefined ? {} : { spend }),
      ...(reviewed.restricted === true ? { restricted: true } : {}),
      ...(notes.length === 0 ? {} : { note: notes.join(' · ') }),
      ...(reviewed.usedFallback === true ? { fallback: true } : {}),
    }
  },
}

// v1.1.0 (DECOUPLE-3): all three tools are offered per Agent.
// - Host with `ctx.tools.include`: one per-instance AgentToolRegistry holds
//   every tool, and each Agent's set is refreshed from `offeredToolsFor`.
// - legacy / fake harness without include: plain registration, execute guards.
  const ADVISOR_TOOL_DEFINITIONS = [selectTool, modelsTool, consultTool]

  function syncAgentTools(agent) {
    if (agent === undefined || agent === null || toolGate.registry === undefined) return
    let resolved
    try {
      resolved = resolveFor(agent) ?? {}
    } catch {
      return
    }
    try {
      toolGate.registry.set(agent, offeredToolsFor(isSubagentAgent(agent), resolved.enabled, resolved.intervention))
    } catch {
      // An Agent disposed between capture and use simply keeps its last set.
    }
  }

  function syncAllAgents() {
    for (const agent of liveAgents()) syncAgentTools(agent)
  }

  if (typeof ctx.tools?.include === 'function') {
    const Registry = resolveAgentToolRegistryClass()
    const registry = new Registry()
    for (const definition of ADVISOR_TOOL_DEFINITIONS) {
      track(() => registry.register(definition), `advisor-mode.tool.${definition.name}`)
    }
    try {
      track(() => ctx.tools.include(registry), 'advisor-mode.tools-include')
      toolGate.registry = registry
      syncAllAgents()
    } catch {
      // A Host that rejects the inclusion falls back to plain registration; the
      // execute-time guards still enforce enabled / intervention / subagent scope.
      for (const definition of ADVISOR_TOOL_DEFINITIONS) {
        track(() => ctx.tools.register(definition), `advisor-mode.tool.${definition.name}`)
      }
    }
  } else {
    for (const definition of ADVISOR_TOOL_DEFINITIONS) {
      track(() => ctx.tools.register(definition), `advisor-mode.tool.${definition.name}`)
    }
  }

  return { offerConsultation: syncAgentTools, syncAgentTools, syncAllAgents }
}
