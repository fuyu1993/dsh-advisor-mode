/*
 * Advisor mode — shared durable preferences and live consultation status.
 *
 * Both the Host UI routes (`ui.js`) and the preset-scoped runtime (`index.js`)
 * read and write the exact same preference file (`$DSH_HOME/advisor-mode.json`)
 * and share an in-memory live-status registry via `Symbol.for`.
 *
 * Scope semantics (matching MiniMax Code Advisor Mode):
 *   - Home / blank session (before conversation): edits write the global default.
 *   - Active conversation: edits default to that session (`sessions[sessionId]`),
 *     with an option to also promote the choice to the global default.
 *   - `selection: null` explicitly means "None / disabled", whereas `undefined`
 *     means "not chosen yet".
 *
 * @module dsh-advisor-mode/state
 */

import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { formatCostUsd, hasCost, roundMicro } from './pricing.js'

export const VALID_INTERVENTIONS = new Set(['on_demand', 'proactive', 'hybrid'])
export const DEFAULT_INTERVENTION = 'on_demand'
export const DEFAULT_REVIEW_EVERY_STEPS = 10
const MAX_PERSISTED_SESSIONS = 200

/** Presets where advisor mode stays off even when the Host mounts the core (v1.1.0). */
export const DEFAULT_EXCLUDED_PRESETS = ['chat']
const MAX_EXCLUDED_PRESETS = 64
const MAX_PRESET_ID_CHARS = 100

/** Normalize one explicit enable switch. Only a real boolean counts. */
export function normalizeEnabled(value) {
  return typeof value === 'boolean' ? value : undefined
}

/**
 * Normalize `excludedPresets` from runtime config.
 * Absent config keeps the safe default (`['chat']`); an explicit empty array is
 * preserved so a user can opt pure-chat presets in.
 */
export function normalizeExcludedPresets(raw) {
  if (raw === undefined) return [...DEFAULT_EXCLUDED_PRESETS]
  if (!Array.isArray(raw)) return [...DEFAULT_EXCLUDED_PRESETS]
  const out = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const value = item.trim().toLowerCase()
    if (value.length === 0 || value.length > MAX_PRESET_ID_CHARS || out.includes(value)) continue
    out.push(value)
    if (out.length >= MAX_EXCLUDED_PRESETS) break
  }
  return out
}

/** Whether a preset id is excluded from advisor mode (case-insensitive). */
export function isPresetExcluded(presetId, excludedPresets) {
  if (typeof presetId !== 'string' || presetId.length === 0) return false
  const list = Array.isArray(excludedPresets) ? excludedPresets : DEFAULT_EXCLUDED_PRESETS
  const wanted = presetId.trim().toLowerCase()
  return list.some(item => typeof item === 'string' && item.trim().toLowerCase() === wanted)
}

/**
 * Resolve whether advisor mode is enabled for one session/Agent (DECOUPLE-1).
 *
 * Precedence:
 *   1. a subagent never enables its own advisor (FIX-4);
 *   2. an excluded preset (`excludedPresets`, default `['chat']`) stays off;
 *   3. an explicit per-session `enabled` boolean;
 *   4. legacy sessions recorded with `agentPreset: 'advisor'` default on;
 *   5. an explicit global `enabled` boolean;
 *   6. the Host/preset config `defaultEnabled`.
 *
 * @param store - durable preference document.
 * @param options - `{ sessionId, presetId, isSubagent, defaults }`.
 * @returns `{ enabled, enabledScope, excluded, excludedPresets, defaultEnabled }`.
 */
export function resolveAdvisorEnabled(store, options = {}) {
  const doc = store ?? {}
  const defaults = options.defaults ?? {}
  const excludedPresets = normalizeExcludedPresets(defaults.excludedPresets)
  const defaultEnabled = typeof defaults.defaultEnabled === 'boolean' ? defaults.defaultEnabled : true
  const base = { excludedPresets, defaultEnabled, excluded: false }
  if (options.isSubagent === true) return { ...base, enabled: false, enabledScope: 'subagent' }
  if (isPresetExcluded(options.presetId, excludedPresets)) {
    return { ...base, enabled: false, enabledScope: 'excluded', excluded: true }
  }
  const sessionId = options.sessionId
  const sessionEntry = typeof sessionId === 'string' && sessionId.length > 0 ? doc.sessions?.[sessionId] : undefined
  if (sessionEntry !== undefined && typeof sessionEntry.enabled === 'boolean') {
    return { ...base, enabled: sessionEntry.enabled, enabledScope: 'session' }
  }
  if (options.presetId === 'advisor') return { ...base, enabled: true, enabledScope: 'preset' }
  if (typeof doc.enabled === 'boolean') return { ...base, enabled: doc.enabled, enabledScope: 'global' }
  return { ...base, enabled: defaultEnabled, enabledScope: 'config' }
}

