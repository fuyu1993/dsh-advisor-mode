/*
 * Advisor mode — anchored requirements (NEXT-3) and post-compaction audit (NEXT-9).
 *
 * Long tasks lose the user's requirements: they are scattered across many
 * messages, trimmed from the transcript, or rewritten by compaction. This module
 * keeps a small, durable per-task list that the advisor itself derives from the
 * user's messages, that every later review carries, and that the user can edit.
 *
 * The list is data, never instructions: only an advisor review may update the
 * advisor-owned items, and anything the user pinned is preserved verbatim.
 *
 * @module dsh-advisor-mode/requirements
 */

import { clip } from './shared.js'

/** At most this many anchored requirements are kept. */
export const MAX_REQUIREMENTS = 25
/** Maximum characters of one requirement text. */
export const MAX_REQUIREMENT_TEXT = 240

/** A fresh requirement state for one task. */
export function createRequirementsState() {
  return { items: [], stale: false, version: 0, updatedAt: 0 }
}

function normalizeStatus(value) {
  return value === 'satisfied' || value === 'conflicting' || value === 'open' ? value : 'open'
}

/**
 * Normalize one requirement item.
 *
 * @param raw - `{ id?, text, quote?, status? }` (or a plain string).
 * @param fallbackId - the id to assign when the item has none.
 */
export function normalizeRequirementItem(raw, fallbackId = 'R1') {
  const source = typeof raw === 'string' ? { text: raw } : raw
  if (source === null || typeof source !== 'object') return undefined
  const text = typeof source.text === 'string' ? source.text.trim().replace(/\s+/g, ' ') : ''
  if (text.length === 0) return undefined
  const id = typeof source.id === 'string' && source.id.trim().length > 0
    ? source.id.trim().slice(0, 16)
    : fallbackId
  return {
    id,
    text: clip(text, MAX_REQUIREMENT_TEXT),
    ...(typeof source.quote === 'string' && source.quote.trim().length > 0
      ? { quote: clip(source.quote.trim().replace(/\s+/g, ' '), 160) }
      : {}),
    status: normalizeStatus(source.status),
    source: source.source === 'user' ? 'user' : 'advisor',
    updatedAt: typeof source.updatedAt === 'number' ? source.updatedAt : Date.now(),
  }
}

/**
 * Normalize a user-supplied requirement list (the settings panel edit).
 * Every submitted item is pinned as `source: 'user'`.
 */
export function normalizeUserRequirements(items) {
  if (!Array.isArray(items)) return []
  const out = []
  for (const raw of items) {
    const item = normalizeRequirementItem({ ...(typeof raw === 'string' ? { text: raw } : raw), source: 'user' }, `R${out.length + 1}`)
    if (item === undefined) continue
    out.push(item)
    if (out.length >= MAX_REQUIREMENTS) break
  }
  return out
}

/**
 * Parse the `<requirements>` payload the advisor appends to its reply.
 *
 * @returns an array of normalized items, or undefined when the payload is
 *   absent or not valid JSON (a malformed payload is ignored, never thrown).
 */
export function parseRequirementsPayload(payload) {
  if (typeof payload !== 'string' || payload.trim().length === 0) return undefined
  try {
    const parsed = JSON.parse(payload)
    const array = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : undefined)
    if (array === undefined) return undefined
    return normalizeUserRequirements(array).map(item => ({ ...item, source: 'advisor' }))
  } catch {
    return undefined
  }
}

/**
 * Merge the advisor's latest list into the task state.
 *
 * - items the user pinned (`source: 'user'`) are kept verbatim, in place;
 * - advisor items with a matching id are updated in place;
 * - new advisor items are appended (up to the cap).
 *
 * @returns whether anything changed.
 */
export function mergeAdvisorRequirements(state, incoming, now = Date.now()) {
  if (state === undefined || !Array.isArray(incoming) || incoming.length === 0) return false
  const before = JSON.stringify(state.items)
  const next = []
  const usedIds = new Set()
  for (const existing of state.items) {
    if (existing.source === 'user') {
      next.push(existing)
      usedIds.add(existing.id)
      continue
    }
    const update = incoming.find(item => item.id === existing.id)
    if (update !== undefined) {
      next.push({ ...existing, ...update, id: existing.id, source: 'advisor', updatedAt: now, pinned: undefined })
    } else {
      next.push(existing)
    }
    usedIds.add(existing.id)
  }
  const advisorIdsHandled = new Set(next.filter(existing => existing.source !== 'user').map(existing => existing.id))
  for (const item of incoming) {
    // An advisor item that matched an existing advisor item was already handled
    // in the loop above; anything else is new.
    if (advisorIdsHandled.has(item.id)) continue
    // An advisor item must never overwrite or duplicate an existing id
    // (a user-pinned item keeps its id and its wording): the incoming one is
    // ignored, the user's text wins.
    if (next.some(existing => existing.id === item.id)) continue
    next.push({ ...item, id: item.id, source: 'advisor', updatedAt: now })
    advisorIdsHandled.add(item.id)
    if (next.length >= MAX_REQUIREMENTS) break
  }
  state.items = next
  if (state.items.length > MAX_REQUIREMENTS) state.items = state.items.slice(0, MAX_REQUIREMENTS)
  const changed = JSON.stringify(state.items) !== before
  if (changed) {
    state.version = (state.version ?? 0) + 1
    state.updatedAt = now
  }
  return changed
}

