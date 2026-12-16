/*
 * Advisor mode — small shared helpers for the preset runtime and the Host UI.
 *
 * Node built-ins only, so both plugin rows (and the tests) can import it
 * without loading Cordis services. This is where the logic that used to be
 * duplicated between index.js and ui.js lives: parent-session resolution,
 * bounded concurrency / timeouts, and the one model catalogue cache.
 *
 * @module dsh-advisor-mode/shared
 */


/** Default per-call advisor timeout when the preset config does not set one. */
export const DEFAULT_TIMEOUT_SECONDS = 300
/** Consecutive failing tool calls that force an early review in every mode. */
export const ERROR_STREAK_TRIGGER = 2
/**
 * Consecutive advisor failures that stop the runtime from retrying within a
 * turn. Without it a broken route would be retried on every step; with it the
 * task degrades to "no advisor" until the next turn while spending no quota.
 */
export const MAX_CONSECUTIVE_FAILURES = 2
/** Upper bound on per-task runtime state. */
export const MAX_TRACKED_TASKS = 200
/** Distinct working trees whose change a single task may accumulate. */
export const MAX_TRACKED_DIRTY_CWDS = 3
/** How long the model picker waits for the user before giving up. */
export const SELECT_WAIT_MS = 10 * 60 * 1000

/** Model metadata (efforts, context window, images) is reused for one minute. */
export const MODEL_CATALOGUE_TTL_MS = 60_000
/** A Host that cannot describe a route quickly must not stall a listing. */
export const MODEL_INFO_TIMEOUT_MS = 2_000
/** How many resolveModelInfo calls one catalogue build may keep in flight. */
export const MODEL_INFO_CONCURRENCY = 6

/** A DSH text block list. */
export const text = value => [{ type: 'text', text: value }]

/** A closed object schema (additionalProperties false) for tool parameters. */
export const objectSchema = (properties, required = []) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  ...(required.length === 0 ? {} : { required }),
})

export function clip(value, limit) {
  const string = typeof value === 'string' ? value : String(value ?? '')
  return string.length > limit ? `${string.slice(0, limit)}\n…[truncated ${string.length - limit} chars]` : string
}

/**
 * Resolve `promise`, or undefined when it neither settles in time nor aborts.
 *
 * Model metadata is optional decoration: a slow provider must not stall the
 * whole catalogue, so the wait is bounded and the abandoned call is aborted.
 */
export async function withTimeout(promise, timeoutMs, controller) {
let timer
try {
  return await Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => {
        controller?.abort()
        resolve(undefined)
      }, timeoutMs)
      timer.unref?.()
    }),
  ])
} finally {
  clearTimeout(timer)
}
}

/** Run `worker` over `items` with at most `limit` calls in flight. */
export async function mapLimit(items, limit, worker) {
const results = new Array(items.length)
let cursor = 0
async function run() {
  while (cursor < items.length) {
    const index = cursor
    cursor += 1
    results[index] = await worker(items[index], index)
  }
}
await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()))
return results
}

export function deepFreeze(value) {
if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
for (const nested of Object.values(value)) deepFreeze(nested)
return Object.freeze(value)
}

export function effortIds(info) {
  // A Host that could not describe the route yields undefined here, and a
  // missing route must degrade, never throw inside a review.
  return (info?.reasoning?.efforts ?? []).map(effort => effort.id)
}

/** Stable identity of the route an advisor call would actually use. */
export function routeIdentity(selection) {
  if (selection === null) return 'none'
  if (selection === undefined) return 'unset'
  return `${selection.provider}\u0000${selection.model}\u0000${selection.reasoningEffort ?? ''}`
}


/**
 * Walk durable `parentSession` links so subagents resolve to the same root task.
 * @param ctx - the Cordis context (uses the optional `sessions` service).
 * @param session - a session-like object with a `header`.
 * @returns the root session id, or undefined without a header.
 */
