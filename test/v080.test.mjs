import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-v080-test-'))

const { apply } = await import('../index.js')
const { getLiveStatus, getTaskBudget, getTaskUsage, writeAdvisorPreference } = await import('../state.js')
const { normalizeReasoningEffortByKind, selectionForKind } = await import('../shared.js')

// ---------------------------------------------------------------------------
// Harness: one preset instance with a fully controllable mock llm.
// ---------------------------------------------------------------------------
function createHarness(config = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers }
  let script = null

  h.llm = {
    listProviders: () => [{ id: 'primary', name: 'Primary' }, { id: 'backup', name: 'Backup' }],
    listModels: async (provider) => [{ id: provider === 'backup' ? 'backup-model' : 'primary-model', name: 'M' }],
    resolveModelInfo: async (provider, model) => ({
      provider,
      id: model,
      name: model,
      context: { contextWindow: 32000 },
      inputModalities: ['text'],
      reasoning: { efforts: [{ id: 'low' }, { id: 'high' }], defaultEffort: 'high' },
    }),
    prepareCall: async (cfg) => {
      h.prepared.push(cfg)
      const handler = script
      if (handler === 'throw-prepare') throw new Error('prepare exploded')
      return {
        config: { ...cfg, reasoningEffort: cfg.reasoningEffort ?? 'high' },
        context: { contextWindow: 32000 },
        inputModalities: ['text'],
        stream: async function* (options) {
          h.lastStreamBody = options.messages[0].content[0].text
          h.lastStreamSystem = options.system
          if (handler === 'fail-stream') {
            yield { type: 'finish', reason: { kind: 'error', failure: { message: 'gateway down' } } }
            return
          }
          if (handler === 'throw-stream') throw new Error('stream exploded')
          if (typeof handler === 'function') {
            yield* handler(options, cfg)
            return
          }
          yield { type: 'text-delta', index: 0, text: h.nextText }
          yield { type: 'usage', usage: { inputTokens: 120, outputTokens: 30 } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  h.prepared = []
  h.nextText = 'NO_CONCERNS'
  h.setScript = (value) => { script = value }

  h.ctx = {
    tools: { register: (definition) => { toolCalls.set(definition.name, definition) } },
    get(name) {
      if (name === 'systemPrompt') return { section: () => () => {} }
      if (name === 'llm') return h.llm
      if (name === 'userQuestions') return { askTimed: async () => ({ answers: [{ id: 'advisor-model', selected: ['M · primary'], custom: undefined }] }) }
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
  apply(h.ctx, config)
  h.tool = (name) => toolCalls.get(name)
  h.on = (event) => handlers.get(event)?.[0]
  return h
}

function makeAgent(h, id, { messages } = {}) {
  const agent = {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd: '/tmp/advisor-v080' },
      deriveMessages: () => messages ?? [{ role: 'user', content: [{ type: 'text', text: 'Do the task.' }] }],
    },
  }
  return agent
}

const execFor = (agent) => ({ agent, callId: 'call-1', signal: new AbortController().signal })
const baseDecision = { kind: 'enter', startsRequestSeries: true, messages: [] }
// NEXT-11: routine periodic check-ins run in the background.
const settleBackground = async () => { await new Promise(resolve => setTimeout(resolve, 60)) }

// ===========================================================================
// FEAT-5: per-phase reasoning effort
// ===========================================================================

// normalizeReasoningEffortByKind: valid kinds kept, 'default'/null mean "omit",
// unknown kinds dropped, empty map -> undefined.
assert.deepEqual(normalizeReasoningEffortByKind({ periodic: 'low', final: 'default', stuck: null, bogus: 'high' }),
  { periodic: 'low', final: null, stuck: null })
assert.equal(normalizeReasoningEffortByKind({}), undefined)
assert.equal(normalizeReasoningEffortByKind(null), undefined)

// selectionForKind applies an allowed effort, omits it for null, and degrades
// to the base selection when the route does not offer it.
const info = { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }
const baseSel = { provider: 'p', model: 'm', reasoningEffort: 'high' }
assert.equal(selectionForKind(baseSel, 'periodic', { periodic: 'low' }, info).reasoningEffort, 'low')
assert.equal(selectionForKind(baseSel, 'periodic', { periodic: null }, info).reasoningEffort, undefined)
assert.equal(selectionForKind(baseSel, 'periodic', { periodic: 'ultra' }, info).reasoningEffort, 'high')
assert.equal(selectionForKind(baseSel, 'periodic', { final: 'low' }, info).reasoningEffort, 'high')

// Proactive periodic review uses the phase effort; a stuck review uses its own.
{
  const h = createHarness({
    intervention: 'proactive',
    reviewEverySteps: 1,
    reasoningEffortByKind: { periodic: 'low', stuck: 'high' },
    provider: 'primary',
    model: 'primary-model',
  })
  const agent = makeAgent(h, 's-effort')
  h.nextText = 'NO_CONCERNS'
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  h.prepared.length = 0
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await settleBackground()
  assert.equal(h.prepared.length, 1)
  assert.equal(h.prepared[0].reasoningEffort, 'low', 'periodic review uses the lower phase effort')
  assert.equal(getLiveStatus('s-effort').kind, 'periodic')

  // Two consecutive failures -> stuck kind -> its own effort.
  h.prepared.length = 0
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: true }))
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: true }))
  await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(h.prepared.length, 1)
  assert.equal(h.prepared[0].reasoningEffort, 'high', 'a stuck review uses its own phase effort')
  assert.equal(getLiveStatus('s-effort').kind, 'stuck', 'the live status distinguishes a stuck check from a periodic one')
}

