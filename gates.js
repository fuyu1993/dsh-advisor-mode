/*
 * Advisor mode — pre-execute gates.
 *
 * Two optional checks run **before** a tool call is dispatched:
 *
 *   - the plan gate: an `exit_plan_mode` call is reviewed by the advisor before
 *     the plan is shown to the user for approval;
 *   - the risk gate (off by default): a high-risk shell command (`git push`,
 *     a migration, a publish, a destructive `rm -rf`) gets one pre-check.
 *
 * Both fail open: an advisor that cannot answer never blocks the call. Both are
 * bounded by a deny counter so a model that resubmits the same thing cannot be
 * looped, and both reset when the user speaks again.
 *
 * @module dsh-advisor-mode/gates
 */

import { createHash } from 'node:crypto'
import { MAX_CONSECUTIVE_FAILURES, clip, rootIdOfAgent } from './shared.js'
import { ADVISOR_SYSTEM_PROMPT, PLAN_CHECK_REQUEST, RISK_CHECK_REQUEST } from './prompts.js'

/**
 * Built-in high-risk command shapes.
 *
 * Deliberately narrow: these are the commands that are hard or impossible to
 * undo, or that reach outside the working tree. Everything else — running
 * tests, installing dependencies, starting a dev server — stays quiet.
 */
const DEFAULT_HIGH_RISK_PATTERNS = [
  { id: 'git-push', re: /\bgit\s+push\b/ },
  { id: 'git-history-rewrite', re: /\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f|rebase\s+(?:-i|--interactive)|push\b[^\n]*--force)/ },
  { id: 'destructive-shell', re: /(?:^|[;&|]\s*)rm\s+-[a-z]*[rf][a-z]*\s+(?:\/|~|\$HOME|\*)(?:\s|$)/ },
  { id: 'disk-write', re: /\b(?:mkfs(?:\.\w+)?|dd\s+if=|shred)\b/ },
  { id: 'permissions', re: /\bchmod\s+-R\s+777\b/ },
  { id: 'sql-destructive', re: /\b(?:DROP|TRUNCATE)\s+(?:TABLE|DATABASE|SCHEMA)\b|\bDELETE\s+FROM\b(?![^\n]*\bWHERE\b)/i },
  { id: 'migration', re: /\b(?:prisma|knex|sequelize|typeorm)\s+(?:migrate|db\s+(?:push|reset))\b|\balembic\s+(?:upgrade|downgrade)\b|\brails\s+db:(?:migrate|drop|reset)\b|\bflyway\s+migrate\b|\bdjango-admin\s+migrate\b/ },
  { id: 'publish', re: /\b(?:npm|pnpm|yarn|bun)\s+(?:publish|unpublish)\b/ },
  { id: 'infrastructure', re: /\b(?:terraform\s+(?:apply|destroy)|kubectl\s+(?:apply|delete|scale)|helm\s+(?:upgrade|uninstall)|docker\s+(?:push|system\s+prune))/ },
]

