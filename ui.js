/*
 * Advisor mode — Host half of the advisor selector & live status API.
 *
 * Endpoints (loopback-only):
 *   GET  /api/advisor-mode/state?sessionId=…[&refresh=1]
 *   POST /api/advisor-mode/select
 *
 * The preset's tool/runtime half shares `./state.js`, so choices made before
 * a conversation (home / blank session) or during a conversation take effect
 * immediately on the next step or consultation without restarting the session.
 *
 * @module dsh-advisor-mode/ui
 */

import {
  clearAdvisorSessionOverride,
  getLiveStatus,
  publishSessionEvent,
  getRuntimeControls,
  getRuntimeDefaults,
  getTaskBudget,
  getTaskInterval,
  getTaskRequirements,
  getTaskReviews,
  getTaskUsage,
  hasActiveRuntimeSession,
  hasHostRuntimeInstance,
  loadStoreCached,
  normalizeIntervention,
  normalizeReviewEverySteps,
  normalizeReviewGuidelines,
  resolveEffectiveConfig,
  syncRuntimeInstances,
  subscribeSessionEvents,
  subscribeLiveStatus,
  usageLine,
  writeAdvisorPreference,
} from './state.js'
import { presetIdOfSession, readModelCatalogue, rootSessionIdOf } from './shared.js'
import { loadSessionHistory, savePersistedRequirements } from './history.js'
import { buildReportData, buildReviewReport, safeReportFilename } from './report.js'
import { normalizeUserRequirements, requirementsSnapshot } from './requirements.js'
import { isUntrustedRoute, normalizeUntrustedProviders } from './trust.js'

export const name = 'advisor-mode-api'
export const inject = ['webServer']

// NEXT-21: the advisor runtime can be mounted by the built-in `advisor` preset
// (root entry, legacy) or by any other preset through the standalone
// `@fuyu1993/dsh-advisor-mode/core` row. Both module names identify an
// advisor-enabled composition.
const ADVISOR_MODULE_NAMES = new Set(['@fuyu1993/dsh-advisor-mode', '@fuyu1993/dsh-advisor-mode/core'])
const DEFAULT_ADVISOR_PRESETS = ['advisor']

/**
 * Preset ids whose active composition mounts the advisor runtime.
 *
 * Uses the Host's `agentPresets.inspectCompositions()` when available (DSH
 * 0.3+) and falls back to the built-in `advisor` preset on older hosts or when
 * the service reports nothing.
 */
function advisorPresetsOf(ctx) {
  const found = new Set()
  try {
    const agentPresets = ctx.get('agentPresets')
    const compositions = typeof agentPresets?.inspectCompositions === 'function' ? agentPresets.inspectCompositions() : undefined
    if (Array.isArray(compositions)) {
      for (const composition of compositions) {
        if (typeof composition?.id !== 'string' || composition.id.length === 0) continue
        const modules = Array.isArray(composition.modules) ? composition.modules : []
        if (modules.some(module => ADVISOR_MODULE_NAMES.has(module?.moduleName))) found.add(composition.id)
      }
    }
  } catch {
    // Unknown host shape: keep the built-in preset below.
  }
  if (found.size === 0) found.add('advisor')
  return [...found]
}

const MAX_BODY = 16 * 1024
/** Matches the runtime's own fallback when the preset publishes no timeout. */
const DEFAULT_TIMEOUT_SECONDS = 300

/**
 * The preset's per-call timeout, so the selector can state the real limit.
 *
 * The Host UI half is a separate plugin row and cannot read the preset's config,
 * so the value arrives through the shared runtime-defaults registry. Without a
 * preset half loaded (Host UI only), the runtime's own default applies.
 */
function timeoutSecondsOf(defaults) {
  const value = defaults?.timeoutSeconds
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : DEFAULT_TIMEOUT_SECONDS
}

/** Only the local machine may reach these endpoints. */
function isLoopback(req) {
  const address = req.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/** Same-origin writes only: reject a cross-site POST before reading its body. */
function sameOrigin(req) {
  if (String(req.headers['sec-fetch-site'] ?? '').toLowerCase() === 'cross-site') return false
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin.length === 0 || origin === 'null') return true
  let scheme
  let host
  try {
    const parsed = new URL(origin)
    scheme = parsed.protocol
    host = parsed.hostname.replace(/^\[|\]$/g, '')
  } catch {
    return false
  }
  if (scheme !== 'http:' && scheme !== 'https:') {
    const requestHost = String(req.headers.host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '')
    return requestHost === '127.0.0.1' || requestHost === 'localhost' || requestHost === '::1'
  }
  return host === '127.0.0.1' || host === 'localhost' || host === '::1'
}

function json(res, status, value) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(value))
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new Error('body too large')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error('invalid JSON body')
  }
}

/**
 * Inspect session events to determine the active preset and whether the
 * conversation has actually started (non-blank).
 */