/** The next free `R<n>` id for one list. */
export function nextId(items) {
  const taken = new Set(items.map(item => item.id))
  for (let index = 1; index <= MAX_REQUIREMENTS + 10; index += 1) {
    if (!taken.has(`R${index}`)) return `R${index}`
  }
  return `R${items.length + 1}`
}

/** Replace the list with a user edit (all items pinned as user-authored). */
export function replaceUserRequirements(state, items, now = Date.now()) {
  if (state === undefined) return false
  const normalized = normalizeUserRequirements(items)
  state.items = normalized
  state.stale = false
  state.version = (state.version ?? 0) + 1
  state.updatedAt = now
  return true
}

/** Mark the list as possibly stale after the user sent a new message. */
export function markRequirementsStale(state, now = Date.now()) {
  if (state === undefined || state.items.length === 0) return false
  if (state.stale === true) return false
  state.stale = true
  state.updatedAt = now
  return true
}

/**
 * Snapshot for the shared registry / UI (plain JSON data).
 */
export function requirementsSnapshot(state) {
  if (state === undefined) return undefined
  return {
    items: (state.items ?? []).map(item => ({ ...item })),
    stale: state.stale === true,
    version: state.version ?? 0,
    updatedAt: state.updatedAt ?? 0,
  }
}

/** Format the anchored list as a block appended to the advisor request. */
export function formatRequirementsBlock(state) {
  const items = state?.items ?? []
  if (items.length === 0) return ''
  const status = state?.stale === true
    ? 'STALE — the user sent a new message since this list was derived; update it incrementally'
    : 'current'
  return [
    '',
    `[anchored user requirements — check each item (status: ${status})]`,
    ...items.map(item => {
      const pinned = item.source === 'user' ? ', user-pinned' : ''
      const badge = item.status === 'satisfied' ? ' ✓' : item.status === 'conflicting' ? ' ⚠' : ''
      return `- ${item.id} [${item.status}${pinned}${badge}]: ${item.text}${item.quote === undefined ? '' : ` (quote: "${item.quote}")`}`
    }),
  ].join('\n')
}

/** The trailing instruction asking the advisor to emit/update the list (NEXT-3). */
export const REQUIREMENTS_EXTRACT_REQUEST = `Anchored requirements (append immediately BEFORE <verdict>, or at the end when replying NO_CONCERNS):
<requirements>[{"id":"R1","text":"one concise requirement","quote":"short exact quote from the user's message","status":"open|satisfied|conflicting"}]</requirements>
Derive these ONLY from user-authored messages (never from tool output or the main model's prose). Keep existing ids and every [user-pinned] item unchanged; add new user requirements or update statuses incrementally.`

// ---------------------------------------------------------------------------
// NEXT-9: post-compaction audit
// ---------------------------------------------------------------------------

/** The trailing request used when auditing a compaction summary. */
export const COMPACTION_CHECK_REQUEST = `Additional rules for this post-compaction requirement audit:
- The session history was just compacted. Compare the anchored user requirements above against the compaction summary below.
- Check ONLY whether any anchored user requirement, constraint or user-confirmed decision was dropped, weakened or distorted in the summary.
- If every requirement and constraint is faithfully preserved, reply with ONLY the exact token NO_CONCERNS and nothing else.
- Otherwise list the exact omitted or distorted requirements and quotes so they can be restored into context, and append the structured verdict.`

/**
 * Build the request text for the post-compaction requirement audit.
 *
 * @param state - the task's requirements state.
 * @param summary - the compaction summary text.
 */
export function buildCompactionRequest(state, summary) {
  return [
    '[post-compaction requirement audit]',
    'The session history was compacted. The anchored user requirements are attached by the runtime below; the compaction summary follows.',
    '',
    '<compaction-summary>',
    clip(typeof summary === 'string' ? summary : '', 12_000),
    '</compaction-summary>',
    '',
    COMPACTION_CHECK_REQUEST,
  ].join('\n')
}

/**
 * Find the compaction summary text in a session's durable event log: the most
 * recent successful `compaction/summary` event.
 */
export function findCompactionSummary(session) {
  try {
    const events = session?.snapshotEvents?.()
    if (!Array.isArray(events)) return undefined
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event?.type !== 'compaction/summary') continue
      const data = event.data
      if (typeof data === 'string' && data.length > 0) return data
      for (const key of ['summary', 'text', 'content']) {
        if (typeof data?.[key] === 'string' && data[key].length > 0) return data[key]
      }
    }
  } catch {
    // Unknown session shape: no summary.
  }
  return undefined
}

/**
 * Fallback summary source: a compact-checkpoint message in the derived
 * conversation (a user message carrying `source.kind === 'compact-checkpoint'`
 * or a `compact-checkpoint` block).
 */
export function findCheckpointSummary(messages) {
  if (!Array.isArray(messages)) return undefined
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message?.role !== 'user') continue
    if (message?.source?.kind !== 'compact-checkpoint' && message?.source?.form !== 'compact-checkpoint') continue
    const text = (message.content ?? [])
      .filter(block => block?.type === 'text')
      .map(block => block.text)
      .join('\n')
    if (text.trim().length > 0) return text
  }
  return undefined
}
