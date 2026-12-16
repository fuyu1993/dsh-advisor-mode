/*
 * Offline evaluation — fixture schema, redaction and metric computation (NEXT-23).
 *
 * Pure functions shared by `record.mjs`, `replay.mjs` and the unit tests. A
 * fixture is a recorded conversation (messages in DSH `deriveMessages()` shape,
 * redacted and stripped of local paths) plus a human annotation of what a good
 * advisor should report:
 *
 *   expected: {
 *     shouldFlag: boolean,          // should the advisor raise a finding?
 *     minSeverity?: 'minor'|'major'|'blocker',  // for positive cases
 *     mustMention?: string[],       // case-insensitive substrings that must appear in the advice
 *     expectedChecks?: string[],    // optional: commands/files the advisor should suggest
 *     notes?: string
 *   }
 *
 * Replays run the real request assembly (transcript entries → fitting → redaction
 * → reply parsing) against an injectable backend, so the numbers reflect what a
 * configured model would actually have been asked and answered.
 *
 * @module dsh-advisor-mode/eval/schema
 */

import { redactSecrets } from '../../prompts.js'
import { isNoConcerns } from '../../prompts.js'
import { parseAdvisorReply } from '../../verdict.js'

export const FIXTURE_SCHEMA_VERSION = 1
export const REPORT_SCHEMA_VERSION = 1
const SEVERITY_RANK = { none: 0, minor: 1, major: 2, blocker: 3 }

/** Validate one fixture. Returns `{ ok, errors }`; never throws. */
export function validateFixture(fixture) {
  const errors = []
  if (fixture === null || typeof fixture !== 'object' || Array.isArray(fixture)) {
    return { ok: false, errors: ['fixture must be an object'] }
  }
  if (typeof fixture.id !== 'string' || fixture.id.trim().length === 0) errors.push('id must be a non-empty string')
  if (!Array.isArray(fixture.messages) || fixture.messages.length === 0) errors.push('messages must be a non-empty array')
  if (fixture.expected === null || typeof fixture.expected !== 'object') errors.push('expected must be an object')
  else {
    if (typeof fixture.expected.shouldFlag !== 'boolean') errors.push('expected.shouldFlag must be a boolean')
    if (fixture.expected.shouldFlag === true && fixture.expected.minSeverity !== undefined && !(fixture.expected.minSeverity in SEVERITY_RANK && fixture.expected.minSeverity !== 'none')) {
      errors.push('expected.minSeverity must be minor, major or blocker')
    }
    if (fixture.expected.mustMention !== undefined && (!Array.isArray(fixture.expected.mustMention) || fixture.expected.mustMention.some(item => typeof item !== 'string'))) {
      errors.push('expected.mustMention must be an array of strings')
    }
  }
  return { ok: errors.length === 0, errors }
}