// An effort the route does not offer must not break the review.
{
  const h = createHarness({
    intervention: 'proactive',
    reviewEverySteps: 1,
    reasoningEffortByKind: { periodic: 'ultra' },
    provider: 'primary',
    model: 'primary-model',
  })
  const agent = makeAgent(h, 's-effort-bad')
  h.nextText = 'NO_CONCERNS'
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  h.prepared.length = 0
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await settleBackground()
  assert.equal(h.prepared.length, 1)
  assert.equal(h.prepared[0].reasoningEffort, undefined, 'an unsupported effort degrades to the model default')
  assert.equal(getLiveStatus('s-effort-bad').status, 'no_concerns')
}

// ===========================================================================
// FEAT-3: fallback advisor route
// ===========================================================================

// Primary fails with no text -> the backup route answers, and the result names
// the route that actually answered. No failure is charged against the breaker.
{
  const h = createHarness({
    provider: 'primary',
    model: 'primary-model',
    fallback: { provider: 'backup', model: 'backup-model' },
  })
  const agent = makeAgent(h, 's-fallback')
  let primaryFails = true
  h.llm.prepareCall = async (cfg) => {
    h.prepared.push(cfg)
    const isPrimary = cfg.provider === 'primary'
    return {
      config: cfg,
      context: { contextWindow: 32000 },
      inputModalities: ['text'],
      stream: async function* (options) {
        h.lastStreamBody = options.messages[0].content[0].text
        if (isPrimary && primaryFails) {
          yield { type: 'finish', reason: { kind: 'error', failure: { message: 'gateway down' } } }
          return
        }
        yield { type: 'text-delta', index: 0, text: 'Backup advice.' }
        yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
  }
  h.nextText = 'Backup advice.'
  const reviewed = await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(reviewed.provider, 'backup', 'the result reports the route that answered')
  assert.equal(reviewed.model, 'backup-model')
  assert.equal(reviewed.fallback, true)
  assert.match(reviewed.note ?? '', /backup route/)
  assert.match(reviewed.advice, /Backup advice/)
  const live = getLiveStatus('s-fallback')
  assert.equal(live.provider, 'backup')
  assert.equal(live.fallback, true)
  assert.equal(h.prepared.filter(c => c.provider === 'primary').length, 1, 'primary was tried once')
  assert.equal(h.prepared.filter(c => c.provider === 'backup').length, 1, 'backup was tried once')

  // After two consecutive primary failures the rest of the turn starts on the
  // backup route directly.
  primaryFails = true
  await h.tool('consult_advisor').execute({ question: 'Second' }, execFor(agent))
  h.prepared.length = 0
  primaryFails = true
  await h.tool('consult_advisor').execute({ question: 'Third' }, execFor(agent))
  assert.equal(h.prepared[0].provider, 'backup', 'a tripped primary is skipped for the rest of the turn')
  assert.equal(h.prepared.length, 1, 'only the backup was called')
}

// Interruptions never trigger the backup route.
{
  const h = createHarness({
    provider: 'primary',
    model: 'primary-model',
    fallback: { provider: 'backup', model: 'backup-model' },
  })
  const agent = makeAgent(h, 's-fallback-interrupt')
  h.llm.prepareCall = async (cfg) => {
    h.prepared.push(cfg)
    return {
      config: cfg,
      context: { contextWindow: 32000 },
      inputModalities: ['text'],
      stream: async function* (options) {
        await new Promise((resolve) => {
          if (options.signal.aborted) resolve()
          else options.signal.addEventListener('abort', resolve, { once: true })
        })
        yield { type: 'finish', reason: { kind: 'aborted' } }
      },
    }
  }
  const pending = h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  await new Promise(resolve => setTimeout(resolve, 10))
  await h.on('agent/inbox/inserted')({ agent, message: { role: 'user', source: { kind: 'user' } } })
  const reviewed = await pending
  assert.equal(reviewed.interrupted, true)
  assert.equal(h.prepared.filter(c => c.provider === 'backup').length, 0, 'an interrupted review does not fail over')
}

// Both routes failing is one unavailable outcome that spends no quota.
{
  const h = createHarness({
    provider: 'primary',
    model: 'primary-model',
    fallback: { provider: 'backup', model: 'backup-model' },
  })
  const agent = makeAgent(h, 's-fallback-both')
  h.llm.prepareCall = async (cfg) => {
    h.prepared.push(cfg)
    return {
      config: cfg,
      context: { contextWindow: 32000 },
      inputModalities: ['text'],
      stream: async function* () {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'all down' } } }
      },
    }
  }
  const reviewed = await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(reviewed.unavailable, true)
  assert.equal(h.prepared.filter(c => c.provider === 'primary').length, 1)
  assert.equal(h.prepared.filter(c => c.provider === 'backup').length, 1)
  assert.equal(getTaskUsage('s-fallback-both').unavailable, 2, 'both failed attempts are counted as unavailable calls')
}

