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
  getTaskRequirements,
  getTaskReviews,
  getTaskUsage,
  loadStoreCached,
  normalizeIntervention,
  normalizeReviewEverySteps,
  normalizeReviewGuidelines,
  resolveEffectiveConfig,
  subscribeSessionEvents,
  subscribeLiveStatus,
  usageLine,
  writeAdvisorPreference,
} from './state.js'
import { readModelCatalogue, rootSessionIdOf } from './shared.js'
import { loadSessionHistory, savePersistedRequirements } from './history.js'
import { normalizeUserRequirements, requirementsSnapshot } from './requirements.js'

export const name = 'advisor-mode-api'
export const inject = ['webServer']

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
  let presetEvent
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
      } else if (event.type === 'agent-preset/selected') {
        if (presetEvent === undefined) {
          const value = event.data?.agentPreset
          if (typeof value === 'string' && value.length > 0) presetEvent = value
        }
      } else if (event.type === 'user/message' || event.type === 'turn/start' || event.type === 'assistant/message') {
        sawMessage = true
      }
      if (sawMessage && mainModel !== undefined && presetEvent !== undefined) break
    }
  } catch {
    // Fall back to immutable header.
  }
  return {
    preset: presetEvent ?? session.header?.agentPreset,
    isBlank: !sawMessage,
    mainModel,
    mainProvider,
  }
}

/** Load the durable preferences through the race-safe reader cache. */
function readPreferences() {
  return loadStoreCached()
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
      const active = preset === 'advisor' && !isSubagent

      const store = readPreferences()
      // The selector must report what the runtime will actually do, so the
      // preset's published defaults are used instead of hardcoded guesses.
      const defaults = getRuntimeDefaults()
      const effective = resolveEffectiveConfig(store, isBlank ? undefined : rootId, defaults)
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

      return json(res, 200, {
        active,
        isBlank,
        ...(isSubagent ? { isSubagent: true } : {}),
        ...(effective.selection === undefined ? {} : { selection: effective.selection }),
        selectionScope: effective.selectionScope,
        ...(effective.hasSessionOverride ? { hasSessionOverride: true } : {}),
        ...(effective.globalSelection === undefined ? {} : { globalSelection: effective.globalSelection }),
        intervention: effective.intervention,
        reviewEverySteps: effective.reviewEverySteps,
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
        ...(budget?.paused === true ? { budgetPaused: true } : {}),
        ...(typeof defaults?.maxTaskTokens === 'number' ? { maxTaskTokens: defaults.maxTaskTokens } : {}),
        ...(defaults?.repoRules === true ? { repoRulesActive: true, repoRulesPath: defaults.repoRulesPath } : {}),
        ...(withProviders ? { providers: await readCatalogue(refresh) } : {}),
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
      const controls = getRuntimeControls()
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
      const controls = getRuntimeControls()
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
      const controls = getRuntimeControls()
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
        const effective = resolveEffectiveConfig(store, isBlank ? undefined : rootId, getRuntimeDefaults())
        return json(res, 200, {
          ...(effective.selection === undefined ? {} : { selection: effective.selection }),
          selectionScope: effective.selectionScope,
          ...(effective.hasSessionOverride ? { hasSessionOverride: true } : {}),
          ...(effective.globalSelection === undefined ? {} : { globalSelection: effective.globalSelection }),
          intervention: effective.intervention,
          reviewEverySteps: effective.reviewEverySteps,
          ...(effective.reviewGuidelines === undefined ? {} : { reviewGuidelines: effective.reviewGuidelines }),
          ...(effective.reviewGuidelinesDisabled ? { reviewGuidelinesDisabled: true } : {}),
          reviewGuidelinesScope: effective.reviewGuidelinesScope,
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
      } else if (intervention === undefined && reviewEverySteps === undefined && reviewGuidelines === undefined) {
        return json(res, 400, { error: 'nothing to update: provide provider/model, clear, intervention, reviewEverySteps, or reviewGuidelines' })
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
        })
      } catch (error) {
        return json(res, 500, { error: `could not save the advisor choice: ${error instanceof Error ? error.message : String(error)}` })
      }

      const effective = resolveEffectiveConfig(store, isBlank ? undefined : rootId, getRuntimeDefaults())
      return json(res, 200, {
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
      })
    },
  }), 'advisor-mode: select route')
}