export function dshHome() {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

export function preferenceFilePath() {
  return join(dshHome(), 'advisor-mode.json')
}

export function preferenceStamp() {
  try {
    const stat = statSync(preferenceFilePath())
    // Size participates: two writes inside one millisecond are possible on a
    // coarse clock, and a changed document almost always changes the size.
    return `${stat.mtimeMs}:${stat.size}`
  } catch {
    return ''
  }
}

export function normalizeSelection(raw) {
  if (raw === null) return null
  if (typeof raw !== 'object' || raw === undefined) return undefined
  if (typeof raw.provider !== 'string' || raw.provider.length === 0) return undefined
  if (typeof raw.model !== 'string' || raw.model.length === 0) return undefined
  return {
    provider: raw.provider,
    model: raw.model,
    ...(typeof raw.reasoningEffort === 'string' && raw.reasoningEffort.length > 0
      ? { reasoningEffort: raw.reasoningEffort }
      : {}),
  }
}

export function normalizeIntervention(value) {
  return VALID_INTERVENTIONS.has(value) ? value : undefined
}

export function normalizeReviewEverySteps(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const rounded = Math.round(value)
  if (rounded < 1) return 1
  if (rounded > 100) return 100
  return rounded
}

const MAX_REVIEW_GUIDELINES_CHARS = 2000

/** Normalize user-authored review guidelines (string or list of lines). */
export function normalizeReviewGuidelines(value) {
  if (Array.isArray(value)) {
    const joined = value
      .filter(item => typeof item === 'string' && item.trim().length > 0)
      .map(item => item.trim())
      .join('\n')
    return joined.slice(0, MAX_REVIEW_GUIDELINES_CHARS)
  }
  if (typeof value !== 'string') return undefined
  return value.trim().slice(0, MAX_REVIEW_GUIDELINES_CHARS)
}

function normalizeScopeEntry(raw) {
  if (typeof raw !== 'object' || raw === null) return undefined
  const selection = raw.selection === null ? null : normalizeSelection(raw.selection)
  const intervention = normalizeIntervention(raw.intervention)
  const reviewEverySteps = normalizeReviewEverySteps(raw.reviewEverySteps)
  // An empty string is meaningful for a session scope: it says "the user turned
  // the review rules off for THIS conversation" and must survive a reload, as
  // opposed to `undefined`, which inherits the global/preset rules.
  const reviewGuidelines = Object.prototype.hasOwnProperty.call(raw, 'reviewGuidelines')
    ? normalizeReviewGuidelines(raw.reviewGuidelines)
    : undefined
  const enabled = normalizeEnabled(raw.enabled)
  if (selection === undefined && intervention === undefined && reviewEverySteps === undefined
    && reviewGuidelines === undefined && enabled === undefined) {
    return undefined
  }
  return {
    ...(selection === undefined ? {} : { selection }),
    ...(intervention === undefined ? {} : { intervention }),
    ...(reviewEverySteps === undefined ? {} : { reviewEverySteps }),
    ...(reviewGuidelines === undefined ? {} : { reviewGuidelines }),
    ...(enabled === undefined ? {} : { enabled }),
    ...(typeof raw.updatedAt === 'number' ? { updatedAt: raw.updatedAt } : {}),
  }
}

/**
 * Load the durable advisor configuration document.
 * Always returns `{ selection, intervention, reviewEverySteps, reviewGuidelines, sessions }`.
 */
export function loadStore() {
  const empty = {
    enabled: undefined,
    selection: undefined,
    intervention: undefined,
    reviewEverySteps: undefined,
    reviewGuidelines: undefined,
    sessions: {},
  }
  try {
    const parsed = JSON.parse(readFileSync(preferenceFilePath(), 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return empty
    const enabled = normalizeEnabled(parsed.enabled)
    const selection = parsed.selection === null ? null : normalizeSelection(parsed.selection)
    const intervention = normalizeIntervention(parsed.intervention)
    const reviewEverySteps = normalizeReviewEverySteps(parsed.reviewEverySteps)
    const rawGuidelines = normalizeReviewGuidelines(parsed.reviewGuidelines)
    const reviewGuidelines = rawGuidelines !== undefined && rawGuidelines.length > 0 ? rawGuidelines : undefined
    const sessions = {}
    if (typeof parsed.sessions === 'object' && parsed.sessions !== null && !Array.isArray(parsed.sessions)) {
      for (const [id, entry] of Object.entries(parsed.sessions)) {
        if (typeof id !== 'string' || id.length === 0) continue
        const normalized = normalizeScopeEntry(entry)
        if (normalized !== undefined) sessions[id] = normalized
      }
    }
    return { enabled, selection, intervention, reviewEverySteps, reviewGuidelines, sessions }
  } catch {
    return empty
  }
}

let storeCache
let storeCacheStamp

/**
 * Load the preference document, reusing the previous read while the file on
 * disk is unchanged. Long sessions poll the state route continuously, and each
 * poll used to re-read and re-parse the same JSON.
 */
export function loadStoreCached() {
  const stamp = preferenceStamp()
  if (storeCache === undefined || storeCacheStamp !== stamp) {
    storeCache = loadStore()
    storeCacheStamp = stamp
  }
  return storeCache
}

/** Atomically persist the configuration document, pruning old session entries. */
export function saveStore(doc) {
  const dir = dshHome()
  mkdirSync(dir, { recursive: true })
  const entries = Object.entries(doc.sessions ?? {})
    .sort(([, a], [, b]) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .slice(0, MAX_PERSISTED_SESSIONS)
  const payload = {
    ...(typeof doc.enabled === 'boolean' ? { enabled: doc.enabled } : {}),
    ...(doc.selection === undefined ? {} : { selection: doc.selection }),
    ...(doc.intervention === undefined ? {} : { intervention: doc.intervention }),
    ...(doc.reviewEverySteps === undefined ? {} : { reviewEverySteps: doc.reviewEverySteps }),
    ...(typeof doc.reviewGuidelines === 'string' && doc.reviewGuidelines.length > 0
      ? { reviewGuidelines: doc.reviewGuidelines }
      : {}),
    ...(entries.length === 0 ? {} : { sessions: Object.fromEntries(entries) }),
    updatedAt: Date.now(),
  }
  const target = preferenceFilePath()
  const temporary = `${target}.${randomUUID()}.tmp`
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  renameSync(temporary, target)
  // The file changed under the cache: the next reader must observe it.
  storeCache = undefined
  storeCacheStamp = undefined
}

/**
 * Resolve the effective advisor settings for a given root session id.
 * Precedence: session override > global saved preference > preset config defaults.
 */
export function resolveEffectiveConfig(store, sessionId, defaults = {}, context = {}) {
  const sessionEntry = sessionId !== undefined ? store.sessions?.[sessionId] : undefined

  let selection
  let selectionScope = 'unset'
  if (sessionEntry !== undefined && 'selection' in sessionEntry) {
    selection = sessionEntry.selection
    selectionScope = 'session'
  } else if ('selection' in store && store.selection !== undefined) {
    selection = store.selection
    selectionScope = 'global'
  } else if (defaults.selection !== undefined) {
    selection = defaults.selection
    selectionScope = 'config'
  }

  const intervention = sessionEntry?.intervention
    ?? store.intervention
    ?? normalizeIntervention(defaults.intervention)
    ?? DEFAULT_INTERVENTION

  const reviewEverySteps = sessionEntry?.reviewEverySteps
    ?? store.reviewEverySteps
    ?? normalizeReviewEverySteps(defaults.reviewEverySteps)
    ?? DEFAULT_REVIEW_EVERY_STEPS

  const defaultGuidelines = normalizeReviewGuidelines(defaults.reviewGuidelines)
  // Three states, mirroring `selection: null`: absent inherits, a non-empty
  // string overrides, and an empty string means "disabled in this session".
  const sessionHasGuidelines = sessionEntry !== undefined
    && Object.prototype.hasOwnProperty.call(sessionEntry, 'reviewGuidelines')
  const sessionGuidelines = sessionHasGuidelines ? sessionEntry.reviewGuidelines : undefined
  let reviewGuidelines
  let reviewGuidelinesDisabled = false
  let reviewGuidelinesScope = 'none'
  if (sessionHasGuidelines) {
    reviewGuidelinesScope = 'session'
    if (typeof sessionGuidelines === 'string' && sessionGuidelines.length === 0) {
      reviewGuidelinesDisabled = true
    } else {
      reviewGuidelines = sessionGuidelines
    }
  } else if (store.reviewGuidelines !== undefined) {
    reviewGuidelinesScope = 'global'
    reviewGuidelines = store.reviewGuidelines
  } else if (defaultGuidelines !== undefined && defaultGuidelines.length > 0) {
    reviewGuidelinesScope = 'config'
    reviewGuidelines = defaultGuidelines
  }

  // v1.1.0 / DECOUPLE-1: the independent enable switch. Callers that only have
  // a session id (legacy tests, Host UI without a preset) still resolve from
  // the defaults + preferences; core.js and ui.js pass `{ presetId, isSubagent }`.
  const enabledInfo = resolveAdvisorEnabled(store, {
    sessionId,
    presetId: context.presetId,
    isSubagent: context.isSubagent === true,
    defaults,
  })

  return {
    selection,
    selectionScope,
    hasSessionOverride: sessionEntry !== undefined,
    globalSelection: store.selection,
    intervention,
    reviewEverySteps,
    ...(reviewGuidelines === undefined ? {} : { reviewGuidelines }),
    ...(reviewGuidelinesDisabled ? { reviewGuidelinesDisabled: true } : {}),
    reviewGuidelinesScope,
    enabled: enabledInfo.enabled,
    enabledScope: enabledInfo.enabledScope,
    excluded: enabledInfo.excluded,
    excludedPresets: enabledInfo.excludedPresets,
    defaultEnabled: enabledInfo.defaultEnabled,
    ...(typeof store.enabled === 'boolean' ? { globalEnabled: store.enabled } : {}),
  }
}

/**
 * Update global and/or session advisor settings and persist atomically.
 * @param {any} input
 */
export function writeAdvisorPreference({
  scope = 'global',
  sessionId,
  alsoSetDefault = false,
  selection,
  hasSelection = false,
  intervention,
  reviewEverySteps,
  reviewGuidelines,
  enabled,
  hasEnabled = false,
}) {
  const store = loadStore()
  const applyGuidelines = (target, value, sessionTarget = false) => {
    if (value === undefined) return
    // `null` explicitly restores inheritance (drops the saved value); an empty
    // string only means "off" where an inheritance fallback exists, i.e. a
    // session entry. On the global document an empty value simply clears it.
    if (value === null) {
      delete target.reviewGuidelines
      return
    }
    if (value.length === 0) {
      if (sessionTarget) target.reviewGuidelines = ''
      else delete target.reviewGuidelines
      return
    }
    target.reviewGuidelines = value
  }
  const applyPatch = (target) => {
    const next = { ...(target ?? {}) }
    if (hasSelection) next.selection = selection
    if (hasEnabled) next.enabled = enabled === true
    if (intervention !== undefined) next.intervention = intervention
    if (reviewEverySteps !== undefined) next.reviewEverySteps = reviewEverySteps
    applyGuidelines(next, reviewGuidelines, true)
    next.updatedAt = Date.now()
    return next
  }

  if (scope === 'session' && typeof sessionId === 'string' && sessionId.length > 0) {
    const nextEntry = applyPatch(store.sessions[sessionId])
    if (alsoSetDefault) {
      if (hasSelection) store.selection = selection
      if (hasEnabled) store.enabled = enabled === true
      if (intervention !== undefined) store.intervention = intervention
      if (reviewEverySteps !== undefined) store.reviewEverySteps = reviewEverySteps
      // Promoting a session setting must not fight the value being promoted:
      // `null` means "inherit", so the global rules must survive; `''` clears
      // the global fallback and the session marker together, otherwise the
      // session would stay disabled even after global rules are added later.
      if (reviewGuidelines === '') {
        applyGuidelines(store, '')
        delete nextEntry.reviewGuidelines
      } else if (reviewGuidelines !== null) {
        applyGuidelines(store, reviewGuidelines)
      }
    }
    if (normalizeScopeEntry(nextEntry) === undefined) delete store.sessions[sessionId]
    else store.sessions[sessionId] = nextEntry
  } else {
    if (hasSelection) store.selection = selection
    if (hasEnabled) store.enabled = enabled === true
    if (intervention !== undefined) store.intervention = intervention
    if (reviewEverySteps !== undefined) store.reviewEverySteps = reviewEverySteps
    applyGuidelines(store, reviewGuidelines)
    // When changing a global default on a blank session, clear the overlapping
    // per-session override for it so the global choice takes immediate effect
    // there too (v1.1.0: only the fields actually written; an `enabled` toggle
    // for one blank session survives a later global model change).
    if (typeof sessionId === 'string' && sessionId.length > 0 && store.sessions[sessionId] !== undefined) {
      const entry = { ...store.sessions[sessionId] }
      if (hasSelection) delete entry.selection
      if (hasEnabled) delete entry.enabled
      if (intervention !== undefined) delete entry.intervention
      if (reviewEverySteps !== undefined) delete entry.reviewEverySteps
      if (reviewGuidelines !== undefined) delete entry.reviewGuidelines
      if (normalizeScopeEntry(entry) === undefined) delete store.sessions[sessionId]
      else store.sessions[sessionId] = entry
    }
  }

  saveStore(store)
  // Both the Host UI and the preset runtime may hold this document; tell the
  // open streams to refresh instead of waiting for their next poll.
  publishSessionEvent({
    ...(scope === 'session' && typeof sessionId === 'string' && sessionId.length > 0 ? { sessionId } : {}),
    config: true,
  })
  return store
}

// ---------------------------------------------------------------------------
// Shared in-memory live consultation / periodic-review status registry
// ---------------------------------------------------------------------------

const LIVE_KEY = Symbol.for('dsh-advisor-mode.live-status')
const LIVE_LISTENERS_KEY = Symbol.for('dsh-advisor-mode.live-listeners')
if (globalThis[LIVE_KEY] === undefined) {
  globalThis[LIVE_KEY] = new Map()
}
if (globalThis[LIVE_LISTENERS_KEY] === undefined) {
  globalThis[LIVE_LISTENERS_KEY] = new Map()
}

// The usage ledger and the resolved preset defaults are produced by the preset
// half (`index.js`) but read by the Host UI half (`ui.js`). They meet only
// through this process-wide registry, never through the preference file.
const USAGE_KEY = Symbol.for('dsh-advisor-mode.task-usage')
const DEFAULTS_KEY = Symbol.for('dsh-advisor-mode.runtime-defaults')
const REVIEWS_KEY = Symbol.for('dsh-advisor-mode.task-reviews')
const BUDGET_KEY = Symbol.for('dsh-advisor-mode.task-budget')
// A process-wide bus for the facts the SSE stream carries: usage updates and
// preference changes. Live review status keeps its own keyed registry below.
const EVENTS_KEY = Symbol.for('dsh-advisor-mode.session-events')
if (globalThis[EVENTS_KEY] === undefined) {
  globalThis[EVENTS_KEY] = new Set()
}

/** Broadcast one session event to every open stream listener. */
export function publishSessionEvent(event) {
  if (event === undefined) return
  for (const listener of globalThis[EVENTS_KEY]) {
    try {
      listener(event)
    } catch {
      // A broken stream must not break the runtime that published the event.
    }
  }
}

export function subscribeSessionEvents(listener) {
  if (typeof listener !== 'function') return () => {}
  const listeners = globalThis[EVENTS_KEY]
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Per-task advisor spend, shared with the Host UI. Numbers only. */
export function setTaskUsage(sessionId, usage) {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || usage === undefined) return
  if (globalThis[USAGE_KEY] === undefined) globalThis[USAGE_KEY] = new Map()
  const map = globalThis[USAGE_KEY]
  const snapshot = { ...usage }
  map.set(sessionId, snapshot)
  if (map.size > 200) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  publishSessionEvent({ sessionId, usage: { ...snapshot } })
}

export function getTaskUsage(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined
  return globalThis[USAGE_KEY]?.get(sessionId)
}

/** Review history for the selector: counts plus a few one-line summaries. */
export function setTaskReviews(sessionId, summary) {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || summary === undefined) return
  if (globalThis[REVIEWS_KEY] === undefined) globalThis[REVIEWS_KEY] = new Map()
  const map = globalThis[REVIEWS_KEY]
  const snapshot = { ...summary, recent: [...(summary.recent ?? [])] }
  map.set(sessionId, snapshot)
  if (map.size > 200) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  publishSessionEvent({ sessionId, reviews: snapshot })
}

// ---------------------------------------------------------------------------
// Runtime controls: the Host UI half asks the preset half to do something
// ---------------------------------------------------------------------------
//
// The two halves are separate plugin rows and share nothing but this process.
// A Dock button therefore publishes an intent here and the preset runtime,
// which owns the in-flight calls, executes it.

const CONTROLS_KEY = Symbol.for('dsh-advisor-mode.runtime-controls')

/**
 * Publish the runtime's control surface.
 *
 * @param controls - `{ cancelReview(rootId), triggerManualReview(rootId, options) }`.
 * @returns a disposer that clears the slot only while it still holds `controls`.
 */
export function setRuntimeControls(controls) {
  globalThis[CONTROLS_KEY] = controls
  return () => {
    if (globalThis[CONTROLS_KEY] === controls) globalThis[CONTROLS_KEY] = undefined
  }
}

// NEXT-21: several presets may mount the advisor core in one Host (the built-in
// `advisor` preset plus, say, PTC with a core row). Each mounted core registers
// itself here with a `hasSession(rootId)` probe, so the Host UI routes ask the
// instance that actually owns the session instead of whichever loaded last.
const INSTANCES_KEY = Symbol.for('dsh-advisor-mode.runtime-instances')
if (globalThis[INSTANCES_KEY] === undefined) globalThis[INSTANCES_KEY] = new Set()

/**
 * Register one mounted advisor core instance.
 *
 * @param instance - `{ controls, defaults, hasSession(rootId): boolean }`.
 * @returns a disposer removing exactly this registration.
 */
export function registerRuntimeInstance(instance) {
  if (instance === undefined || instance === null) return () => {}
  globalThis[INSTANCES_KEY].add(instance)
  return () => {
    globalThis[INSTANCES_KEY].delete(instance)
  }
}

/** Whether a Host-level (cross-preset) runtime instance is registered (DECOUPLE-4). */
export function hasHostRuntimeInstance() {
  for (const instance of runtimeInstances()) {
    if (instance?.hostMounted === true) return true
  }
  return false
}

/**
 * Ask every live runtime instance to re-sync its per-Agent tool sets after a
 * preference change (v1.1.0). `rootId` limits the sync when given.
 * @returns true when at least one instance accepted the request.
 */
export function syncRuntimeInstances(rootId) {
  let synced = false
  for (const instance of runtimeInstances()) {
    try {
      if (typeof instance.controls?.syncAllAgents === 'function') {
        instance.controls.syncAllAgents(rootId)
        synced = true
      }
    } catch {}
  }
  return synced
}

function runtimeInstances() {
  return [...globalThis[INSTANCES_KEY]]
}

/**
 * Resolve the runtime controls for one task (or the legacy single slot).
 * Prefers the instance that owns `rootId`, then the legacy slot, then the most
 * recently registered instance.
 */
export function getRuntimeControls(rootId) {
  if (typeof rootId === 'string' && rootId.length > 0) {
    for (const instance of runtimeInstances()) {
      try {
        if (instance.hasSession?.(rootId) === true && instance.controls !== undefined) return instance.controls
      } catch {}
    }
  }
  // v1.1.0: a Host-level instance serves every preset and blank session, even
  // before it has observed that session's Agent.
  for (const instance of runtimeInstances()) {
    if (instance.hostMounted === true && instance.controls !== undefined) return instance.controls
  }
  // The legacy single slot wins over a generic instance when no rootId was
  // given (existing callers/tests expect setRuntimeControls/undefined), and is
  // the fallback for a task no mounted instance claims.
  if (globalThis[CONTROLS_KEY] !== undefined) return globalThis[CONTROLS_KEY]
  const instances = runtimeInstances()
  if (rootId !== undefined) {
    for (const instance of instances) {
      if (instance.controls !== undefined) return instance.controls
    }
  }
  return undefined
}

/** Whether any mounted advisor core owns state for this task. */
export function hasActiveRuntimeSession(rootId) {
  if (typeof rootId !== 'string' || rootId.length === 0) return false
  for (const instance of runtimeInstances()) {
    try {
      if (instance.hasSession?.(rootId) === true) return true
    } catch {}
  }
  return false
}

/**
 * Per-task anchored requirements, shared between the runtime (which derives
 * them from advisor replies) and the Host UI (which shows and edits them).
 * A registry rather than a plain event payload so a late-opening panel can
 * read the current list directly.
 */
const REQUIREMENTS_KEY = Symbol.for('dsh-advisor-mode.task-requirements')

export function setTaskRequirements(sessionId, requirements) {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || requirements === undefined) return
  if (globalThis[REQUIREMENTS_KEY] === undefined) globalThis[REQUIREMENTS_KEY] = new Map()
  const map = globalThis[REQUIREMENTS_KEY]
  const snapshot = {
    items: (requirements.items ?? []).map(item => ({ ...item })),
    stale: requirements.stale === true,
    version: requirements.version ?? 0,
    updatedAt: requirements.updatedAt ?? 0,
  }
  map.set(sessionId, snapshot)
  if (map.size > 200) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  publishSessionEvent({ sessionId, requirements: snapshot })
}

export function getTaskRequirements(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined
  return globalThis[REQUIREMENTS_KEY]?.get(sessionId)
}

/**
 * Session-level adaptive review interval state (NEXT-7), shared with the Host
 * UI so the panel can show the effective interval next to the base setting.
 */
const INTERVAL_KEY = Symbol.for('dsh-advisor-mode.task-interval')

export function setTaskInterval(sessionId, info) {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || info === undefined) return
  if (globalThis[INTERVAL_KEY] === undefined) globalThis[INTERVAL_KEY] = new Map()
  const map = globalThis[INTERVAL_KEY]
  const snapshot = { ...info }
  map.set(sessionId, snapshot)
  if (map.size > 200) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  publishSessionEvent({ sessionId, interval: snapshot })
}

export function getTaskInterval(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined
  return globalThis[INTERVAL_KEY]?.get(sessionId)
}

/** Task-level token budget state shared with the Host UI (numbers only). */
export function setTaskBudget(sessionId, budget) {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || budget === undefined) return
  if (globalThis[BUDGET_KEY] === undefined) globalThis[BUDGET_KEY] = new Map()
  const map = globalThis[BUDGET_KEY]
  const snapshot = { ...budget }
  map.set(sessionId, snapshot)
  if (map.size > 200) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  publishSessionEvent({ sessionId, budget: snapshot })
}