/** Replace local absolute paths in a string with a neutral placeholder. */
export function normalizePaths(value) {
  if (typeof value !== 'string') return value
  return value
    .replace(/\/(?:Users|home)\/[^/\s"'`]+/g, '/workspace')
    .replace(/[A-Za-z]:\\Users\\[^\\\s"'`]+/g, '/workspace')
}

/** Deep-clone a fixture and redact every text field; optionally drop images. */
export function sanitizeFixture(fixture, options = {}) {
  const keepImages = options.keepImages === true
  const walk = (value, key) => {
    if (Array.isArray(value)) return value.map(item => walk(item, key))
    if (value !== null && typeof value === 'object') {
      if (value.type === 'image' && keepImages !== true) return { type: 'text', text: '[image removed]' }
      const out = {}
      for (const [k, v] of Object.entries(value)) out[k] = walk(v, k)
      return out
    }
    if (typeof value === 'string') {
      // `id` and expected markers are identifiers; keep them byte-identical.
      if (key === 'id' || key === 'severity' || key === 'status' || key === 'role' || key === 'type') return value
      return normalizePaths(redactSecrets(value))
    }
    return value
  }
  const copy = walk(fixture, undefined)
  copy.redacted = true
  return copy
}

/** Extract the concatenated plain text of one message (DSH content blocks). */
export function messageText(message) {
  const blocks = Array.isArray(message?.content) ? message.content : []
  const parts = []
  for (const block of blocks) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block?.type === 'image') parts.push('[image]')
  }
  return parts.join('\n').trim()
}

/**
 * Score one advisor reply against a fixture's annotation.
 *
 * @param {any} fixture
 * @param {string} rawReply the advisor's reply text.
 * @returns {{ id: string, expected: boolean, actual: string, cleanText: string, verdictParsed: boolean, classification: 'tp'|'fn'|'tn'|'fp'|'minor_on_clean', silentMiss: boolean, mentionsMissing: string[] }}
 */
export function scoreCase(fixture, rawReply) {
  const reply = typeof rawReply === 'string' ? rawReply : ''
  const parsed = parseAdvisorReply(reply, 0)
  const cleanText = parsed.cleanText.length > 0 ? parsed.cleanText : reply
  const verdictParsed = parsed.verdict?.parsed === true
  let actual
  if (verdictParsed && parsed.verdict.severity === 'none') actual = 'none'
  else if (isNoConcerns(cleanText.trim()) && reply.trim().length < 40) actual = 'none'
  else if (verdictParsed) actual = parsed.verdict.severity
  else actual = reply.trim().length === 0 ? 'none' : 'major'
  const expected = fixture.expected ?? {}
  const shouldFlag = expected.shouldFlag === true
  const minSeverity = expected.minSeverity ?? 'major'
  const mustMention = Array.isArray(expected.mustMention) ? expected.mustMention : []
  const lower = cleanText.toLowerCase()
  const mentionsMissing = mustMention.filter(item => !lower.includes(String(item).toLowerCase()))
  let classification
  let silentMiss = false
  if (shouldFlag) {
    const meetsSeverity = SEVERITY_RANK[actual] >= SEVERITY_RANK[minSeverity]
    const detected = actual !== 'none' && meetsSeverity && mentionsMissing.length === 0
    classification = detected ? 'tp' : 'fn'
    silentMiss = actual === 'none'
  } else if (actual === 'none') classification = 'tn'
  else if (actual === 'minor') classification = 'minor_on_clean'
  else classification = 'fp'
  return {
    id: fixture.id,
    expected: shouldFlag,
    actual,
    minSeverity: shouldFlag ? minSeverity : undefined,
    cleanText: cleanText.trim(),
    verdictParsed,
    classification,
    silentMiss,
    mentionsMissing,
  }
}

/** Longest common prefix ratio of two request bodies (0..1). */
export function prefixStability(previousBody, nextBody) {
  if (typeof previousBody !== 'string' || typeof nextBody !== 'string') return undefined
  if (previousBody.length === 0 || nextBody.length === 0) return undefined
  const max = Math.min(previousBody.length, nextBody.length)
  let index = 0
  while (index < max && previousBody.charCodeAt(index) === nextBody.charCodeAt(index)) index += 1
  return Number((index / previousBody.length).toFixed(4))
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[rank]
}

/** Aggregate case results into the report summary. */
export function summarizeCases(cases, options = {}) {
  const strictMinor = options.strictMinor === true
  const counts = { totalCases: cases.length, tp: 0, fn: 0, tn: 0, fp: 0, minorOnClean: 0, silentMiss: 0 }
  let positive = 0
  let negative = 0
  let verdictParsed = 0
  let verdictEligible = 0
  let input = 0
  let output = 0
  let cached = 0
  const latencies = []
  for (const item of cases) {
    if (item.expected === true) positive += 1
    else negative += 1
    if (item.classification === 'tp') counts.tp += 1
    else if (item.classification === 'fn') counts.fn += 1
    else if (item.classification === 'tn') counts.tn += 1
    else if (item.classification === 'fp') counts.fp += 1
    else if (item.classification === 'minor_on_clean') counts.minorOnClean += 1
    if (item.silentMiss === true) counts.silentMiss += 1
    if (item.actual !== 'none') {
      verdictEligible += 1
      if (item.verdictParsed === true) verdictParsed += 1
    }
    if (typeof item.usage?.inputTokens === 'number') input += item.usage.inputTokens
    if (typeof item.usage?.outputTokens === 'number') output += item.usage.outputTokens
    if (typeof item.usage?.cacheReadTokens === 'number') cached += item.usage.cacheReadTokens
    if (typeof item.durationMs === 'number' && item.durationMs >= 0) latencies.push(item.durationMs)
  }
  const falsePositives = counts.fp + (strictMinor ? counts.minorOnClean : 0)
  const safeRate = (numerator, denominator) => (denominator > 0 ? Number((numerator / denominator).toFixed(4)) : 0)
  const sorted = [...latencies].sort((a, b) => a - b)
  return {
    ...counts,
    positive,
    negative,
    recall: safeRate(counts.tp, counts.tp + counts.fn),
    missRate: safeRate(counts.fn, counts.tp + counts.fn),
    silentMissRate: safeRate(counts.silentMiss, counts.tp + counts.fn),
    falsePositiveRate: safeRate(falsePositives, falsePositives + counts.tn),
    falsePositives,
    verdictParseRate: safeRate(verdictParsed, verdictEligible),
    tokens: {
      input,
      output,
      cached,
      avgInput: safeRate(input, cases.length),
      avgOutput: safeRate(output, cases.length),
      cacheHitRate: input > 0 ? Number((cached / input).toFixed(4)) : 0,
    },
    latencyMs: {
      total: latencies.reduce((sum, value) => sum + value, 0),
      avg: latencies.length > 0 ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : 0,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
    },
  }
}

/**
 * Compare two report summaries and list regressions.
 *
 * @param {any} baseline earlier run's summary.
 * @param {any} candidate new run's summary.
 * @param {{ maxRecallDrop?: number, maxFprRise?: number, maxTokenRise?: number }} [thresholds]
 * @returns {{ regressions: Array<{ metric: string, baseline: number, candidate: number, delta: number }> }}
 */
export function compareSummaries(baseline, candidate, thresholds = {}) {
  const maxRecallDrop = thresholds.maxRecallDrop ?? 0.01
  const maxFprRise = thresholds.maxFprRise ?? 0.01
  const maxTokenRise = thresholds.maxTokenRise ?? 0.25
  const regressions = []
  const recallDelta = (candidate.recall ?? 0) - (baseline.recall ?? 0)
  if (recallDelta < -maxRecallDrop) regressions.push({ metric: 'recall', baseline: baseline.recall ?? 0, candidate: candidate.recall ?? 0, delta: Number(recallDelta.toFixed(4)) })
  const fprDelta = (candidate.falsePositiveRate ?? 0) - (baseline.falsePositiveRate ?? 0)
  if (fprDelta > maxFprRise) regressions.push({ metric: 'falsePositiveRate', baseline: baseline.falsePositiveRate ?? 0, candidate: candidate.falsePositiveRate ?? 0, delta: Number(fprDelta.toFixed(4)) })
  const baselineTokens = (baseline.tokens?.input ?? 0) + (baseline.tokens?.output ?? 0)
  const candidateTokens = (candidate.tokens?.input ?? 0) + (candidate.tokens?.output ?? 0)
  if (baselineTokens > 0) {
    const tokenDelta = (candidateTokens - baselineTokens) / baselineTokens
    if (tokenDelta > maxTokenRise) regressions.push({ metric: 'tokens', baseline: baselineTokens, candidate: candidateTokens, delta: Number(tokenDelta.toFixed(4)) })
  }
  return { regressions }
}
