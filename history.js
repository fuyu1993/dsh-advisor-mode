/*
 * Advisor mode — lightweight durable review history (FEAT-7).
 *
 * The in-memory registries in state.js lose a task's usage ledger, review
 * statistics and anchored requirements when the Host restarts. This module
 * persists only the small, privacy-safe summary of each task to
 * `$DSH_HOME/advisor-history.json`:
 *
 *   - usage numbers (calls / tokens / duration / unavailable / truncated),
 *   - review counts and adoption totals,
 *   - metadata-only history entries (trigger, severity, summary, tokens,
 *     duration — never the full reply body, never a diff or transcript),
 *   - the anchored requirements list.
 *
 * Writes are atomic (temp file + rename), the document is bounded to
 * MAX_SESSIONS tasks and MAX_PERSISTED_RECENT entries per task, and every
 * free-text field is redacted before it reaches the disk. Reads use a
 * stamp-validated cache so the UI polling the state route does not re-read the
 * file on every tick. A missing or corrupt document degrades to "no history".
 *
 * @module dsh-advisor-mode/history
 */

import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { dshHome } from './state.js'
import { redactSecrets } from './prompts.js'

/** File schema version. */
export const HISTORY_VERSION = 1
/** At most this many tasks are persisted (newest first). */
export const MAX_SESSIONS = 100
/** At most this many history entries are persisted per task. */
export const MAX_PERSISTED_RECENT = 10
const MAX_PERSISTED_REQUIREMENTS = 25

export function historyFilePath() {
  return join(dshHome(), 'advisor-history.json')
}

export function historyStamp() {
  try {
    const stat = statSync(historyFilePath())
    return `${dshHome()}\u0000${stat.mtimeMs}:${stat.size}`
  } catch {
    return ''
  }
}

/** An empty history document. */
function emptyDocument() {
  return { version: HISTORY_VERSION, sessions: {} }
}