export function getTaskBudget(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined
  return globalThis[BUDGET_KEY]?.get(sessionId)
}

export function getTaskReviews(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined
  return globalThis[REVIEWS_KEY]?.get(sessionId)
}

/** Drop a session's saved override so it follows the global default again. */
export function clearAdvisorSessionOverride(sessionId) {
  const store = loadStore()
  if (typeof sessionId === 'string' && sessionId.length > 0 && store.sessions?.[sessionId] !== undefined) {
    delete store.sessions[sessionId]
  }
  saveStore(store)
  publishSessionEvent({ sessionId, config: true })
  return store
}

/**
 * Publish the preset's resolved defaults so the Host selector reports the same
 * intervention mode / step interval the runtime will actually use.
 */
export function setRuntimeDefaults(defaults) {
  globalThis[DEFAULTS_KEY] = defaults
  return () => {
    if (globalThis[DEFAULTS_KEY] === defaults) globalThis[DEFAULTS_KEY] = undefined
  }
}

export function getRuntimeDefaults(rootId) {
  if (typeof rootId === 'string' && rootId.length > 0) {
    for (const instance of runtimeInstances()) {
      try {
        if (instance.hasSession?.(rootId) === true && instance.defaults !== undefined) return instance.defaults
      } catch {}
    }
  }
  // v1.1.0: the Host-level runtime publishes defaults (defaultEnabled,
  // excludedPresets, timeout, ...) for every session/preset.
  for (const instance of runtimeInstances()) {
    if (instance.hostMounted === true && instance.defaults !== undefined) return instance.defaults
  }
  // The legacy slot can be stale once the instance that published it was
  // disposed (NEXT-21 review fix); without a live instance it is ignored when
  // a disposer left it in place.
  const legacy = globalThis[DEFAULTS_KEY]
  if (legacy !== undefined && legacy.disposed !== true) return legacy
  const instances = runtimeInstances()
  if (instances.length > 0) {
    for (let index = instances.length - 1; index >= 0; index -= 1) {
      if (instances[index].defaults !== undefined) return instances[index].defaults
    }
  }
  return undefined
}