// An identical fallback route is never retried.
{
  const h = createHarness({
    provider: 'primary',
    model: 'primary-model',
    fallback: { provider: 'primary', model: 'primary-model' },
  })
  const agent = makeAgent(h, 's-fallback-same')
  h.llm.prepareCall = async (cfg) => {
    h.prepared.push(cfg)
    return {
      config: cfg,
      context: { contextWindow: 32000 },
      inputModalities: ['text'],
      stream: async function* () {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'down' } } }
      },
    }
  }
  const reviewed = await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(reviewed.unavailable, true)
  assert.equal(h.prepared.length, 1, 'a fallback identical to the primary is skipped')
}

// ===========================================================================
// FEAT-4: token budgets
// ===========================================================================

// maxInputTokensPerCall caps the assembled body below what the window allows.
{
  const bigMessages = []
  for (let i = 0; i < 60; i += 1) {
    bigMessages.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: [{ type: 'text', text: `message ${i}: ${'x'.repeat(1500)}` }] })
  }
  const hDefault = createHarness({ provider: 'primary', model: 'primary-model' })
  const a1 = makeAgent(hDefault, 's-budget-free', { messages: bigMessages })
  await hDefault.tool('consult_advisor').execute({ question: 'Check' }, execFor(a1))
  const defaultLength = hDefault.lastStreamBody.length

  const hCapped = createHarness({ provider: 'primary', model: 'primary-model', maxInputTokensPerCall: 4000 })
  const a2 = makeAgent(hCapped, 's-budget-cap', { messages: bigMessages })
  await hCapped.tool('consult_advisor').execute({ question: 'Check' }, execFor(a2))
  const cappedLength = hCapped.lastStreamBody.length
  assert.ok(cappedLength < defaultLength, `the capped call sends less (${cappedLength} < ${defaultLength})`)
  assert.ok(cappedLength < 4_000 * 4, 'the capped body stays within the token cap estimate')
}

// maxTaskTokens pauses automatic reviews after the ledger crosses the cap,
// announces the pause once, and refuses explicit consultations.
{
  const h = createHarness({
    provider: 'primary',
    model: 'primary-model',
    intervention: 'hybrid',
    reviewEverySteps: 1,
    maxTaskTokens: 100,
  })
  const agent = makeAgent(h, 's-task-budget')
  h.nextText = 'Looks fine.'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(getTaskBudget('s-task-budget')?.paused, true, 'the budget pause is published')
  assert.equal(getTaskBudget('s-task-budget').limit, 100)

  await assert.rejects(
    () => h.tool('consult_advisor').execute({ question: 'Again' }, execFor(agent)),
    /advisor token budget/,
  )

  // The automatic check-in is skipped and the model is told once.
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  h.prepared.length = 0
  const d1 = await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(h.prepared.length, 0, 'no automatic review once the budget is reached')
  assert.equal(d1.messages.length, 1)
  assert.match(d1.messages[0].content[0].text, /token budget/i)
  const d2 = await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(d2.messages.length, 0, 'the budget notice is sent only once')
}

console.log('advisor-mode v0.8.0 kernel tests passed')

// ---------------------------------------------------------------------------
// Review-round regressions (agy review round 1)
// ---------------------------------------------------------------------------

