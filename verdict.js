/*
 * Advisor mode — structured verdicts.
 *
 * From v0.9.0 the advisor ends its reply with a machine-readable block:
 *
 *   <verdict>{"severity":"blocker|major|minor","checks":[...]}</verdict>
 *
 * The block is parsed here, stripped from the text the model and the UI see,
 * and normalized into a small `Verdict`. A missing or malformed block never
 * throws: it degrades to `{ parsed: false, severity: 'major', checks: [] }`,
 * which is exactly the plain-text behaviour of earlier releases.
 *
 * `checks[]` lists the concrete things the main model can do to act on the
 * advice: a command to run, a file to read, a pattern to grep for. Those items
 * are also what the adoption tracker (NEXT-2) matches against later tool calls.
 *
 * @module dsh-advisor-mode/verdict
 */

import { createHash } from 'node:crypto'

/** Severity levels, ordered from most to least urgent. */
export const SEVERITIES = ['blocker', 'major', 'minor', 'none']
/** How many checks one verdict may carry. */
export const MAX_CHECKS = 8

/** Normalize one severity token. Unknown values return undefined. */
export function normalizeSeverity(value) {
  if (typeof value !== 'string') return undefined
  const lowered = value.trim().toLowerCase()
  if (lowered === 'ok' || lowered === 'no_concerns' || lowered === 'no-concerns') return 'none'
  return SEVERITIES.includes(lowered) ? lowered : undefined
}

/** Stable short id for one check, unique within a review round. */
function checkId(round, type, target, path) {
  return createHash('sha256')
    .update(`${round}\u0000${type}\u0000${target}\u0000${path ?? ''}`)
    .digest('hex')
    .slice(0, 12)
}

function cleanField(value, limit) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0) return undefined
  return trimmed.length > limit ? trimmed.slice(0, limit) : trimmed
}

/** A path-like string with no whitespace, used for the shorthand checks form. */
const PATH_LIKE = /^(?:[\w.@-]+\/)*[\w.@-]+\.[A-Za-z0-9]{1,8}(?::\d+(?:-\d+)?)?$/

/**
 * Normalize one entry of `checks[]`.
 *
 * Accepts the documented object form and a shorthand string: a path-like token
 * becomes a `file` check, anything else a `command` check.
 */
export function normalizeCheck(raw, round) {
  let candidate
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (text.length === 0) return undefined
    const [maybePath, lines] = text.split(':')
    candidate = PATH_LIKE.test(maybePath) && (!lines || /^\d+(?:-\d+)?$/.test(lines))
      ? { type: 'file', target: maybePath, ...(lines ? { lines } : {}) }
      : { type: 'command', target: text }
  } else if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const type = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : undefined
    const target = cleanField(raw.target ?? raw.cmd ?? raw.command ?? raw.file ?? raw.pattern ?? raw.query ?? raw.path, 200)
    if (target === undefined) return undefined
    candidate = {
      ...(type === 'command' || type === 'file' || type === 'grep' ? { type } : {}),
      target,
      ...(cleanField(raw.path, 160) === undefined ? {} : { path: cleanField(raw.path, 160) }),
      ...(raw.lines === undefined ? {} : { lines: cleanField(String(raw.lines), 32) }),
      ...(cleanField(raw.reason, 160) === undefined ? {} : { reason: cleanField(raw.reason, 160) }),
    }
  } else {
    return undefined
  }
  const type = candidate.type
    ?? (PATH_LIKE.test(candidate.target) ? 'file' : 'command')
  const normalized = {
    type,
    target: candidate.target,
    ...(candidate.path === undefined ? {} : { path: candidate.path }),
    ...(candidate.lines === undefined ? {} : { lines: candidate.lines }),
    ...(candidate.reason === undefined ? {} : { reason: candidate.reason }),
  }
  return { ...normalized, id: checkId(round, normalized.type, normalized.target, normalized.path) }
}

/** Normalize a raw `checks` array (max MAX_CHECKS valid entries). */
export function normalizeChecks(raw, round = 0) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const item of raw) {
    const check = normalizeCheck(item, round)
    if (check !== undefined) out.push(check)
    if (out.length >= MAX_CHECKS) break
  }
  return out
}

/**
 * Parse and strip the structured blocks from one advisor reply.
 *
 * @param rawText - the advisor's reply as streamed.
 * @param round - the review round number (part of every check id).
 * @returns `{ cleanText, verdict: { parsed, severity, checks }, requirements }`
 *   where `requirements` is the raw `<requirements>` payload when present.
 */