/** Read and normalize the document from disk; anything unusable becomes empty. */
export function loadHistoryDocument() {
  try {
    const parsed = JSON.parse(readFileSync(historyFilePath(), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyDocument()
    const sessions = {}
    if (parsed.sessions !== null && typeof parsed.sessions === 'object' && !Array.isArray(parsed.sessions)) {
      for (const [id, raw] of Object.entries(parsed.sessions)) {
        if (typeof id !== 'string' || id.length === 0 || raw === null || typeof raw !== 'object') continue
        sessions[id] = normalizeSessionRecord(raw)
      }
    }
    return { version: HISTORY_VERSION, sessions }
  } catch {
    return emptyDocument()
  }
}

/** Normalize one persisted task record (defensive against hand-edited files). */
function normalizeSessionRecord(raw) {
  const record = {
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
    ...(raw.usage !== null && typeof raw.usage === 'object' ? { usage: { ...raw.usage } } : {}),
    ...(raw.reviewStats !== null && typeof raw.reviewStats === 'object' ? { reviewStats: { ...raw.reviewStats } } : {}),
    ...(raw.adoption !== null && typeof raw.adoption === 'object' ? { adoption: { ...raw.adoption } } : {}),
    ...(Array.isArray(raw.recent) ? { recent: raw.recent.filter(item => item !== null && typeof item === 'object').slice(-MAX_PERSISTED_RECENT) } : {}),
    ...(raw.requirements !== null && typeof raw.requirements === 'object' && Array.isArray(raw.requirements.items)
      ? {
          requirements: {
            items: raw.requirements.items.filter(item => item !== null && typeof item === 'object' && typeof item.text === 'string').slice(0, MAX_PERSISTED_REQUIREMENTS),
            stale: raw.requirements.stale === true,
            version: typeof raw.requirements.version === 'number' ? raw.requirements.version : 0,
            updatedAt: typeof raw.requirements.updatedAt === 'number' ? raw.requirements.updatedAt : 0,
          },
        }
      : {}),
  }
  return record
}

let cachedDocument
let cachedStamp

/** The document, re-read only when the file on disk changed. */
export function loadHistoryCached() {
  const stamp = historyStamp()
  if (cachedDocument === undefined || cachedStamp !== stamp) {
    cachedDocument = loadHistoryDocument()
    cachedStamp = stamp
  }
  return cachedDocument
}

/** Invalidate the in-memory read cache (used after a write or in tests). */
export function clearHistoryCache() {
  cachedDocument = undefined
  cachedStamp = undefined
}

/**
 * Persisted view of one history entry: metadata and a redacted summary only.
 * The full reply `body` deliberately never reaches the disk.
 */
export function persistedEntry(entry) {
  if (entry === null || typeof entry !== 'object') return undefined
  const out = {
    round: typeof entry.round === 'number' ? entry.round : 0,
    kind: typeof entry.kind === 'string' ? entry.kind : 'consult',
    summary: redactSecrets(typeof entry.summary === 'string' ? entry.summary.slice(0, 160) : ''),
    durationMs: typeof entry.durationMs === 'number' ? entry.durationMs : 0,
    at: typeof entry.at === 'number' ? entry.at : 0,
  }
  for (const key of ['trigger', 'severity', 'provider', 'model']) {
    if (typeof entry[key] === 'string' && entry[key].length > 0) out[key] = redactSecrets(entry[key].slice(0, 160))
  }
  for (const key of ['inputTokens', 'outputTokens']) {
    if (typeof entry[key] === 'number' && Number.isFinite(entry[key])) out[key] = entry[key]
  }
  if (entry.usedFallback === true) out.usedFallback = true
  if (entry.truncated === true) out.truncated = true
  if (entry.noConcerns === true) out.noConcerns = true
  // NEXT-15: the user's explicit stance (enum only, no free text).
  if (entry.userAction === 'adopted' || entry.userAction === 'dismissed') out.userAction = entry.userAction
  if (typeof entry.userActionAt === 'number' && Number.isFinite(entry.userActionAt)) out.userActionAt = entry.userActionAt
  return out
}

/**
 * Persist one task's lightweight history.
 *
 * @param rootId - the task's root session id.
 * @param snapshot - `{ usage, reviewStats, adoption, recent, requirements }`.
 */
export function saveSessionHistory(rootId, snapshot) {
  if (typeof rootId !== 'string' || rootId.length === 0 || snapshot === undefined) return
  const document = loadHistoryDocument()
  const record = { updatedAt: Date.now() }
  if (snapshot.usage !== undefined) record.usage = { ...snapshot.usage }
  if (snapshot.reviewStats !== undefined) record.reviewStats = { ...snapshot.reviewStats }
  if (snapshot.adoption !== undefined) record.adoption = { ...snapshot.adoption }
  if (Array.isArray(snapshot.recent)) {
    record.recent = snapshot.recent.slice(-MAX_PERSISTED_RECENT).map(persistedEntry).filter(Boolean)
  }
  if (snapshot.requirements !== undefined) {
    record.requirements = {
      items: (snapshot.requirements.items ?? []).slice(0, MAX_PERSISTED_REQUIREMENTS).map(item => ({
        ...item,
        text: redactSecrets(String(item.text ?? '').slice(0, 240)),
        ...(typeof item.quote === 'string' ? { quote: redactSecrets(item.quote.slice(0, 160)) } : {}),
      })),
      stale: snapshot.requirements.stale === true,
      version: skipVersion(snapshot.requirements),
      updatedAt: snapshot.requirements.updatedAt ?? Date.now(),
    }
  }
  document.sessions[rootId] = record

  // Bounded: the newest MAX_SESSIONS tasks survive.
  const ordered = Object.entries(document.sessions).sort(([, a], [, b]) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const kept = ordered.slice(0, MAX_SESSIONS)
  const dir = dshHome()
  mkdirSync(dir, { recursive: true })
  const target = historyFilePath()
  const temporary = `${target}.${randomUUID()}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ version: HISTORY_VERSION, sessions: Object.fromEntries(kept) }, null, 2)}\n`, 'utf8')
  renameSync(temporary, target)
  clearHistoryCache()
}

function skipVersion(requirements) {
  return typeof requirements.version === 'number' ? requirements.version : 0
}

/** One task's persisted history, or undefined when nothing was saved. */
export function loadSessionHistory(rootId) {
  if (typeof rootId !== 'string' || rootId.length === 0) return undefined
  return loadHistoryCached().sessions[rootId]
}

/**
 * Update only the persisted anchored requirements (used by the Host UI route
 * when the preset runtime is not loaded in this process).
 */
export function savePersistedRequirements(rootId, requirements) {
  if (typeof rootId !== 'string' || rootId.length === 0 || requirements === undefined) return
  const document = loadHistoryDocument()
  const existing = document.sessions[rootId] ?? { updatedAt: 0 }
  existing.requirements = {
    items: (requirements.items ?? []).map(item => ({
      ...item,
      text: redactSecrets(String(item.text ?? '').slice(0, 240)),
      ...(typeof item.quote === 'string' ? { quote: redactSecrets(item.quote.slice(0, 160)) } : {}),
    })),
    stale: requirements.stale === true,
    version: typeof requirements.version === 'number' ? requirements.version : 0,
    updatedAt: requirements.updatedAt ?? Date.now(),
  }
  existing.updatedAt = Date.now()
  document.sessions[rootId] = existing
  const ordered = Object.entries(document.sessions).sort(([, a], [, b]) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, MAX_SESSIONS)
  const dir = dshHome()
  mkdirSync(dir, { recursive: true })
  const target = historyFilePath()
  const temporary = `${target}.${randomUUID()}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ version: HISTORY_VERSION, sessions: Object.fromEntries(ordered) }, null, 2)}\n`, 'utf8')
  renameSync(temporary, target)
  clearHistoryCache()
}