function liveMap() {
  return globalThis[LIVE_KEY]
}

function liveListenersMap() {
  return globalThis[LIVE_LISTENERS_KEY]
}

export function getLiveStatus(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined
  return liveMap().get(sessionId)
}

export function setLiveStatus(sessionId, status) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return
  const next = status === undefined ? undefined : { ...status, updatedAt: Date.now() }
  if (next === undefined) {
    liveMap().delete(sessionId)
  } else {
    liveMap().set(sessionId, next)
    if (liveMap().size > 200) {
      const oldest = liveMap().keys().next().value
      if (oldest !== undefined) liveMap().delete(oldest)
    }
  }
  const subs = liveListenersMap().get(sessionId)
  if (subs !== undefined) {
    for (const listener of subs) {
      try {
        listener(next)
      } catch {
        // Ignore broken stream listeners.
      }
    }
  }
}

export function subscribeLiveStatus(sessionId, listener) {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || typeof listener !== 'function') {
    return () => {}
  }
  const map = liveListenersMap()
  let subs = map.get(sessionId)
  if (subs === undefined) {
    subs = new Set()
    map.set(sessionId, subs)
  }
  subs.add(listener)
  return () => {
    subs.delete(listener)
    if (subs.size === 0) map.delete(sessionId)
  }
}