export function parseAdvisorReply(rawText, round = 0) {
  const text = typeof rawText === 'string' ? rawText : ''
  let cleanText = text
  let verdict = { parsed: false, severity: 'major', checks: [] }
  let requirements

  // Find the LAST <verdict> block: a model may quote the format earlier in its
  // answer, but the real block is appended at the end. Only a trailing block
  // counts: a quoted example followed by more prose is data, not a verdict.
  const verdictMatches = [...cleanText.matchAll(/<verdict>([\s\S]*?)<\/verdict>/g)]
  const lastVerdict = verdictMatches[verdictMatches.length - 1]
  if (lastVerdict !== undefined) {
    const trailing = cleanText.slice(lastVerdict.index + lastVerdict[0].length).trim()
    if (trailing.length === 0) {
      const payload = lastVerdict[1].trim()
      try {
        const parsed = JSON.parse(payload)
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const severity = normalizeSeverity(parsed.severity)
          if (severity !== undefined) {
            verdict = {
              parsed: true,
              severity,
              checks: severity === 'none' ? [] : normalizeChecks(parsed.checks, round),
            }
            cleanText = `${cleanText.slice(0, lastVerdict.index)}${trailing}`.trim()
          }
        }
      } catch {
        // Malformed JSON: degrade to plain-text behaviour.
      }
    }
  }

  // A parsed block is stripped from the prose the model and the UI read. When
  // nothing parsed (missing or malformed), the raw reply is returned intact so
  // the plain-text behaviour is preserved exactly.
  if (verdict.parsed) {
    cleanText = cleanText.replace(/<verdict>[\s\S]*?<\/verdict>/g, '').trim()
  }

  // Like <verdict>, only a trailing <requirements> block is metadata: a block
  // quoted earlier in the reply (or echoed from an untrusted source) followed
  // by more prose is data, not the advisor's list.
  const requirementMatches = [...cleanText.matchAll(/<requirements>([\s\S]*?)<\/requirements>/g)]
  const lastRequirements = requirementMatches[requirementMatches.length - 1]
  if (lastRequirements !== undefined) {
    const trailingAfter = cleanText.slice(lastRequirements.index + lastRequirements[0].length).trim()
    if (trailingAfter.length === 0) {
      requirements = lastRequirements[1].trim()
      cleanText = cleanText.slice(0, lastRequirements.index).trim()
    }
  }

  // A reply that was only a block has no prose; keep something readable.
  if (cleanText.length === 0 && text.trim().length > 0) {
    cleanText = verdict.parsed ? '' : text.trim()
  }
  return { cleanText, verdict, requirements }
}

/** Whether a parsed severity should interrupt the model or block delivery. */
export function severityBlocks(severity) {
  return severity === 'blocker'
}

/** Whether a parsed severity should be injected as a notice at all. */
export function severityNotices(severity) {
  return severity === 'blocker' || severity === 'major'
}

/** Human-readable severity badge text for notices. */
export function severityLabel(severity) {
  if (severity === 'blocker') return 'BLOCKER'
  if (severity === 'major') return 'MAJOR'
  if (severity === 'minor') return 'MINOR'
  return 'OK'
}

// ---------------------------------------------------------------------------
// Adoption tracking (NEXT-2)
// ---------------------------------------------------------------------------

/**
 * Split a shell command into its simple segments (`&&`, `||`, `;`, `|`, newline)
 * and normalize whitespace, so `npm test && npm run lint` matches `npm test`
 * but `echo "npm test"` does not.
 */
export function commandSegments(command) {
  if (typeof command !== 'string') return []
  return command
    .split(/\s*(?:&&|\|\||;|\||\n)\s*/)
    .map(segment => segment.trim().replace(/\s+/g, ' '))
    .filter(segment => segment.length > 0)
    .filter(segment => !/^(?:echo|printf|true|false|:)\b/i.test(segment))
}

