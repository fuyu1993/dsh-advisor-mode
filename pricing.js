/*
 * Advisor mode — model pricing and cost estimation (NEXT-14).
 *
 * Everything here is pure and dependency-free. Prices are configured per
 * million tokens in USD, as published by providers, and an estimate is only
 * produced when a call's route matches a configured price. A task with no
 * matching price keeps the plain token ledger it had before, so enabling this
 * feature never invents a dollar figure.
 *
 * Matching precedence (case-insensitive):
 *   1. exact `provider/model`
 *   2. exact `model`
 *   3. `provider/*` (model wildcard for that provider)
 *   4. `*` (any route)
 *
 * Token semantics follow the DSH `TokenUsage` contract: `inputTokens` is
 * uncached input only, cache reads are reported separately as
 * `cacheReadTokens`, output includes reasoning. A configured `cachedInput`
 * price (alias `cacheRead`) applies to cache reads; when it is omitted cache
 * reads are billed at the normal input price. When a provider folds cache reads
 * into its input count instead, the estimate still uses the disjoint view:
 * `inputTokens` is charged at the input price and `cacheReadTokens` at the
 * cached price, never both for the same token.
 *
 * @module dsh-advisor-mode/pricing
 */

/** Scale used to keep estimated dollars free of floating-point dust. */
const MICRO = 1_000_000

/** Round to micro-dollars. */
export function roundMicro(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.round(value * MICRO) / MICRO
}

/** Normalize one price entry; returns undefined unless both prices are usable. */
function normalizePriceEntry(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const pick = (...keys) => {
    for (const key of keys) {
      const value = raw[key]
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
    }
    return undefined
  }
  const input = pick('input', 'inputPerMillion', 'inputPrice')
  const output = pick('output', 'outputPerMillion', 'outputPrice')
  if (input === undefined || output === undefined) return undefined
  const cachedInput = pick('cachedInput', 'cacheRead', 'cacheHit', 'cachedInputPerMillion')
  return {
    input: Math.min(input, 1_000_000),
    output: Math.min(output, 1_000_000),
    ...(cachedInput === undefined ? {} : { cachedInput: Math.min(cachedInput, 1_000_000) }),
  }
}

/**
 * Normalize the `modelPricing` config into a Map keyed by lower-cased rule.
 * Invalid or negative entries are dropped; an empty table becomes undefined so
 * callers can cheaply tell that pricing is off.
 */
export function normalizeModelPricing(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const table = new Map()
  for (const [rawKey, rawValue] of Object.entries(raw)) {
    if (typeof rawKey !== 'string') continue
    const entry = normalizePriceEntry(rawValue)
    if (entry === undefined) continue
    const key = normalizePriceKey(rawKey)
    if (key.length > 0) table.set(key, entry)
  }
  return table.size === 0 ? undefined : table
}

/** Normalize one rule key: trim and collapse internal spaces around `/`. */
function normalizePriceKey(key) {
  return String(key).trim().toLowerCase().replace(/\s*\/\s*/g, '/')
}

/** Look up the price for one route; undefined when no rule matches. */
export function lookupModelPrice(pricing, provider, model) {
  if (pricing === undefined || pricing === null) return undefined
  const table = pricing instanceof Map ? pricing : normalizeModelPricing(pricing)
  if (table === undefined) return undefined
  const p = typeof provider === 'string' ? provider.trim().toLowerCase() : ''
  const m = typeof model === 'string' ? model.trim().toLowerCase() : ''
  if (p.length > 0 && m.length > 0) {
    const exact = table.get(`${p}/${m}`)
    if (exact !== undefined) return exact
  }
  if (m.length > 0) {
    const byModel = table.get(m)
    if (byModel !== undefined) return byModel
  }
  if (p.length > 0) {
    const byProvider = table.get(`${p}/*`)
    if (byProvider !== undefined) return byProvider
  }
  return table.get('*')
}

/** Non-negative integer token count. */
function tokens(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0
}

/**
 * Estimate one call's cost in USD from its route and reported token usage.
 *
 * @param pricing - normalized table, raw config object, or undefined.
 * @param selection - `{ provider, model }` (the route that actually answered).
 * @param usage - DSH `TokenUsage` (`inputTokens`, `outputTokens`, optional
 *   `cacheReadTokens`, `cacheWriteTokens`, `reasoningTokens`).
 * @returns the cost in USD (rounded to micro-dollars), or undefined when the
 *   route has no price or the call reported no token usage at all.
 */
export function estimateCallCostUsd(pricing, selection, usage) {
  if (selection === undefined || selection === null || usage === undefined || usage === null) return undefined
  const price = lookupModelPrice(pricing, selection.provider, selection.model)
  if (price === undefined) return undefined
  const input = tokens(usage.inputTokens)
  const output = tokens(usage.outputTokens)
  const cacheRead = tokens(usage.cacheReadTokens)
  const cacheWrite = tokens(usage.cacheWriteTokens)
  if (input === 0 && output === 0 && cacheRead === 0 && cacheWrite === 0) return undefined
  const cachedRate = price.cachedInput === undefined ? price.input : price.cachedInput
  // Cache writes are billed like ordinary input unless a provider offers a
  // separate rate for them, which the config does not model yet.
  const billableInput = input + cacheWrite
  const cost = (billableInput * price.input + cacheRead * cachedRate + output * price.output) / 1_000_000
  return roundMicro(cost)
}

/** Human-friendly USD amount; tiny non-zero amounts keep enough precision. */
export function formatCostUsd(usd) {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd <= 0) return '$0.00'
  if (usd < 0.0001) return '<$0.0001'
  if (usd < 0.001) return `$${usd.toFixed(5).replace(/0+$/, '')}`
  if (usd < 0.01) return `$${usd.toFixed(4)}`
  if (usd < 1) return `$${usd.toFixed(3)}`
  return `$${usd.toFixed(2)}`
}

/** Whether a usage record carries an estimated cost from at least one call. */
export function hasCost(usage) {
  return usage !== undefined && usage !== null
    && typeof usage.costUsd === 'number' && Number.isFinite(usage.costUsd)
    && ((usage.pricedCalls ?? 0) > 0 || usage.costUsd > 0)
}