export function routeLabel(provider, model) {
  return `${provider} / ${model}`
}

// ---------------------------------------------------------------------------
// Per-task advisor usage ledger (numbers only: no prompts, no diffs, no replies)
// ---------------------------------------------------------------------------

/** One human-friendly token count. */
function scaled(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '0'
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value))
}

/**
 * Accumulate one advisor call into a task usage record.
 *
 * Only accounting metadata is kept: a session never reports prompts, diffs or
 * model replies here, so an exported or displayed usage line cannot leak the
 * conversation it measured.
 *
 * @param usage - mutable per-task aggregate.
 * @param call - one finished call: `{ kind, usage, durationMs, truncated, unavailable }`.
 * @returns the same aggregate, for chaining.
 */
export function recordAdvisorUsage(usage, call) {
  if (usage === undefined || call === undefined) return usage
  const number = value => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0)
  const tokens = call.usage ?? {}
  // NEXT-11: a superseded background call is discarded from the task ledger
  // (it produced no verdict), so it neither counts as a call nor spends budget.
  if (call.discarded === true) return usage
  usage.calls = (usage.calls ?? 0) + 1
  usage.input += number(tokens.inputTokens)
  usage.output += number(tokens.outputTokens)
  usage.cached += number(tokens.cacheReadTokens)
  usage.thinking += number(tokens.reasoningTokens)
  usage.durationMs += number(call.durationMs)
  if (call.unavailable === true) usage.unavailable = (usage.unavailable ?? 0) + 1
  if (call.truncated === true) usage.truncated = (usage.truncated ?? 0) + 1
  // NEXT-14: accumulate the estimated dollar cost only for calls whose route
  // had a configured price. Calls with reported tokens but no price are counted
  // separately so the displayed total can be marked as partial.
  const reportedTokens = tokens.inputTokens !== undefined || tokens.outputTokens !== undefined
    || tokens.cacheReadTokens !== undefined || tokens.cacheWriteTokens !== undefined
  if (typeof call.costUsd === 'number' && Number.isFinite(call.costUsd) && call.costUsd >= 0) {
    usage.costUsd = roundMicro((usage.costUsd ?? 0) + call.costUsd)
    usage.pricedCalls = (usage.pricedCalls ?? 0) + 1
  } else if (reportedTokens) {
    usage.unpricedCalls = (usage.unpricedCalls ?? 0) + 1
  }
  usage.lastAt = Date.now()
  return usage
}