/** A hash of the exact text a gate refused, so a retry can be recognised. */
function digest(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

/**
 * Normalize the opt-in high-risk settings.
 * @param reviewHighRiskCommands - whether the risk gate runs at all (default off).
 * @param highRiskCommandPatterns - extra substrings (case-insensitive) to treat as high risk.
 * @param maxPreExecuteDenies - how many times one gate may refuse before it lets the call through.
 */
export function normalizeGateConfig({
  reviewPlanBeforeExit = true,
  reviewHighRiskCommands = false,
  highRiskCommandPatterns = [],
  maxPreExecuteDenies = 2,
} = {}) {
  const patterns = Array.isArray(highRiskCommandPatterns)
    ? highRiskCommandPatterns
      .filter(pattern => typeof pattern === 'string' && pattern.trim().length > 0)
      .slice(0, 32)
      .map(pattern => pattern.trim().slice(0, 120).toLowerCase())
    : []
  const denies = Number.isInteger(maxPreExecuteDenies)
    ? Math.min(5, Math.max(1, maxPreExecuteDenies))
    : 2
  return {
    reviewPlanBeforeExit: reviewPlanBeforeExit !== false,
    reviewHighRiskCommands: reviewHighRiskCommands === true,
    highRiskCommandPatterns: patterns,
    maxPreExecuteDenies: denies,
  }
}

/**
 * Whether one shell command matches the built-in high-risk shapes or one of the
 * user's extra substrings.
 * @returns the matched category ids, or an empty array for an ordinary command.
 */
export function highRiskCategories(command, extraPatterns = []) {
  if (typeof command !== 'string' || command.trim().length === 0) return []
  const hits = []
  for (const pattern of DEFAULT_HIGH_RISK_PATTERNS) {
    if (pattern.re.test(command)) hits.push(pattern.id)
  }
  const lower = command.toLowerCase()
  for (const extra of extraPatterns) {
    if (lower.includes(extra)) hits.push('custom')
  }
  return [...new Set(hits)]
}

/**
 * Build the pre-execute gate for one preset instance.
 *
 * @param deps - `{ ctx, stateOf, effectiveFor, executeReview, gateConfig }`.
 * @returns `{ isHighRisk, reviewPlan, reviewRisk, resetForAgent }`.
 */
export function createAdvisorGates(deps) {
  const { ctx, stateOf, effectiveFor, executeReview, gateConfig, maxConsultations } = deps

  /** A fresh gate state, created lazily on the task record. */
  function gateState(state) {
    if (state.preExecGate === undefined) {
      state.preExecGate = {
        planHash: undefined,
        planDenies: 0,
        planApprovedHash: undefined,
        riskDenied: new Map(),
        riskApproved: new Set(),
      }
    }
    return state.preExecGate
  }

  /** Whether the task is currently allowed to spend an advisor call. */
  function advisorAvailable(effective, state) {
    if (effective.activeSelection === undefined) return false
    if (state.declined) return false
    if (state.budgetPaused === true) return false
    if (state.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) return false
    // A gate must not spend the task's consultation quota: once it is used up
    // the plan or the command goes straight to the user for a decision.
    if (typeof maxConsultations === 'number' && state.consultations >= maxConsultations) return false
    return true
  }

  /**
   * Review one plan before it is presented to the user.
   * @returns `{ ok: true }` to continue, or `{ ok: false, reason }` to refuse the call.
   */
  async function reviewPlan(agent, plan, signal) {
    const effective = effectiveFor(agent)
    const rootId = effective.rootId ?? rootIdOfAgent(ctx, agent)
    const state = stateOf(rootId)
    if (!advisorAvailable(effective, state)) return { ok: true }
    const gate = gateState(state)
    const hash = digest(plan.trim())
    // A plan the advisor already cleared goes straight to the user for approval.
    if (gate.planApprovedHash === hash) return { ok: true }
    // The deny budget is per review round, not per plan text: a model that keeps
    // submitting slightly revised plans must also stop being refused, or the
    // gate would loop forever.
    if (gate.planDenies >= gateConfig.maxPreExecuteDenies) return { ok: true }

    // An identical resubmission is refused without paying for a second review.
    if (gate.planHash === hash && gate.planDenies > 0) {
      gate.planDenies += 1
      return {
        ok: false,
        reason: '[advisor plan review] The plan was submitted unchanged. The advisor\'s feedback from the previous review has not been applied yet. Revise the plan to address it, or submit it once more as-is to send it to the user for approval.',
      }
    }

    const request = [
      '[plan review before the plan is submitted to the user]',
      ...(agent.session?.header?.cwd === undefined ? [] : [`Working directory: ${agent.session.header.cwd}`]),
      '',
      '<plan>',
      clip(plan, 16_000),
      '</plan>',
      '',
      PLAN_CHECK_REQUEST,
    ].join('\n')

    const reviewed = await executeReview({
      agent,
      selection: effective.activeSelection,
      systemPrompt: ADVISOR_SYSTEM_PROMPT,
      requestText: request,
      kind: 'plan',
      signal,
      withEvidence: false,
    })

    if (signal?.aborted) return { ok: true }
    if (reviewed.interrupted || reviewed.unavailable || reviewed.text.length === 0) return { ok: true }
    // NEXT-1: a "minor" note never blocks the plan or the command; only
    // blocker/major (or an unparsed plain-text concern) does.
    if (reviewed.noConcerns || reviewed.severity === 'minor') {
      if (reviewed.noConcerns) {
        gate.planApprovedHash = hash
        gate.planHash = undefined
        gate.planDenies = 0
      }
      return { ok: true }
    }
    gate.planHash = hash
    // This refusal was paid for by the review above; a repeat of the same text
    // is refused again by the branch at the top without another call.
    gate.planDenies += 1
    const route = `${reviewed.provider ?? effective.activeSelection.provider} / ${reviewed.model ?? effective.activeSelection.model}`
    return {
      ok: false,
      reason: `[advisor plan review — ${route}]\n\n${clip(reviewed.text, 8_000)}\n\nRevise the plan to address the concrete gaps above, then call exit_plan_mode again.`,
    }
  }

  /**
   * Optionally pre-check one high-risk shell command.
   * @returns `{ ok: true }` to continue, or `{ ok: false, reason }` to refuse the call.
   */
  async function reviewRisk(agent, command, signal) {
    const effective = effectiveFor(agent)
    const rootId = effective.rootId ?? rootIdOfAgent(ctx, agent)
    const state = stateOf(rootId)
    if (!advisorAvailable(effective, state)) return { ok: true }
    const gate = gateState(state)
    const hash = digest(`${agent.session?.header?.cwd ?? ''}\u0000${command.trim()}`)
    // A command the advisor already cleared for this tree runs without a second
    // review; one refused repeatedly is let through so the user stays in control.
    if (gate.riskApproved.has(hash)) return { ok: true }
    const denied = gate.riskDenied.get(hash) ?? 0
    if (denied >= gateConfig.maxPreExecuteDenies) return { ok: true }

    const categories = highRiskCategories(command, gateConfig.highRiskCommandPatterns)
    const request = [
      '[pre-check of a high-risk command the main model is about to run]',
      ...(agent.session?.header?.cwd === undefined ? [] : [`Working directory: ${agent.session.header.cwd}`]),
      `Risk categories detected: ${categories.length === 0 ? 'custom pattern' : categories.join(', ')}`,
      '',
      '```sh',
      clip(command, 4_000),
      '```',
      '',
      RISK_CHECK_REQUEST,
    ].join('\n')

    const reviewed = await executeReview({
      agent,
      selection: effective.activeSelection,
      systemPrompt: ADVISOR_SYSTEM_PROMPT,
      requestText: request,
      kind: 'risk',
      signal,
      withEvidence: true,
    })

    if (signal?.aborted) return { ok: true }
    if (reviewed.interrupted || reviewed.unavailable || reviewed.text.length === 0) return { ok: true }
    if (reviewed.noConcerns || reviewed.severity === 'minor') {
      gate.riskApproved.add(hash)
      if (gate.riskApproved.size > 64) {
        const oldest = gate.riskApproved.values().next().value
        if (oldest !== undefined) gate.riskApproved.delete(oldest)
      }
      return { ok: true }
    }
    gate.riskDenied.set(hash, denied + 1)
    while (gate.riskDenied.size > 32) {
      const oldest = gate.riskDenied.keys().next().value
      if (oldest === undefined) break
      gate.riskDenied.delete(oldest)
    }
    const route = `${reviewed.provider ?? effective.activeSelection.provider} / ${reviewed.model ?? effective.activeSelection.model}`
    return {
      ok: false,
      reason: `[advisor risk pre-check — ${route}] The advisor flagged this command before it ran:\n\n${clip(reviewed.text, 8_000)}\n\nAddress the concern, or explain to the user why it is safe and let them decide.`,
    }
  }

  return { reviewPlan, reviewRisk, gateState }
}