function inspectSession(session) {
  if (session === undefined) return { preset: undefined, isBlank: true }
  // The durable `model/selection` event is the only place the session's current
  // model is recorded; the UI uses it to warn when the advisor is the same model.
  let mainModel
  let mainProvider
  let sawMessage = false
  try {
    const events = session.snapshotEvents()
    // Reverse: the newest preset/model selection decides, and any message makes
    // the conversation non-blank. Stop as soon as every fact is known.
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event.type === 'model/selection') {
        if (mainModel === undefined) {
          const value = event.data
          if (value !== null && typeof value === 'object' && typeof value.model === 'string') {
            mainModel = value.model
            if (typeof value.provider === 'string' && value.provider.length > 0) mainProvider = value.provider
          }
        }
      } else if (event.type === 'agent-preset/selected' || event.type === 'user/message' || event.type === 'turn/start' || event.type === 'assistant/message') {
        if (event.type !== 'agent-preset/selected') sawMessage = true
      }
      if (sawMessage && mainModel !== undefined) break
    }
  } catch {
    // Fall back to immutable header.
  }
  return {
    preset: presetIdOfSession(session),
    isBlank: !sawMessage,
    mainModel,
    mainProvider,
  }
}

/** Load the durable preferences through the race-safe reader cache. */
function readPreferences() {
  return loadStoreCached()
}

/**
 * Compute the capability flags for one session (v1.1.0 / DECOUPLE-4).
 *
 * One helper serves GET /state and every POST /select response so both agree:
 *   - Host-level runtime (`hostMounted`): every non-subagent, non-excluded
 *     preset is `available`; `enabled` is the resolved switch.
 *   - Legacy preset-only mode: only presets carrying a mounted runtime are
 *     `available`, and `enabled` is `available && effective.enabled`.
 * `active` is kept as a compatibility alias for "advisor UI applies here".
 */
/**
 * @param {any} ctx
 * @param {any} options
 */
function availabilityOf(ctx, options) {
  const { rootId, preset, isSubagent, hostMounted, effective, advisorPresets } = options
  if (hostMounted) {
    const available = !isSubagent && effective.excluded !== true
    return { available, enabled: available && effective.enabled === true, active: available }
  }
  const computedPresets = advisorPresets ?? advisorPresetsOf(ctx)
  const presetActive = !isSubagent && (computedPresets.includes(preset) || hasActiveRuntimeSession(rootId))
  return { available: presetActive, enabled: presetActive && effective.enabled === true, active: presetActive }
}