/** Normalize a file path for comparison (slashes, leading ./ and /). */
function normalizePath(value) {
  return String(value ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
}

/** Whether a recorded path matches a suggested path (exact or path-segment suffix). */
function pathMatches(recorded, suggested) {
  const left = normalizePath(recorded)
  const right = normalizePath(suggested).replace(/:\d+(?:-\d+)?$/, '')
  if (left.length === 0 || right.length === 0) return false
  return left === right || left.endsWith(`/${right}`) || right.endsWith(`/${left}`)
}

/**
 * Build the adoption state for one task. Checks suggested by an advisor review
 * start `pending`; a later tool call that satisfies one marks it `executed`.
 */
export function createAdoptionState() {
  return { checks: [] }
}

/** Record the checks of one review as pending adoption items (max 60 kept). */
export function recordSuggestedChecks(adoption, checks, round, severity, now = Date.now()) {
  if (adoption === undefined || !Array.isArray(checks) || checks.length === 0) return
  for (const check of checks) {
    adoption.checks.push({ ...check, round, severity, status: 'pending', createdAt: now })
  }
  while (adoption.checks.length > 60) adoption.checks.shift()
}

/**
 * Observe one tool execution and mark any pending check it satisfies.
 *
 * @param adoption - the task's adoption state.
 * @param observation - `{ name, arguments, isError, at }` for a completed call.
 * @returns the number of checks newly marked executed.
 */
export function observeToolCall(adoption, observation) {
  if (adoption === undefined || !Array.isArray(adoption.checks) || observation === undefined) return 0
  const name = String(observation.name ?? '')
  const args = observation.arguments
  if (typeof name !== 'string' || args === null || typeof args !== 'object') return 0
  let matched = 0
  for (const check of adoption.checks) {
    if (check.status !== 'pending') continue
    let hit = false
    if (check.type === 'command') {
      // Host shells name the command differently: bash/pwsh use `command`,
      // some hosts use `cmd`, and terminal_send carries the typed line in `text`.
      const command = [args.command, args.cmd, args.input, args.text].find(value => typeof value === 'string' && value.trim().length > 0)
      if (command === undefined) continue
      const suggested = commandSegments(check.target)
      const segments = commandSegments(command)
      hit = suggested.length > 0 && suggested.every(part => segments.some(segment => segment === part || segment.startsWith(`${part} `)))
    } else if (check.type === 'file') {
      // Reading a file is the read/read_image tool, or editing the suggested file.
      const path = args.path ?? args.file_path ?? args.file ?? args.filePath
      if (typeof path === 'string') hit = pathMatches(path, check.target)
    } else if (check.type === 'grep') {
      if (name !== 'grep' && name !== 'bash' && name !== 'pwsh') continue
      const needle = check.target.replace(/^["']|["']$/g, '')
      const calledPath = name === 'grep' ? (args.path ?? args.file_path ?? args.file ?? '') : ''
      const pathOk = check.path === undefined || typeof calledPath !== 'string' || calledPath.length === 0 || pathMatches(calledPath, check.path)
      const haystack = name === 'grep'
        ? `${args.pattern ?? ''} ${args.query ?? ''} ${args.path ?? ''}`
        : String(args.command ?? args.cmd ?? '')
      hit = needle.length > 0 && haystack.includes(needle) && pathOk
    }
    if (hit) {
      check.status = 'executed'
      check.executedAt = observation.at ?? Date.now()
      check.matchedTool = name
      if (observation.isError === true) check.failed = true
      matched += 1
    }
  }
  return matched
}

/**
 * NEXT-15: the user explicitly dismissed one review's advice. Every pending
 * check of that round becomes `dismissed`: it is no longer "awaiting action"
 * (so it stops counting as a pending blocker) and leaves the adoption rate's
 * denominator. Already executed checks keep their state.
 */
export function dismissChecksForRound(adoption, round, now = Date.now()) {
  if (adoption === undefined || !Array.isArray(adoption.checks)) return 0
  let changed = 0
  for (const check of adoption.checks) {
    if (check.round !== round || check.status !== 'pending') continue
    check.status = 'dismissed'
    check.dismissedAt = now
    changed += 1
  }
  return changed
}

/** Compact adoption summary for the reviews registry / UI. */
export function adoptionSummary(adoption) {
  const checks = Array.isArray(adoption?.checks) ? adoption.checks : []
  const executed = checks.filter(check => check.status === 'executed').length
  const dismissed = checks.filter(check => check.status === 'dismissed').length
  const pendingBlockers = checks.filter(check => check.status === 'pending' && check.severity === 'blocker').length
  const pending = checks.filter(check => check.status === 'pending').length
  const effectiveTotal = checks.length - dismissed
  return {
    total: checks.length,
    executed,
    dismissed,
    pending,
    pendingBlockers,
    rate: effectiveTotal === 0 ? null : Math.round((executed / effectiveTotal) * 100),
  }
}

/**
 * Pending blocker checks from earlier rounds, for the request tail of the
 * pre-delivery review: the advisor is asked to follow up on each of them.
 */
export function pendingBlockerChecks(adoption, limit = 5) {
  const checks = Array.isArray(adoption?.checks) ? adoption.checks : []
  return checks
    .filter(check => check.status === 'pending' && check.severity === 'blocker')
    .slice(0, limit)
}