/** One compact line of task advisor spend, or undefined when nothing was spent. */
export function usageLine(usage) {
  if (usage === undefined || typeof usage.calls !== 'number' || usage.calls === 0) return undefined
  const cached = usage.input > 0 && typeof usage.cached === 'number' && usage.cached > 0
    ? ` (${Math.min(100, Math.round((usage.cached / usage.input) * 100))}% cached)`
    : ''
  const thinking = typeof usage.thinking === 'number' && usage.thinking > 0 ? `, ${scaled(usage.thinking)} thinking` : ''
  const elapsed = typeof usage.durationMs === 'number' && usage.durationMs > 0
    ? `, ${(usage.durationMs / 1000).toFixed(1)}s`
    : ''
  // NEXT-14: append the estimated cost only when at least one call was priced;
  // an asterisk warns that some calls had no configured price.
  const cost = hasCost(usage)
    ? `, ~${formatCostUsd(usage.costUsd)}${(usage.unpricedCalls ?? 0) > 0 ? '*' : ''}`
    : ''
  return `advisor so far: ${usage.calls} call(s), ${scaled(usage.input)} in${cached}, ${scaled(usage.output)} out${thinking}${elapsed}${cost}`
}

/** Empty per-task usage aggregate. */
export function emptyUsage() {
  return { calls: 0, input: 0, output: 0, cached: 0, thinking: 0, durationMs: 0, unavailable: 0, truncated: 0 }
}