export function apply(ctx) {
  const webServer = ctx.get('webServer')
  if (webServer === undefined) return

  /**
   * The provider + model directory, enriched with reasoning efforts & context
   * metadata. Shared with the preset runtime through the one 60s catalogue
   * cache in shared.js, so both halves read the same list and neither pays for
   * its own resolveModelInfo sweep.
   */
  async function readCatalogue(forceRefresh = false) {
    const llm = ctx.get('llm')
    if (llm === undefined) return []
    try {
      const { providers } = await readModelCatalogue(llm, { forceRefresh })
      return providers
    } catch {
      return []
    }
  }

  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/state',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })

      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const sessionId = url.searchParams.get('sessionId') ?? undefined
      const refresh = url.searchParams.get('refresh') === '1'
      // Status polling does not need the model directory: rebuilding it costs a
      // resolveModelInfo per model, and the UI already holds the last copy.
      const withProviders = url.searchParams.get('providers') !== '0'
      const session = sessionId === undefined ? undefined : ctx.get('sessions')?.get(sessionId)
      const isSubagent = session?.header?.parentSession !== undefined
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId
      const { preset, isBlank, mainModel, mainProvider } = inspectSession(session)
      const advisorPresets = advisorPresetsOf(ctx)
      const store = readPreferences()
      // The selector must report what the runtime will actually do, so the
      // preset's published defaults are used instead of hardcoded guesses.
      const defaults = getRuntimeDefaults(rootId)
      // v1.1.0 (DECOUPLE-4): the Host-level runtime serves every preset; a
      // preset is "available" unless it is in `excludedPresets` (default chat).
      const hostMounted = hasHostRuntimeInstance()
      const effective = resolveEffectiveConfig(store, rootId, defaults, { presetId: preset, isSubagent })
      const { available, enabled, active } = availabilityOf(ctx, {
        session, rootId, preset, isSubagent, hostMounted, effective, advisorPresets,
      })
      // NEXT-20: whether the selected advisor route (and the configured backup)
      // is restricted by the provider trust policy.
      const untrustedProviders = normalizeUntrustedProviders(defaults?.untrustedProviders)
      const restricted = effective.selection !== null && effective.selection !== undefined
        && isUntrustedRoute(effective.selection, untrustedProviders)
      const fallbackRestricted = defaults?.fallback !== undefined && isUntrustedRoute(defaults.fallback, untrustedProviders)
      const live = getLiveStatus(rootId)
      // FEAT-7: after a Host restart the in-memory registries are empty until
      // the task runs again, so the persisted lightweight history fills the gap.
      const saved = isSubagent ? undefined : loadSessionHistory(rootId)
      const usage = getTaskUsage(rootId) ?? saved?.usage
      const spend = usage === undefined ? undefined : usageLine(usage)
      const reviews = getTaskReviews(rootId) ?? (saved === undefined ? undefined : {
        ...(saved.reviewStats ?? { reviews: 0, noConcerns: 0, advised: 0 }),
        ...(saved.adoption === undefined ? {} : { adoption: saved.adoption }),
        recent: saved.recent ?? [],
      })
      const requirements = getTaskRequirements(rootId) ?? (saved?.requirements === undefined ? undefined : requirementsSnapshot(saved.requirements))
      const budget = getTaskBudget(rootId)
      const interval = getTaskInterval(rootId)

      return json(res, 200, {
        active,
        available,
        enabled,
        hostMounted,
        defaultEnabled: effective.defaultEnabled,
        enabledScope: effective.enabledScope,
        excludedPresets: effective.excludedPresets,
        ...(effective.globalEnabled === undefined ? {} : { globalEnabled: effective.globalEnabled }),
        isBlank,
        advisorPresets,
        ...(typeof preset === 'string' && preset.length > 0 ? { preset } : {}),
        ...(isSubagent ? { isSubagent: true } : {}),
        ...(effective.selection === undefined ? {} : { selection: effective.selection }),
        selectionScope: effective.selectionScope,
        ...(effective.hasSessionOverride ? { hasSessionOverride: true } : {}),
        ...(effective.globalSelection === undefined ? {} : { globalSelection: effective.globalSelection }),
        intervention: effective.intervention,
        reviewEverySteps: effective.reviewEverySteps,
        ...(restricted ? { restricted: true } : {}),
        ...(fallbackRestricted ? { fallbackRestricted: true } : {}),
        ...(untrustedProviders.length > 0 ? { untrustedProviders } : {}),
        // The dock states the real per-call limit instead of a fixed "5 min".
        timeoutSeconds: timeoutSecondsOf(defaults),
        ...(effective.reviewGuidelines === undefined ? {} : { reviewGuidelines: effective.reviewGuidelines }),
        ...(effective.reviewGuidelinesDisabled ? { reviewGuidelinesDisabled: true } : {}),
        reviewGuidelinesScope: effective.reviewGuidelinesScope,
        ...(mainModel === undefined ? {} : { mainModel }),
        ...(mainProvider === undefined ? {} : { mainProvider }),
        ...(live === undefined ? {} : { live }),
        ...(usage === undefined ? {} : { usage }),
        ...(spend === undefined ? {} : { spend }),
        ...(reviews === undefined ? {} : { reviews }),
        ...(requirements === undefined ? {} : { requirements }),
        ...(budget === undefined ? {} : { budget }),
        ...(interval === undefined ? {} : { interval }),
        ...(defaults?.adaptiveInterval === false ? { adaptiveInterval: false } : {}),
        ...(budget?.paused === true ? { budgetPaused: true } : {}),
        ...(typeof defaults?.maxTaskTokens === 'number' ? { maxTaskTokens: defaults.maxTaskTokens } : {}),
        ...(typeof defaults?.maxTaskCostUsd === 'number' ? { maxTaskCostUsd: defaults.maxTaskCostUsd } : {}),
        ...(defaults?.repoRules === true ? { repoRulesActive: true, repoRulesPath: defaults.repoRulesPath } : {}),
        ...(withProviders ? {
          providers: await readCatalogue(refresh).then(providers => providers.map(provider => ({
            ...provider,
            ...(Array.isArray(provider.models) ? {
              models: provider.models.map(model => ({
                ...model,
                ...(isUntrustedRoute({ provider: provider.provider, model: model.model }, untrustedProviders) ? { restricted: true } : {}),
              })),
            } : {}),
          }))),
        } : {}),
      })
    },
  }), 'advisor-mode: state route')

  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/events',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })

      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const sessionId = url.searchParams.get('sessionId') ?? undefined
      const session = sessionId === undefined ? undefined : ctx.get('sessions')?.get(sessionId)
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId

      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      })

      const writeSse = (event, data) => {
        try {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        } catch {
          // Socket already closed.
        }
      }

      writeSse('live', { live: getLiveStatus(rootId) ?? null })
      const unsubscribeLive = subscribeLiveStatus(rootId, (live) => {
        writeSse('live', { live: live ?? null })
      })
      // Usage and preference changes use the same stream, so the spend line and
      // a selection made elsewhere update without waiting for the next poll.
      const unsubscribeEvents = subscribeSessionEvents((event) => {
        if (event.sessionId !== undefined && event.sessionId !== rootId) return
        if (event.usage !== undefined) {
          const spend = usageLine(event.usage)
          writeSse('usage', { usage: event.usage, ...(spend === undefined ? {} : { spend }) })
        } else if (event.reviews !== undefined) {
          writeSse('reviews', { reviews: event.reviews })
        } else if (event.requirements !== undefined) {
          writeSse('requirements', { requirements: event.requirements })
        } else if (event.budget !== undefined) {
          writeSse('budget', { budget: event.budget })
        } else if (event.interval !== undefined) {
          writeSse('interval', { interval: event.interval })
        } else if (event.config === true) {
          writeSse('config', {})
        }
      })
      const heartbeat = setInterval(() => {
        try {
          res.write(': keepalive\n\n')
        } catch {
          // Ignore closed socket.
        }
      }, 25_000)
      heartbeat.unref?.()

      const cleanup = () => {
        clearInterval(heartbeat)
        unsubscribeLive()
        unsubscribeEvents()
      }
      req.on?.('close', cleanup)
      res.on?.('close', cleanup)
    },
  }), 'advisor-mode: events route')

  // FEAT-1: the Dock's cancel button. Loopback + same-origin, like every other
  // write route here; the runtime owns the in-flight call and does the aborting.
  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/cancel',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
      if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden: same-origin JSON writes only' })
      if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return json(res, 415, { error: 'content-type must be application/json' })
      }
      let body
      try {
        body = await readJson(req)
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      const sessionId = typeof body?.sessionId === 'string' && body.sessionId.length > 0 ? body.sessionId : undefined
      if (sessionId === undefined) return json(res, 400, { error: 'sessionId is required' })
      const session = ctx.get('sessions')?.get(sessionId)
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId
      const controls = getRuntimeControls(rootId)
      if (controls === undefined) return json(res, 503, { error: 'the advisor runtime is not loaded in this Host' })
      const result = controls.cancelReview(rootId)
      return json(res, result.ok ? 200 : 409, result.ok
        ? { cancelled: true, sessionId: rootId }
        : { cancelled: false, sessionId: rootId, error: result.error })
    },
  }), 'advisor-mode: cancel route')

  // FEAT-1: "review now" from the panel. The review runs in the background and
  // reports through the live status and SSE, so the answer is 202 at once.
  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/review',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
      if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden: same-origin JSON writes only' })
      if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return json(res, 415, { error: 'content-type must be application/json' })
      }
      let body
      try {
        body = await readJson(req)
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      const sessionId = typeof body?.sessionId === 'string' && body.sessionId.length > 0 ? body.sessionId : undefined
      if (sessionId === undefined) return json(res, 400, { error: 'sessionId is required' })
      const session = ctx.get('sessions')?.get(sessionId)
      const { isBlank } = inspectSession(session)
      if (isBlank) return json(res, 400, { error: 'this conversation has not started yet' })
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId
      const controls = getRuntimeControls(rootId)
      if (controls === undefined) return json(res, 503, { error: 'the advisor runtime is not loaded in this Host' })
      const question = typeof body?.question === 'string' && body.question.trim().length > 0 ? body.question : undefined
      const result = controls.triggerManualReview(rootId, question === undefined ? {} : { question })
      return json(res, result.ok ? 202 : (result.status ?? 409), result.ok
        ? { started: true, sessionId: rootId }
        : { started: false, sessionId: rootId, error: result.error })
    },
  }), 'advisor-mode: review route')

  // NEXT-3: the user corrects the anchored requirements list from the panel.
  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/requirements',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
      if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden: same-origin JSON writes only' })
      if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return json(res, 415, { error: 'content-type must be application/json' })
      }
      let body
      try {
        body = await readJson(req)
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      if (typeof body !== 'object' || body === null) return json(res, 400, { error: 'JSON object body required' })
      const sessionId = typeof body.sessionId === 'string' && body.sessionId.length > 0 ? body.sessionId : undefined
      if (sessionId === undefined) return json(res, 400, { error: 'sessionId is required' })
      if (!Array.isArray(body.items)) return json(res, 400, { error: 'items must be an array' })
      const session = ctx.get('sessions')?.get(sessionId)
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId
      const items = normalizeUserRequirements(body.items)
      // A submission where every entry is blank/invalid is a no-op, not a wipe.
      if (body.items.length > 0 && items.length === 0) {
        const existing = getTaskRequirements(rootId) ?? loadSessionHistory(rootId)?.requirements
        return json(res, 200, { requirements: existing ?? { items: [], stale: false, version: 0, updatedAt: Date.now() } })
      }
      const controls = getRuntimeControls(rootId)
      if (controls?.updateRequirements !== undefined) {
        const result = controls.updateRequirements(rootId, items)
        const current = getTaskRequirements(rootId)
        return json(res, 200, { requirements: current ?? { items, stale: false, version: 0, updatedAt: Date.now() } })
      }
      // Runtime not loaded in this process: persist the edit so it is picked up
      // when the task resumes, and announce it to open streams.
      const existing = loadSessionHistory(rootId)?.requirements ?? { items: [], stale: false, version: 0, updatedAt: 0 }
      const requirements = { items, stale: false, version: (existing.version ?? 0) + 1, updatedAt: Date.now() }
      try {
        savePersistedRequirements(rootId, requirements)
      } catch (error) {
        return json(res, 500, { error: `could not save the requirements: ${error instanceof Error ? error.message : String(error)}` })
      }
      publishSessionEvent({ sessionId: rootId, requirements })
      return json(res, 200, { requirements })
    },
  }), 'advisor-mode: requirements route')

  // NEXT-18: export the task's review report as Markdown. Default response is
  // text/markdown; `format=json` returns `{ filename, markdown }`. The runtime
  // adds a fresh diff stat when loaded; otherwise persisted history is used.
  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/report',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const sessionId = url.searchParams.get('sessionId') ?? undefined
      if (typeof sessionId !== 'string' || sessionId.length === 0) return json(res, 400, { error: 'sessionId is required' })
      const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'zh'
      const format = url.searchParams.get('format') === 'json' ? 'json' : 'markdown'
      const session = ctx.get('sessions')?.get(sessionId)
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId
      const controls = getRuntimeControls(rootId)
      let data
      if (controls?.exportReport !== undefined) {
        try {
          data = await controls.exportReport(rootId, { locale })
        } catch {
          data = undefined
        }
      }
      if (data === undefined) {
        const saved = loadSessionHistory(rootId)
        const usage = getTaskUsage(rootId) ?? saved?.usage
        const reviews = getTaskReviews(rootId) ?? saved ?? { recent: [] }
        const requirements = getTaskRequirements(rootId) ?? saved?.requirements ?? { items: [] }
        const adoption = reviews.adoption ?? saved?.adoption
        data = buildReportData(rootId, {
          usage,
          reviewRecent: reviews.recent ?? [],
          requirements,
          adoption: undefined,
          hydratedAdoption: adoption,
        }, undefined, { locale })
        data.exportedAt = Date.now()
      }
      const markdown = buildReviewReport({ ...data, locale })
      const filename = safeReportFilename(rootId)
      if (format === 'json') return json(res, 200, { filename, markdown })
      const headers = {
        'content-type': 'text/markdown; charset=utf-8',
        'cache-control': 'no-store',
      }
      if (url.searchParams.get('download') === '1') {
        headers['content-disposition'] = `attachment; filename="${filename}"`
      }
      res.writeHead(200, headers)
      res.end(markdown)
    },
  }), 'advisor-mode: report route')

  // NEXT-15: the user explicitly adopts or dismisses one round of advice. The
  // runtime records the stance and writes a user-authored message into the
  // conversation; this route only validates the request.
  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/feedback',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
      if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden: same-origin JSON writes only' })
      if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return json(res, 415, { error: 'content-type must be application/json' })
      }
      let body
      try {
        body = await readJson(req)
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      if (typeof body !== 'object' || body === null) return json(res, 400, { error: 'JSON object body required' })
      const sessionId = typeof body.sessionId === 'string' && body.sessionId.length > 0 ? body.sessionId : undefined
      if (sessionId === undefined) return json(res, 400, { error: 'sessionId is required' })
      if (body.action !== 'adopt' && body.action !== 'dismiss') {
        return json(res, 400, { error: 'action must be adopt or dismiss' })
      }
      if (!Number.isInteger(body.round) || body.round <= 0) {
        return json(res, 400, { error: 'round must be a positive integer' })
      }
      if (body.excerpt !== undefined && typeof body.excerpt !== 'string') {
        return json(res, 400, { error: 'excerpt must be a string' })
      }
      if (typeof body.excerpt === 'string' && body.excerpt.length > 500) {
        return json(res, 400, { error: 'excerpt is too long (max 500 characters)' })
      }
      const session = ctx.get('sessions')?.get(sessionId)
      const { isBlank } = inspectSession(session)
      if (isBlank) return json(res, 400, { error: 'this conversation has not started yet' })
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId
      const controls = getRuntimeControls(rootId)
      if (controls?.decideFeedback === undefined) return json(res, 503, { error: 'the advisor runtime is not loaded in this Host' })
      const result = controls.decideFeedback(rootId, {
        round: body.round,
        action: body.action,
        ...(body.excerpt === undefined ? {} : { excerpt: body.excerpt }),
      })
      if (!result.ok) return json(res, result.status ?? 409, { ok: false, error: result.error })
      return json(res, 200, {
        ok: true,
        sessionId: rootId,
        round: result.round,
        action: result.action,
        queued: result.queued !== false,
        ...(result.reviews === undefined ? {} : { reviews: result.reviews }),
      })
    },
  }), 'advisor-mode: feedback route')

  // NEXT-16: side conversation — the user asks the advisor directly about the
  // current session. GET reads the bounded in-memory dialogue, POST asks a
  // question (or clears/cancels). It never touches the main transcript or gate.
  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/chat',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const sessionIdFromQuery = url.searchParams.get('sessionId') ?? undefined
      if (req.method === 'GET') {
        if (typeof sessionIdFromQuery !== 'string' || sessionIdFromQuery.length === 0) {
          return json(res, 400, { error: 'sessionId is required' })
        }
        const session = ctx.get('sessions')?.get(sessionIdFromQuery)
        const rootId = rootSessionIdOf(ctx, session) ?? sessionIdFromQuery
        const controls = getRuntimeControls(rootId)
        if (controls?.getSideChat === undefined) return json(res, 503, { error: 'the advisor runtime is not loaded in this Host' })
        return json(res, 200, { sessionId: rootId, ...controls.getSideChat(rootId) })
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
      if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden: same-origin JSON writes only' })
      if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return json(res, 415, { error: 'content-type must be application/json' })
      }
      let body
      try {
        body = await readJson(req)
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      if (typeof body !== 'object' || body === null) return json(res, 400, { error: 'JSON object body required' })
      const sessionId = typeof body.sessionId === 'string' && body.sessionId.length > 0 ? body.sessionId : undefined
      if (sessionId === undefined) return json(res, 400, { error: 'sessionId is required' })
      const session = ctx.get('sessions')?.get(sessionId)
      const { isBlank } = inspectSession(session)
      if (isBlank) return json(res, 400, { error: 'this conversation has not started yet' })
      const rootId = rootSessionIdOf(ctx, session) ?? sessionId
      const controls = getRuntimeControls(rootId)
      if (controls?.askSideChat === undefined) return json(res, 503, { error: 'the advisor runtime is not loaded in this Host' })
      if (body.clear === true) {
        const cleared = controls.clearSideChat?.(rootId) ?? { ok: false, status: 503, error: 'side conversation is unavailable' }
        if (!cleared.ok) return json(res, cleared.status ?? 409, { ok: false, error: cleared.error })
        return json(res, 200, { ok: true, sessionId: rootId, messages: cleared.messages ?? [] })
      }
      if (body.cancel === true) {
        const cancelled = controls.cancelSideChat?.(rootId) ?? { ok: false, status: 409, error: 'nothing to cancel' }
        return json(res, cancelled.ok ? 200 : (cancelled.status ?? 409), { ok: cancelled.ok, cancelled: cancelled.ok, sessionId: rootId, ...(cancelled.ok ? {} : { error: cancelled.error }) })
      }
      const message = typeof body.message === 'string' ? body.message.trim() : ''
      if (message.length === 0) return json(res, 400, { error: 'message is required' })
      if (message.length > 2000) return json(res, 400, { error: 'message is too long (max 2000 characters)' })
      if (body.round !== undefined && (!Number.isInteger(body.round) || body.round < 0)) {
        return json(res, 400, { error: 'round must be a non-negative integer' })
      }
      // A client that disconnects before the answer arrives cancels its own
      // side question instead of leaving the call running.
      const controller = new AbortController()
      const onClose = () => {
        if (res.writableEnded === false) {
          controller.abort()
          controls.cancelSideChat?.(rootId)
        }
      }
      res.on?.('close', onClose)
      let result
      try {
        result = await controls.askSideChat(rootId, {
          message,
          ...(body.round === undefined ? {} : { round: body.round }),
          ...(body.includeDiff === undefined ? {} : { includeDiff: body.includeDiff === true }),
          signal: controller.signal,
        })
      } catch (error) {
        result = { ok: false, status: 502, error: error instanceof Error ? error.message : String(error) }
      } finally {
        res.off?.('close', onClose)
      }
      if (res.writableEnded !== false) {
        // Response already gone (client disconnected): nothing left to write.
        if (res.destroyed === true) return
      }
      if (result.ok) {
        return json(res, 200, {
          ok: true,
          sessionId: rootId,
          reply: result.reply,
          messages: result.messages ?? [],
          provider: result.provider,
          model: result.model,
          usedFallback: result.usedFallback === true,
          ...(result.restricted === true ? { restricted: true } : {}),
          ...(result.usage === undefined ? {} : { usage: result.usage }),
          ...(result.callUsage === undefined ? {} : { callUsage: result.callUsage }),
          ...(result.spend === undefined ? {} : { spend: result.spend }),
        })
      }
      return json(res, result.status ?? 502, {
        ok: false,
        ...(result.cancelled === true ? { cancelled: true } : {}),
        error: result.error ?? 'side conversation failed',
        ...(result.messages === undefined ? {} : { messages: result.messages }),
      })
    },
  }), 'advisor-mode: chat route')

  ctx.effect(() => webServer.register({
    kind: 'exact',
    path: '/api/advisor-mode/select',
    handler: async (req, res) => {
      if (!isLoopback(req)) return json(res, 403, { error: 'forbidden: loopback only' })
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
      if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden: same-origin JSON writes only' })
      if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return json(res, 415, { error: 'content-type must be application/json' })
      }

      let body
      try {
        body = await readJson(req)
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      if (typeof body !== 'object' || body === null) {
        return json(res, 400, { error: 'JSON object body required' })
      }

      const sessionIdParam = typeof body.sessionId === 'string' && body.sessionId.length > 0
        ? body.sessionId
        : undefined
      const session = sessionIdParam === undefined ? undefined : ctx.get('sessions')?.get(sessionIdParam)
      const rootId = rootSessionIdOf(ctx, session) ?? sessionIdParam
      const { isBlank } = inspectSession(session)

      // Restore "follow the global default" for this session: drop its saved
      // override instead of writing another one.
      if (body.reset === true) {
        if (rootId === undefined) return json(res, 400, { error: 'reset needs a sessionId' })
        let store
        try {
          store = clearAdvisorSessionOverride(rootId)
        } catch (error) {
          return json(res, 500, { error: `could not clear the session override: ${error instanceof Error ? error.message : String(error)}` })
        }
        const resetDefaults = getRuntimeDefaults(rootId)
        const resetPresetId = inspectSession(session).preset
        const resetIsSubagent = session?.header?.parentSession !== undefined
        const effective = resolveEffectiveConfig(store, rootId, resetDefaults, { presetId: resetPresetId, isSubagent: resetIsSubagent })
        syncRuntimeInstances(rootId)
        const resetUntrusted = normalizeUntrustedProviders(resetDefaults?.untrustedProviders)
        const resetRestricted = effective.selection !== null && effective.selection !== undefined
          && isUntrustedRoute(effective.selection, resetUntrusted)
        const resetHostMounted = hasHostRuntimeInstance()
        const resetFlags = availabilityOf(ctx, {
          session, rootId, preset: resetPresetId, isSubagent: resetIsSubagent, hostMounted: resetHostMounted, effective,
        })
        return json(res, 200, {
          ...(resetRestricted ? { restricted: true } : {}),
          ...(effective.selection === undefined ? {} : { selection: effective.selection }),
          selectionScope: effective.selectionScope,
          ...(effective.hasSessionOverride ? { hasSessionOverride: true } : {}),
          ...(effective.globalSelection === undefined ? {} : { globalSelection: effective.globalSelection }),
          intervention: effective.intervention,
          reviewEverySteps: effective.reviewEverySteps,
          ...(effective.reviewGuidelines === undefined ? {} : { reviewGuidelines: effective.reviewGuidelines }),
          ...(effective.reviewGuidelinesDisabled ? { reviewGuidelinesDisabled: true } : {}),
          reviewGuidelinesScope: effective.reviewGuidelinesScope,
          hostMounted: resetHostMounted,
          active: resetFlags.active,
          available: resetFlags.available,
          enabled: resetFlags.enabled,
          defaultEnabled: effective.defaultEnabled,
          enabledScope: effective.enabledScope,
          excludedPresets: effective.excludedPresets,
          ...(effective.globalEnabled === undefined ? {} : { globalEnabled: effective.globalEnabled }),
        })
      }

      const requestedScope = body.scope === 'session' || body.scope === 'global'
        ? body.scope
        : (isBlank || rootId === undefined ? 'global' : 'session')
      const alsoSetDefault = body.alsoSetDefault === true

      const intervention = body.intervention !== undefined
        ? normalizeIntervention(body.intervention)
        : undefined
      if (body.intervention !== undefined && intervention === undefined) {
        return json(res, 400, { error: 'invalid intervention mode; expected on_demand, proactive or hybrid' })
      }

      const reviewEverySteps = body.reviewEverySteps !== undefined
        ? normalizeReviewEverySteps(Number(body.reviewEverySteps))
        : undefined
      if (body.reviewEverySteps !== undefined && reviewEverySteps === undefined) {
        return json(res, 400, { error: 'invalid reviewEverySteps' })
      }

      // `null` restores inheritance (drop the saved value); `''` on a session
      // scope explicitly disables the rules there instead of inheriting them.
      const reviewGuidelines = body.reviewGuidelines === null
        ? null
        : body.reviewGuidelines !== undefined
          ? normalizeReviewGuidelines(body.reviewGuidelines)
          : undefined
      if (body.reviewGuidelines !== undefined && body.reviewGuidelines !== null && reviewGuidelines === undefined) {
        return json(res, 400, { error: 'invalid reviewGuidelines' })
      }

      // v1.1.0 (DECOUPLE-4): explicit enable switch; independent of the saved
      // model so turning off keeps the selection for the next enable.
      let hasEnabled = false
      let enabled
      if (body.enabled !== undefined) {
        if (typeof body.enabled !== 'boolean') {
          return json(res, 400, { error: 'enabled must be a boolean' })
        }
        hasEnabled = true
        enabled = body.enabled
      }

      const clear = body.clear === true || body.provider === null
      let hasSelection = false
      let selection
      let info

      if (clear) {
        hasSelection = true
        selection = null
      } else if (body.provider !== undefined || body.model !== undefined) {
        if (typeof body.provider !== 'string' || typeof body.model !== 'string'
          || body.provider.length === 0 || body.model.length === 0) {
          return json(res, 400, { error: 'provider and model must be non-empty strings' })
        }
        const llm = ctx.get('llm')
        if (llm === undefined) return json(res, 503, { error: 'llm service is unavailable' })

        selection = {
          provider: body.provider,
          model: body.model,
          ...(typeof body.reasoningEffort === 'string' && body.reasoningEffort.length > 0
            ? { reasoningEffort: body.reasoningEffort }
            : {}),
        }
        try {
          info = await llm.resolveModelInfo(selection.provider, selection.model)
        } catch (error) {
          return json(res, 400, { error: error instanceof Error ? error.message : String(error) })
        }
        if (selection.reasoningEffort !== undefined) {
          const allowed = (info.reasoning?.efforts ?? []).map(effort => effort.id)
          if (allowed.length > 0 && !allowed.includes(selection.reasoningEffort)) {
            return json(res, 400, { error: `unknown reasoning effort; available: ${allowed.join(', ')}` })
          }
        }
        hasSelection = true
      } else if (intervention === undefined && reviewEverySteps === undefined && reviewGuidelines === undefined && !hasEnabled) {
        return json(res, 400, { error: 'nothing to update: provide provider/model, clear, enabled, intervention, reviewEverySteps, or reviewGuidelines' })
      }

      let store
      try {
        store = writeAdvisorPreference({
          scope: requestedScope,
          sessionId: rootId,
          alsoSetDefault,
          selection,
          hasSelection,
          intervention,
          reviewEverySteps,
          reviewGuidelines,
          enabled,
          hasEnabled,
        })
      } catch (error) {
        return json(res, 500, { error: `could not save the advisor choice: ${error instanceof Error ? error.message : String(error)}` })
      }

      const defaults = getRuntimeDefaults(rootId)
      const finalPresetId = inspectSession(session).preset
      const finalIsSubagent = session?.header?.parentSession !== undefined
      const effective = resolveEffectiveConfig(store, rootId, defaults, { presetId: finalPresetId, isSubagent: finalIsSubagent })
      // v1.1.0: apply the new enable/mode state to every Agent's tool set and
      // interrupt work for sessions that just turned off.
      const finalHostMounted = hasHostRuntimeInstance()
      if (finalHostMounted) {
        syncRuntimeInstances(requestedScope === 'session' ? rootId : undefined)
      }
      const finalFlags = availabilityOf(ctx, {
        session, rootId, preset: finalPresetId, isSubagent: finalIsSubagent, hostMounted: finalHostMounted, effective,
      })
      const untrustedProviders = normalizeUntrustedProviders(defaults?.untrustedProviders)
      const restricted = effective.selection !== null && effective.selection !== undefined
        && isUntrustedRoute(effective.selection, untrustedProviders)
      return json(res, 200, {
        ...(restricted ? { restricted: true } : {}),
        ...(effective.selection === undefined ? {} : {
          selection: effective.selection === null
            ? null
            : {
                ...effective.selection,
                ...(info?.context === undefined ? {} : { contextWindow: info.context.contextWindow }),
              },
        }),
        selectionScope: effective.selectionScope,
        ...(effective.hasSessionOverride ? { hasSessionOverride: true } : {}),
        ...(effective.globalSelection === undefined ? {} : { globalSelection: effective.globalSelection }),
        intervention: effective.intervention,
        reviewEverySteps: effective.reviewEverySteps,
        ...(effective.reviewGuidelines === undefined ? {} : { reviewGuidelines: effective.reviewGuidelines }),
        ...(effective.reviewGuidelinesDisabled ? { reviewGuidelinesDisabled: true } : {}),
        reviewGuidelinesScope: effective.reviewGuidelinesScope,
        hostMounted: finalHostMounted,
        active: finalFlags.active,
        available: finalFlags.available,
        enabled: finalFlags.enabled,
        defaultEnabled: effective.defaultEnabled,
        enabledScope: effective.enabledScope,
        excludedPresets: effective.excludedPresets,
        ...(effective.globalEnabled === undefined ? {} : { globalEnabled: effective.globalEnabled }),
      })
    },
  }), 'advisor-mode: select route')
}
