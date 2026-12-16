/*
 * Advisor mode — provider trust tiers (NEXT-20).
 *
 * Different advisor providers have different data policies. A user may want to
 * consult a provider whose retention or training terms they do not trust with
 * repository content, without giving up the advisor entirely. `untrustedProviders`
 * marks such routes: when the route that is actually called is untrusted, the
 * advisor receives only the redacted conversation — no git diff, no untracked
 * file excerpts, no repository rules file, no change-focus hints derived from
 * changed paths and no images. Everything still passes through `redactSecrets`.
 *
 * Matching rules (all case-insensitive):
 *   - `'*'`                        every provider is restricted
 *   - `'openrouter'`               every model of that provider
 *   - `'openrouter/*'` / `'openrouter:*'`  same as above
 *   - `'openrouter/deepseek-r1'`   exact `provider/model` (split on the FIRST `/`,
 *                                  so model ids that contain `/` work)
 *   - `'openrouter/deepseek-*'`    model prefix wildcard (trailing `*` only)
 *
 * The module is pure and dependency-free; the runner, the side conversation and
 * the Host UI all share it so they agree on whether a route is restricted.
 *
 * @module dsh-advisor-mode/trust
 */

/** Maximum number of rules kept from configuration. */
export const MAX_UNTRUSTED_RULES = 64
/** Maximum length of one rule. */
export const MAX_UNTRUSTED_RULE_CHARS = 200

/**
 * Normalize the `untrustedProviders` configuration value.
 *
 * @param raw - a string, an array of strings, or anything else (ignored).
 * @returns a deduplicated list of lowercase rules (possibly empty).
 */
export function normalizeUntrustedProviders(raw) {
  const list = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw : []
  const out = []
  const seen = new Set()
  for (const item of list) {
    if (typeof item !== 'string') continue
    const rule = item.trim().toLowerCase().slice(0, MAX_UNTRUSTED_RULE_CHARS)
    if (rule.length === 0 || seen.has(rule)) continue
    seen.add(rule)
    out.push(rule)
    if (out.length >= MAX_UNTRUSTED_RULES) break
  }
  return out
}

/** Whether one rule matches one provider/model pair (both already lowercased). */
function ruleMatches(rule, provider, model) {
  if (rule === '*') return true
  // Provider-level rule: a bare provider id, or `provider/*` / `provider:*`.
  if (!rule.includes('/') || rule.endsWith('/*') || rule.endsWith(':*')) {
    const providerPart = rule.endsWith('/*') ? rule.slice(0, -2)
      : rule.endsWith(':*') ? rule.slice(0, -2)
        : rule
    return providerPart === '*' || providerPart === provider
  }
  const slash = rule.indexOf('/')
  const ruleProvider = rule.slice(0, slash)
  const ruleModel = rule.slice(slash + 1)
  if (ruleProvider !== '*' && ruleProvider !== provider) return false
  if (ruleModel === '' || ruleModel === '*') return true
  if (ruleModel.endsWith('*')) return model.startsWith(ruleModel.slice(0, -1))
  return model === ruleModel
}

/**
 * Whether a route is restricted by the provider trust policy.
 *
 * @param selection - `{ provider, model, untrusted? }` or null/undefined.
 * @param rules - normalized rules (or raw config; normalized here defensively).
 * @returns true when the route must not receive repository content or images.
 */
export function isUntrustedRoute(selection, rules = []) {
  if (selection === null || selection === undefined || typeof selection !== 'object') return false
  if (selection.untrusted === true) return true
  const provider = typeof selection.provider === 'string' ? selection.provider.toLowerCase() : ''
  const model = typeof selection.model === 'string' ? selection.model.toLowerCase() : ''
  if (provider.length === 0) return false
  // Accept raw config (e.g. [' OpenRouter ']) as well as normalized rules.
  const normalized = normalizeUntrustedProviders(rules)
  for (const rule of normalized) {
    if (ruleMatches(rule, provider, model)) return true
  }
  return false
}

/**
 * A short human-readable explanation for a restricted route (UI tooltip and
 * the note appended to the advisor request).
 */
export const RESTRICTED_ROUTE_NOTE = '[Note: this advisor route is marked as untrusted by the user\'s provider trust policy; repository diff, repository rules, untracked file excerpts and image attachments are withheld. Judge only from the redacted conversation transcript.]'

/** Whether a restricted route is still allowed to see a given evidence kind. */
export function trustPolicy(selection, rules = []) {
  const restricted = isUntrustedRoute(selection, rules)
  return {
    restricted,
    allowRepositoryEvidence: !restricted,
    allowImages: !restricted,
    allowRepoRules: !restricted,
    allowChangeFocus: !restricted,
  }
}