export function rootSessionIdOf(ctx, session) {
  if (session === undefined || session === null) return undefined
  let header = session.header
  if (header === undefined) return undefined
  const seen = new Set([header.id])
  const sessions = ctx.get?.('sessions')
  while (header.parentSession !== undefined && !seen.has(header.parentSession)) {
    const parent = sessions?.get(header.parentSession)
    if (parent === undefined) return header.parentSession
    seen.add(parent.header.id)
    header = parent.header
  }
  return header.id
}

/**
 * Resolve the root task of an Agent: the subagents service when it can answer,
 * else the durable header chain. Returns `agent.id` for a header-less agent.
 * @param ctx - the Cordis context.
 * @param agent - a live Agent.
 * @returns the root session id, or undefined for an undefined Agent.
 */
export function rootIdOfAgent(ctx, agent) {
  if (agent === undefined || agent === null) return undefined
  const subagents = ctx.get?.('subagents')
  if (subagents !== undefined) {
    try {
      const root = subagents.rootOf(agent)
      if (root?.session?.header?.id !== undefined) return root.session.header.id
    } catch {
      // Fall back to the header chain below.
    }
  }
  if (agent.session?.header === undefined) return agent.id
  return rootSessionIdOf(ctx, agent.session) ?? agent.id
}

/**
 * The preset a Session currently runs under (v1.1.0 / DECOUPLE-1).
 *
 * The newest durable `agent-preset/selected` event wins, falling back to the
 * immutable creation header. Both core.js and ui.js use this one helper so a
 * session that switched from Standard to Advisor (or the reverse) is judged by
 * its current composition rather than its header.
 *
 * @param session - a session-like object with `snapshotEvents()` and/or `header`.
 * @returns the non-empty preset id, or undefined.
 */
export function presetIdOfSession(session) {
  if (session === undefined || session === null) return undefined
  try {
    const events = session.snapshotEvents?.()
    if (Array.isArray(events)) {
      for (let index = events.length - 1; index >= 0; index -= 1) {
        const event = events[index]
        if (event?.type === 'agent-preset/selected') {
          const value = event.data?.agentPreset
          if (typeof value === 'string' && value.length > 0) return value
        }
      }
    }
  } catch {
    // Fall back to the header below.
  }
  const header = session.header?.agentPreset
  return typeof header === 'string' && header.length > 0 ? header : undefined
}

/**
 * Load the provider + model directory, enriched with per-model metadata, with
 * one shared 60s cache per `llm` service instance and one in-flight build.
 *
 * Both plugin rows (the Host UI half and the preset runtime) hold the same llm
 * service in a Host, so they share one cache and one build instead of each
 * resolving every model's metadata on its own. Tests with distinct mock llm
 * objects stay isolated because the cache is keyed by object identity.
 *
 * @param llm - the Host's llm service (`listProviders`, `listModels`, optional `resolveModelInfo`).
 * @param options - `{ forceRefresh, timeoutMs, concurrency, now }`.
 * @returns `{ providers, fetchedAt }` where providers is
 *   `[{ provider, name, models: [{ model, name, description?, efforts?, defaultEffort?, contextWindow?, supportsImages? }], error? }]`.
 */
