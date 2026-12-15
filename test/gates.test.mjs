import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-gates-test-'))

const { apply } = await import('../index.js')
const { highRiskCategories, normalizeGateConfig } = await import('../gates.js')
const { getLiveStatus } = await import('../state.js')

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------
function createHarness(config = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers, plan: 'NO_CONCERNS', answers: [] }

  h.llm = {
    listProviders: () => [{ id: 'primary', name: 'Primary' }],
    listModels: async () => [{ id: 'model', name: 'Model' }],
    resolveModelInfo: async (provider, model) => ({
      provider,
      id: model,
      context: { contextWindow: 32000 },
      inputModalities: ['text'],
      reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] },
    }),
    prepareCall: async (cfg) => {
      h.calls = (h.calls ?? 0) + 1
      return {
        config: cfg,
        context: { contextWindow: 32000 },
        inputModalities: ['text'],
        stream: async function* (options) {
          h.lastBody = options.messages[0].content[0].text
          const scripted = h.script
          const text = scripted === undefined ? h.plan : scripted
          if (text === undefined) {
            yield { type: 'finish', reason: { kind: 'error', failure: { message: 'no plan' } } }
            return
          }
          yield { type: 'text-delta', index: 0, text }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }

  h.ctx = {
    tools: { register: (definition) => { toolCalls.set(definition.name, definition) } },
    get(name) {
      if (name === 'systemPrompt') return { section: () => () => {} }
      if (name === 'llm') return h.llm
      return undefined
    },
    effect(fn) { fn(); return () => {} },
    inject(deps, fn) { if (deps.includes('tools')) fn(h.ctx) },
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, [])
      handlers.get(event).push(fn)
      return () => {}
    },
  }
  apply(h.ctx, { provider: 'primary', model: 'model', ...config })
  h.preExecute = handlers.get('tools/pre-execute')?.[0]
  h.tool = (name) => toolCalls.get(name)
  return h
}

function makeAgent(id, messages) {
  return {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd: '/tmp/advisor-gates' },
      deriveMessages: () => messages ?? [{ role: 'user', content: [{ type: 'text', text: 'Add the feature.' }] }],
    },
  }
}

const allow = async () => ({ kind: 'allow' })
const planCall = (plan, agent) => ({ name: 'exit_plan_mode', arguments: { plan }, agent, signal: new AbortController().signal })
const shellCall = (command, agent) => ({ name: 'bash', arguments: { command }, agent, signal: new AbortController().signal })

// ---------------------------------------------------------------------------
// normalizeGateConfig / highRiskCategories
// ---------------------------------------------------------------------------
assert.deepEqual(normalizeGateConfig({}), {
  reviewPlanBeforeExit: true,
  reviewHighRiskCommands: false,
  highRiskCommandPatterns: [],
  maxPreExecuteDenies: 2,
})
assert.equal(normalizeGateConfig({ reviewPlanBeforeExit: false }).reviewPlanBeforeExit, false)
assert.equal(normalizeGateConfig({ maxPreExecuteDenies: 99 }).maxPreExecuteDenies, 5)
assert.equal(normalizeGateConfig({ maxPreExecuteDenies: 0 }).maxPreExecuteDenies, 1)
assert.equal(normalizeGateConfig({ reviewHighRiskCommands: 'yes' }).reviewHighRiskCommands, false)

assert.deepEqual(highRiskCategories('git push origin main'), ['git-push'])
assert.deepEqual(highRiskCategories('git reset --hard HEAD~3'), ['git-history-rewrite'])
assert.deepEqual(highRiskCategories('rm -rf /'), ['destructive-shell'])
assert.deepEqual(highRiskCategories('npm publish --access public'), ['publish'])
assert.deepEqual(highRiskCategories('npx prisma migrate deploy'), ['migration'])
assert.deepEqual(highRiskCategories('DROP TABLE users;'), ['sql-destructive'])
assert.deepEqual(highRiskCategories('terraform apply -auto-approve'), ['infrastructure'])
assert.deepEqual(highRiskCategories('npm test'), [], 'ordinary commands are not high risk')
assert.deepEqual(highRiskCategories('ls -la && git status'), [])
assert.deepEqual(highRiskCategories('deploy-to-prod.sh', ['deploy-to-prod']), ['custom'])