// A. effortIds must tolerate an undescribable route, and a configured phase
// effort must not crash a review when resolveModelInfo fails.
{
  const { effortIds } = await import('../shared.js')
  assert.deepEqual(effortIds(undefined), [], 'a missing route description degrades to no efforts')
  assert.deepEqual(effortIds({}), [])
  assert.equal(
    selectionForKind({ provider: 'p', model: 'm', reasoningEffort: 'high' }, 'periodic', { periodic: 'low' }, undefined).reasoningEffort,
    'low',
    'without route metadata an override is applied as configured',
  )
}
{
  const h = createHarness({
    provider: 'primary',
    model: 'primary-model',
    intervention: 'proactive',
    reviewEverySteps: 1,
    reasoningEffortByKind: { periodic: 'low' },
  })
  h.llm.resolveModelInfo = async () => { throw new Error('llm offline') }
  const agent = makeAgent(h, 's-effort-offline')
  h.nextText = 'NO_CONCERNS'
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  const decision = await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await settleBackground()
  assert.equal(h.prepared.length, 1, 'the review still ran')
  assert.equal(decision.messages.length, 0, 'a quiet verdict stays silent')
  assert.equal(getLiveStatus('s-effort-offline').status, 'no_concerns', 'the live status settles instead of staying "running"')
}

// B. Cancelling while the route metadata is still being resolved must not reach
// the provider at all (no prepareCall, no fallback, no counter settlement).
{
  const h = createHarness({
    provider: 'primary',
    model: 'primary-model',
    fallback: { provider: 'backup', model: 'backup-model' },
  })
  const agent = makeAgent(h, 's-cancel-early')
  let release
  h.llm.resolveModelInfo = () => new Promise((resolve) => { release = () => resolve({ context: { contextWindow: 32000 } }) })
  h.llm.prepareCall = async (cfg) => { h.prepared.push(cfg); throw new Error('must not be called') }
  const pending = h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  await new Promise(resolve => setTimeout(resolve, 10))
  // Cancel while describeRoute is in flight: the review-level controller aborts,
  // and the 2s route-info bound is not what ends this review.
  const { getRuntimeControls } = await import('../state.js')
  getRuntimeControls().cancelReview('s-cancel-early')
  release?.()
  const reviewed = await pending
  assert.equal(reviewed.interrupted, true)
  assert.match(reviewed.advice, /cancelled by the user/)
  assert.equal(h.prepared.length, 0, 'a cancelled review never reaches the provider')
  assert.equal(getLiveStatus('s-cancel-early').status, 'cancelled')
  assert.equal(getTaskUsage('s-cancel-early'), undefined, 'nothing was charged for a cancelled review')
}

// C. A task token budget is announced once per task, across later turns.
{
  const h = createHarness({
    provider: 'primary',
    model: 'primary-model',
    intervention: 'hybrid',
    reviewEverySteps: 1,
    maxTaskTokens: 100,
  })
  const agent = makeAgent(h, 's-budget-turns')
  h.nextText = 'Looks fine.'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(getTaskBudget('s-budget-turns')?.paused, true)

  const firstStep = await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(firstStep.messages.length, 1, 'the pause is announced once')
  // A later turn does not repeat the notice.
  await h.on('agent/inbox/inserted')({ agent, message: { role: 'user', source: { kind: 'user' } } })
  const secondStep = await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(secondStep.messages.length, 0, 'a new user message does not re-announce the task budget')
  const turnStopping = h.on('agent/turn-stopping')
  await turnStopping({ agent, turn: 2, signal: execFor(agent).signal })
  assert.equal(agent.steered.length, 0, 'turn-stopping does not steer a duplicate budget notice')
}

// D. A cancelled pre-execute gate cancels the call instead of allowing it.
{
  const h = createHarness({ provider: 'primary', model: 'primary-model', reviewHighRiskCommands: true })
  const agent = makeAgent(h, 's-gate-cancel')
  h.nextText = 'NO_CONCERNS'
  const controller = new AbortController()
  const preExecute = h.on('tools/pre-execute')
  h.llm.resolveModelInfo = async (provider, model) => {
    controller.abort()
    return { provider, id: model, context: { contextWindow: 32000 }, reasoning: { efforts: [{ id: 'low' }] } }
  }
  const verdict = await preExecute({
    name: 'bash',
    arguments: { command: 'git push origin main' },
    agent,
    signal: controller.signal,
  }, async () => ({ kind: 'allow' }))
  assert.equal(verdict.kind, 'cancel', 'an aborted gate review cancels the tool call')
}

// E. The pre-execute gate also reads `execution.args`, not only `arguments`.
{
  const h = createHarness({ provider: 'primary', model: 'primary-model' })
  const agent = makeAgent(h, 's-plan-args')
  h.nextText = 'A real concern.'
  const preExecute = h.on('tools/pre-execute')
  const verdict = await preExecute({
    name: 'exit_plan_mode',
    args: { plan: '# Plan\n\nFrom the args property.' },
    agent,
    signal: new AbortController().signal,
  }, async () => ({ kind: 'allow' }))
  assert.equal(verdict.kind, 'deny', 'the plan is read from either argument property')
  // `lastBody` is only recorded by the scripted-function stream; this harness
  // uses the default stream, so assert through the live status instead.
  assert.equal(getLiveStatus('s-plan-args').kind, 'plan')
  assert.equal(getLiveStatus('s-plan-args').status, 'advice')
}