export async function readModelCatalogue(llm, options = {}) {
  if (llm === undefined || llm === null) return { providers: [], fetchedAt: Date.now() }
  const forceRefresh = options.forceRefresh === true
  const timeoutMs = options.timeoutMs ?? MODEL_INFO_TIMEOUT_MS
  const concurrency = options.concurrency ?? MODEL_INFO_CONCURRENCY
  let cache = catalogueCache.get(llm)
  if (cache === undefined) {
    cache = { providers: undefined, at: 0, promise: undefined }
    catalogueCache.set(llm, cache)
  }
  const fresh = cache.providers !== undefined && Date.now() - cache.at < MODEL_CATALOGUE_TTL_MS
  if (!forceRefresh && fresh) return { providers: cache.providers, fetchedAt: cache.at }
  if (cache.promise !== undefined) return cache.promise
  const promise = (async () => {
    const providers = []
    for (const provider of llm.listProviders() ?? []) {
      try {
        const models = await llm.listModels(provider.id)
        const enriched = await enrichModels(llm, provider.id, models ?? [], timeoutMs, concurrency)
        providers.push({ provider: provider.id, name: provider.name ?? provider.id, models: enriched })
      } catch (error) {
        providers.push({
          provider: provider.id,
          name: provider.name ?? provider.id,
          models: [],
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
    cache.providers = providers
    cache.at = Date.now()
    return { providers, fetchedAt: cache.at }
  })().finally(() => {
    cache.promise = undefined
  })
  cache.promise = promise
  return promise
}

/** The process-wide (per llm instance) catalogue cache. */
const catalogueCache = new WeakMap()

/** Resolve model metadata under a hard timeout, reusing the shared helper. */
async function resolveModelInfoWithin(llm, providerId, modelId, timeoutMs) {
  if (typeof llm.resolveModelInfo !== 'function') return undefined
  const controller = new AbortController()
  try {
    return await withTimeout(
      Promise.resolve().then(() => llm.resolveModelInfo(providerId, modelId, controller.signal)),
      timeoutMs,
      controller,
    )
  } catch {
    return undefined
  }
}

/** Resolve model metadata with bounded concurrency and timeout so large providers stay fast. */
function enrichModels(llm, providerId, models, timeoutMs, concurrency) {
  return mapLimit(models, concurrency, async (model) => {
    const info = await resolveModelInfoWithin(llm, providerId, model.id, timeoutMs)
    const efforts = (info?.reasoning?.efforts ?? []).map(effort => effort.id)
    const defaultEffort = info?.reasoning?.defaultEffort
    const contextWindow = info?.context?.contextWindow
    const modalities = info?.inputModalities ?? model.inputModalities
    const supportsImages = Array.isArray(modalities) && modalities.includes('image')
    return {
      model: model.id,
      name: model.name ?? model.id,
      ...(model.description === undefined ? {} : { description: model.description }),
      ...(efforts.length === 0 ? {} : { efforts }),
      ...(defaultEffort === undefined ? {} : { defaultEffort }),
      ...(contextWindow === undefined ? {} : { contextWindow }),
      ...(supportsImages ? { supportsImages: true } : {}),
    }
  })
}

/** Review kinds that may carry their own reasoning-effort override. */
export const REVIEW_KINDS = ['consult', 'periodic', 'stuck', 'final', 'plan', 'risk', 'manual', 'compaction']

/**
 * Normalize the per-phase effort map (`reasoningEffortByKind`).
 *
 * Unknown kinds are dropped; `null` or `'default'` means "no explicit effort"
 * for that phase; any other non-empty string is kept and validated lazily
 * against the route's own effort list at call time.
 * @param raw - the preset config value.
 * @returns a normalized map, or undefined when nothing usable was given.
 */
export function normalizeReasoningEffortByKind(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out = {}
  for (const [kind, value] of Object.entries(raw)) {
    if (!REVIEW_KINDS.includes(kind)) continue
    if (value === null || value === 'default') {
      out[kind] = null
      continue
    }
    if (typeof value === 'string' && value.trim().length > 0) out[kind] = value.trim()
  }
  return Object.keys(out).length === 0 ? undefined : out
}

/**
 * The selection to call for one review kind: the base route, with the phase's
 * configured reasoning effort applied when the route actually accepts it.
 * An unknown/unsupported effort falls back to the base selection instead of
 * failing the call.
 */
export function selectionForKind(selection, kind, effortByKind, info) {
  const override = effortByKind?.[kind]
  if (override === undefined) return selection
  if (override === null) {
    return { provider: selection.provider, model: selection.model }
  }
  const allowed = effortIds(info)
  if (allowed.length > 0 && !allowed.includes(override)) return selection
  return { provider: selection.provider, model: selection.model, reasoningEffort: override }
}