// ---------------------------------------------------------------------------
// Plan gate
// ---------------------------------------------------------------------------
{
  const h = createHarness()
  const agent = makeAgent('s-plan-clean')
  assert.equal(typeof h.preExecute, 'function', 'the plan gate registers a pre-execute hook')

  // A clean review lets the plan through to the user.
  h.plan = 'NO_CONCERNS'
  const passFirst = await h.preExecute(planCall('# Plan\n\nDo the thing.', agent), allow)
  assert.equal(passFirst.kind, 'allow')
  assert.match(h.lastBody, /<plan>/, 'the plan itself is included in the review request')
  assert.match(h.lastBody, /# Plan/)
  assert.match(h.lastBody, /NO_CONCERNS/, 'the trailing request asks for the machine-readable quiet token')
  assert.equal(getLiveStatus('s-plan-clean').kind, 'plan', 'the live status reports a plan review')

  // The second presentation of the same plan is not re-reviewed.
  const callsBefore = h.calls
  const passAgain = await h.preExecute(planCall('# Plan\n\nDo the thing.', agent), allow)
  assert.equal(passAgain.kind, 'allow')
  assert.equal(h.calls, callsBefore, 'an approved plan is remembered, not re-reviewed')

  // A plan with real concerns is refused with the advisor's feedback.
  h.plan = '**Requirement check** — the migration is missing a rollback.'
  const denied = await h.preExecute(planCall('# Plan\n\nChange the schema.', agent), allow)
  assert.equal(denied.kind, 'deny')
  assert.match(denied.reason, /missing a rollback/)
  assert.match(denied.reason, /exit_plan_mode again/)
  assert.equal(getLiveStatus('s-plan-clean').status, 'advice')

  // A revised plan is reviewed on its own merits: the deny budget counts the
  // refusals of the round, not the text of one plan.
  h.plan = 'NO_CONCERNS'
  const revised = await h.preExecute(planCall('# Plan\n\nChange the schema, with a rollback step.', agent), allow)
  assert.equal(revised.kind, 'allow')
  assert.match(h.lastBody, /rollback step/)

  // A refused plan resubmitted unchanged is refused without paying again.
  h.plan = '**Requirement check** — still no rollback.'
  const deniedAgain = await h.preExecute(planCall('# Plan\n\nAnother schema change.', agent), allow)
  assert.equal(deniedAgain.kind, 'deny')
  const callsAfterDeny = h.calls
  const repeated = await h.preExecute(planCall('# Plan\n\nAnother schema change.', agent), allow)
  assert.equal(repeated.kind, 'deny')
  assert.equal(h.calls, callsAfterDeny, 'an unchanged resubmission costs no advisor call')
  assert.match(repeated.reason, /submitted unchanged/)

  // Once the deny budget is spent (including across revised plans) the plan goes
  // to the user anyway, so the gate can never loop forever.
  const escalated = await h.preExecute(planCall('# Plan\n\nYet another schema change.', agent), allow)
  assert.equal(escalated.kind, 'allow', 'the gate stops after maxPreExecuteDenies')
}

// Upstream deny/cancel/ask decisions are preserved untouched.
{
  const h = createHarness()
  const agent = makeAgent('s-plan-upstream')
  const denied = await h.preExecute(planCall('# Plan', makeAgent('s-plan-upstream')), async () => ({ kind: 'deny', reason: 'blocked by policy' }))
  assert.deepEqual(denied, { kind: 'deny', reason: 'blocked by policy' }, 'an upstream deny is not overridden')
  const ask = await h.preExecute(planCall('# Plan', makeAgent('s-plan-upstream')), async () => ({ kind: 'ask', reason: 'needs approval' }))
  assert.deepEqual(ask, { kind: 'ask', reason: 'needs approval' }, 'an upstream ask survives an advisor allow')
}

// Advisor failures fail open.
{
  const h = createHarness()
  const agent = makeAgent('s-plan-fail')
  h.plan = undefined // the streamed answer carries no text -> unavailable
  const verdict = await h.preExecute(planCall('# Plan', agent), allow)
  assert.equal(verdict.kind, 'allow', 'an advisor failure must never block the plan review')
}

// An aborted signal cancels instead of denying.
{
  const h = createHarness()
  const agent = makeAgent('s-plan-abort')
  const controller = new AbortController()
  controller.abort()
  const verdict = await h.preExecute({ ...planCall('# Plan', agent), signal: controller.signal }, allow)
  assert.equal(verdict.kind, 'cancel')
}

// The gate is off when configured off, and a subagent never triggers it.
{
  const h = createHarness({ reviewPlanBeforeExit: false })
  const agent = makeAgent('s-plan-off')
  h.plan = 'There is a problem.'
  const verdict = await h.preExecute(planCall('# Plan', agent), allow)
  assert.equal(verdict.kind, 'allow')
  assert.equal(h.calls ?? 0, 0, 'no review is spent when the gate is disabled')
}
{
  const h = createHarness()
  const sub = makeAgent('s-plan-sub')
  sub.session.header.parentSession = 's-plan-parent'
  h.plan = 'There is a problem.'
  const verdict = await h.preExecute(planCall('# Plan', sub), allow)
  // A subagent has no advisor route of its own: the gate stays quiet and the
  // subagent's parent keeps the decision.
  assert.equal(verdict.kind, 'allow')
}

// ---------------------------------------------------------------------------
// High-risk shell gate
// ---------------------------------------------------------------------------
{
  // Off by default: an ordinary `git push` runs with no review.
  const h = createHarness()
  const agent = makeAgent('s-risk-off')
  const verdict = await h.preExecute(shellCall('git push origin main', agent), allow)
  assert.equal(verdict.kind, 'allow')
  assert.equal(h.calls ?? 0, 0, 'the risk gate is off unless enabled')
}
{
  const h = createHarness({ reviewHighRiskCommands: true })
  const agent = makeAgent('s-risk-on')
  h.script = 'NO_CONCERNS'
  const verdict = await h.preExecute(shellCall('git push origin main', agent), allow)
  assert.equal(verdict.kind, 'allow')
  assert.match(h.lastBody, /pre-check of a high-risk command/)
  assert.match(h.lastBody, /git push origin main/)
  assert.match(h.lastBody, /git-push/, 'the detected category is stated')
  assert.equal(getLiveStatus('s-risk-on').kind, 'risk')

  // The cleared command is remembered for this tree.
  const callsBefore = h.calls
  const again = await h.preExecute(shellCall('git push origin main', agent), allow)
  assert.equal(again.kind, 'allow')
  assert.equal(h.calls, callsBefore, 'an approved command is not re-reviewed')

  // A command with concerns is denied and stays denied within the budget.
  h.script = 'This force-pushes over the user\'s branch.'
  const denied = await h.preExecute(shellCall('git push --force origin main', agent), allow)
  assert.equal(denied.kind, 'deny')
  assert.match(denied.reason, /force-pushes over/)

  // An ordinary command spends nothing.
  const callsAfter = h.calls
  const ordinary = await h.preExecute(shellCall('npm test', agent), allow)
  assert.equal(ordinary.kind, 'allow')
  assert.equal(h.calls, callsAfter, 'a non-hazardous command is not reviewed')

  // A command that matches no built-in shape is not reviewed even when the
  // gate is on; only a user-configured pattern makes it high risk.
  const unknown = await h.preExecute(shellCall('./scripts/deploy-to-prod.sh', agent), allow)
  assert.equal(unknown.kind, 'allow')
  assert.doesNotMatch(h.lastBody, /deploy-to-prod\.sh/)
}
{
  // The custom pattern list is what makes an unusual command high risk.
  const h = createHarness({ reviewHighRiskCommands: true, highRiskCommandPatterns: ['deploy-to-prod'] })
  const agent = makeAgent('s-risk-custom')
  h.script = 'NO_CONCERNS'
  const verdict = await h.preExecute(shellCall('./scripts/deploy-to-prod.sh', agent), allow)
  assert.equal(verdict.kind, 'allow')
  assert.match(h.lastBody, /deploy-to-prod\.sh/)
}

// A new user message resets both gates.
{
  const h = createHarness({ reviewHighRiskCommands: true })
  const agent = makeAgent('s-gates-reset')
  h.script = 'Something is wrong.'
  const first = await h.preExecute(planCall('# Plan A', agent), allow)
  assert.equal(first.kind, 'deny')
  const inbox = h.handlers.get('agent/inbox/inserted')[0]
  inbox({ agent, message: { role: 'user', source: { kind: 'user' } } })
  h.script = 'Something is still wrong.'
  const afterMessage = await h.preExecute(planCall('# Plan A', agent), allow)
  assert.equal(afterMessage.kind, 'deny', 'the deny count resets, so the plan is reviewed again rather than escalated')
}


// ---------------------------------------------------------------------------
// Review-round regressions
// ---------------------------------------------------------------------------

// A gate never spends a consultation past the task quota: the plan goes to the
// user instead of triggering another review.
{
  const h = createHarness({ maxConsultations: 1 })
  const agent = makeAgent('s-gate-quota')
  h.plan = 'NO_CONCERNS'
  await h.tool('consult_advisor').execute({ question: 'Check' }, { agent, callId: 'c', signal: new AbortController().signal })
  assert.equal(getLiveStatus('s-gate-quota').status, 'advice', 'the one allowed consultation was used')
  const callsBefore = h.calls
  const verdict = await h.preExecute(planCall('# Plan\n\nAfter quota.', agent), allow)
  assert.equal(verdict.kind, 'allow', 'no quota left: the plan is not blocked')
  assert.equal(h.calls, callsBefore, 'no extra advisor call past the quota')
}

// A model that keeps revising the plan is still stopped by the deny budget:
// each refusal counts, revised or not.
{
  const h = createHarness({ maxPreExecuteDenies: 2 })
  const agent = makeAgent('s-gate-revise-loop')
  h.plan = 'Missing tests.'
  const first = await h.preExecute(planCall('# Plan\n\nVersion 1.', agent), allow)
  assert.equal(first.kind, 'deny')
  const second = await h.preExecute(planCall('# Plan\n\nVersion 2.', agent), allow)
  assert.equal(second.kind, 'deny', 'a revised plan is still reviewed while under budget')
  const callsBefore = h.calls
  const third = await h.preExecute(planCall('# Plan\n\nVersion 3.', agent), allow)
  assert.equal(third.kind, 'allow', 'after maxPreExecuteDenies every plan reaches the user')
  assert.equal(h.calls, callsBefore, 'escalation spends no advisor call')
}

// The tool arguments are also read from `execution.args`.
{
  const h = createHarness()
  const agent = makeAgent('s-gate-args-prop')
  h.plan = 'Something to flag.'
  const verdict = await h.preExecute({
    name: 'exit_plan_mode',
    args: { plan: '# Plan\n\nFrom args.' },
    agent,
    signal: new AbortController().signal,
  }, allow)
  assert.equal(verdict.kind, 'deny')
  assert.match(h.lastBody, /From args\./)
}

// Aborting the signal while the gate is reviewing the plan cancels the call.
{
  const h = createHarness()
  const agent = makeAgent('s-gate-abort-plan')
  const controller = new AbortController()
  controller.abort()
  const verdict = await h.preExecute({ ...planCall('# Plan', agent), signal: controller.signal }, allow)
  assert.equal(verdict.kind, 'cancel')
}

console.log('advisor-mode gate tests passed')
