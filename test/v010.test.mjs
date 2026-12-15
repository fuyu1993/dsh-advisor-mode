import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-v010-test-'))

const { apply } = await import('../index.js')
const {
  getLiveStatus,
  getTaskBudget,
  getTaskInterval,
  getTaskReviews,
  getTaskUsage,
  getRuntimeControls,
  emptyUsage,
  recordAdvisorUsage,
  usageLine,
} = await import('../state.js')
const { normalizeModelPricing, lookupModelPrice, estimateCallCostUsd, formatCostUsd, roundMicro } = await import('../pricing.js')
const { shouldEarlyStopNoConcerns, buildStreamConfig } = await import('../runner.js')
const { createFeedbackUserMessage } = await import('../prompts.js')
const { dismissChecksForRound, adoptionSummary } = await import('../verdict.js')

const wait = (ms = 60) => new Promise(resolve => setTimeout(resolve, ms))

// ---------------------------------------------------------------------------
// Harness: a preset runtime with a fully controllable mock llm.
// ---------------------------------------------------------------------------
function createHarness(config = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers, calls: 0, bodies: [], prepared: [] }
  h.answer = 'NO_CONCERNS'
  h.script = null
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
      return {
        config: { ...cfg, reasoningEffort: cfg.reasoningEffort ?? 'high' },
        context: { contextWindow: 32000 },
        inputModalities: ['text'],
        stream: async function* (options) {
          h.calls += 1
          h.bodies.push(options.messages[0].content[0].text)
          h.lastStreamBody = options.messages[0].content[0].text
          h.lastStreamOptions = options
          if (typeof h.script === 'function') {
            yield* h.script(options, cfg, h)
            return
          }
          yield { type: 'text-delta', index: 0, text: h.answer }
          yield { type: 'usage', usage: { inputTokens: 120, outputTokens: 30 } }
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
  h.emit = (event, payload) => { for (const fn of handlers.get(event) ?? []) fn(payload) }
  return h
}

function makeAgent(h, id, { followup = true, cwd = '/tmp/advisor-v010' } = {}) {
  const agent = {
    id,
    steered: [],
    followed: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'Do the task.' }] }],
    },
  }
  if (followup) agent.followup = function (msg) { this.followed.push(msg) }
  for (const listener of h.handlers.get('agent/created') ?? []) listener({ agent })
  return agent
}

const execFor = (agent) => ({ agent, callId: 'call-1', signal: new AbortController().signal })
const baseDecision = { kind: 'enter', startsRequestSeries: true, messages: [] }
const selectProactive = (h, agent, extra = {}) => h.tool('advisor_select').execute({
  intervention: 'proactive', reviewEverySteps: 1, scope: 'session', provider: 'primary', model: 'primary-model', ...extra,
}, execFor(agent))

// ===========================================================================
// NEXT-12: NO_CONCERNS early stop & periodic max output tokens
// ===========================================================================
{
  // Pure boundary checks: only a complete standalone token stops the stream.
  assert.equal(shouldEarlyStopNoConcerns('NO_CONCERNS\n'), true)
  assert.equal(shouldEarlyStopNoConcerns('  no_concerns.  \n'), true)
  assert.equal(shouldEarlyStopNoConcerns('NO_CONCERNS  '), true)
  assert.equal(shouldEarlyStopNoConcerns('NO_CONC'), false, 'a partial token never stops')
  assert.equal(shouldEarlyStopNoConcerns('NO_CONCERNS'), false, 'a bare token without trailing space waits for finish')
  assert.equal(shouldEarlyStopNoConcerns('NO_CONCERNS '), false, 'a single space may continue as "NO_CONCERNS but ..."')
  assert.equal(shouldEarlyStopNoConcerns('NO_CONCERNS but the retry loops'), false)
  assert.equal(shouldEarlyStopNoConcerns('NO_CONCERNS_FOUND'), false)
  assert.equal(shouldEarlyStopNoConcerns('Here: NO_CONCERNS\n'), false)
  // Dispatched stream options preserve the prepared reasoning effort and never
  // raise a cap the route already imposed.
  assert.deepEqual(buildStreamConfig({ provider: 'p', model: 'm', maxTokens: 600, reasoningEffort: 'low' }, 600), { provider: 'p', model: 'm', maxTokens: 600, reasoningEffort: 'low' })
  assert.deepEqual(buildStreamConfig({ provider: 'p', model: 'm', maxTokens: 4096, reasoningEffort: 'low' }, 600), { provider: 'p', model: 'm', maxTokens: 600, reasoningEffort: 'low' })
  assert.deepEqual(buildStreamConfig({ provider: 'p', model: 'm', maxTokens: 100 }, 600), { provider: 'p', model: 'm', maxTokens: 100 })
  assert.deepEqual(buildStreamConfig({ provider: 'p', model: 'm', reasoningEffort: 'high' }, 600), { provider: 'p', model: 'm', reasoningEffort: 'high', maxTokens: 600 })
  assert.deepEqual(buildStreamConfig({ provider: 'p', model: 'm', maxTokens: 16384 }, undefined), { provider: 'p', model: 'm', maxTokens: 16384 })
}

{
  // Periodic review: request carries the 600-token cap and early stop aborts
  // after the bare token. No failure banner, no fake advice.
  const h = createHarness({ provider: 'primary', model: 'primary-model' })
  const agent = makeAgent(h, 's-early')
  await h.on('agent/created')({ agent })
  // Establish the anchored requirements first: while the list still needs an
  // extraction block periodic early stop stays off (the advisor appends it
  // after the token).
  h.answer = 'Initial review.\n<requirements>[{"id":"R1","text":"Do the task","quote":"Do the task","status":"open"}]</requirements>'
  await h.tool('consult_advisor').execute({ question: 'Kick off' }, execFor(agent))
  await selectProactive(h, agent)
  h.script = async function* (options) {
    yield { type: 'reasoning-delta', index: 0, text: 'Let me think about the state...' }
    yield { type: 'text-delta', index: 0, text: 'NO_CONCERNS\n' }
    // Anything after this delta would be padding after a complete verdict.
    yield { type: 'text-delta', index: 0, text: 'And more padding...' }
    yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 12 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const preparedBefore = h.prepared.length
  const callsBeforePeriodic = getTaskUsage('s-early').calls
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(h.prepared.length, preparedBefore + 1)
  assert.equal(h.prepared.at(-1).maxTokens, 600, 'periodic requests carry the small output cap')
  assert.equal(h.lastStreamOptions.maxTokens, 600, 'the cap reaches the stream config')
  const live = getLiveStatus('s-early')
  assert.equal(live.status, 'no_concerns', 'early stop is a clean verdict, not a truncation or failure')
  assert.equal(live.kind, 'periodic')
  assert.equal(getTaskReviews('s-early').recent.at(-1).noConcerns, true)
  assert.equal(getTaskReviews('s-early').recent.at(-1).durationMs !== undefined, true)
  await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(getTaskUsage('s-early').calls, callsBeforePeriodic + 1, 'a clean periodic review charges exactly one call')
}

{
  // Non-periodic reviews do not get the small cap, and periodicMaxOutputTokens
  // can be disabled or clamped.
  const h = createHarness({ provider: 'primary', model: 'primary-model', periodicMaxOutputTokens: 99999 })
  const agent = makeAgent(h, 's-cap')
  await h.on('agent/created')({ agent })
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(h.prepared[0].maxTokens, undefined, 'consult has no periodic output cap')
  await selectProactive(h, agent)
  h.answer = 'Real advice to consider.'
  const preparedBefore = h.prepared.length
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(h.prepared.length, preparedBefore + 1, 'the periodic review started in the background')
  assert.equal(h.prepared.at(-1).maxTokens, 4096, 'periodicMaxOutputTokens is clamped to 4096')

  const h2 = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1, periodicMaxOutputTokens: false, earlyStopOnNoConcerns: false })
  const agent2 = makeAgent(h2, 's-cap-off')
  await h2.on('agent/created')({ agent: agent2 })
  h2.script = async function* () {
    yield { type: 'text-delta', index: 0, text: 'NO_CONCERNS' }
    yield { type: 'text-delta', index: 0, text: ' (finished early)' }
    yield { type: 'usage', usage: { inputTokens: 50, outputTokens: 10 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  await h2.on('tools/execute')({ agent: agent2, name: 'write' }, async () => ({ isError: false }))
  await h2.on('agent/pre-step')({ agent: agent2, step: 1, signal: execFor(agent2).signal }, async () => baseDecision)
  await wait()
  assert.equal(h2.prepared[0].maxTokens, undefined, 'periodicMaxOutputTokens: false disables the cap')
  assert.equal(h2.lastStreamOptions.maxTokens, undefined)
  assert.equal(getTaskReviews('s-cap-off').recent.at(-1).summary, 'NO_CONCERNS (finished early)')
}

{
  // Truncated with no prose at all (budget spent thinking) is not delivered as
  // a fake "empty answer" advice and does not settle the dirty flag.
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent = makeAgent(h, 's-empty-trunc')
  await h.on('agent/created')({ agent })
  h.script = async function* (options) {
    yield { type: 'reasoning-delta', index: 0, text: 'very long thinking...' }
    yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 600 } }
    yield { type: 'finish', reason: { kind: 'max-tokens' } }
  }
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  const emptyEntry = getTaskReviews('s-empty-trunc').recent.at(-1)
  assert.equal(emptyEntry.truncated, true, 'the truncated call is recorded')
  assert.equal(emptyEntry.noConcerns, true, 'an empty truncated attempt is not counted as advice')
  assert.equal(emptyEntry.severity, 'none')
  assert.equal(getTaskReviews('s-empty-trunc').majors, 0, 'no fake major finding is recorded')
  assert.equal(getTaskReviews('s-empty-trunc').advised, 0)
  assert.equal(agent.steered.length, 0)
  const live = getLiveStatus('s-empty-trunc')
  assert.notEqual(live.status, 'advice', 'no empty-answer advice is pushed')
  // A non-empty truncated answer is still handled as advice (major).
  h.answer = 'Partial reasoning without a verdict'
  h.script = null
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  h.script = async function* () {
    yield { type: 'text-delta', index: 0, text: 'Partial reasoning without a verdict' }
    yield { type: 'finish', reason: { kind: 'max-tokens' } }
  }
  // A non-empty truncated answer from a periodic call is still treated as
  // advice (major) and delivered at the next pre-step.
  await h.on('agent/pre-step')({ agent, step: 3, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  const delivered = await h.on('agent/pre-step')({ agent, step: 4, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(getTaskReviews('s-empty-trunc').recent.at(-1).severity, 'major')
  assert.match(getTaskReviews('s-empty-trunc').recent.at(-1).body, /Partial reasoning without a verdict/)
  assert.equal(delivered.messages.some(m => /Partial reasoning without a verdict/.test(m.content[0].text) && /truncated/.test(m.content[0].text)), true, 'a non-empty truncated answer is delivered as advice with a truncation note')
}

// ===========================================================================
// NEXT-11: async periodic review does not block the main model
// ===========================================================================
{
  let release
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent = makeAgent(h, 's-async')
  h.script = async function* () {
    await new Promise(resolve => { release = resolve })
    yield { type: 'text-delta', index: 0, text: 'Found a real issue at step 1.\n<verdict>{"severity":"major"}</verdict>' }
    yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 40 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  const start = Date.now()
  const d1 = await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(d1.messages.length, 0, 'pre-step returns immediately while the review runs in the background')
  assert.ok(Date.now() - start < 1000, 'the main model is not blocked by the review')
  await wait(10)
  assert.equal(typeof release, 'function', 'the advisor request is in flight while the main model continues')
  assert.equal(getLiveStatus('s-async').status, 'running')
  // The main model keeps changing the workspace while the background review runs.
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  release()
  await wait()
  assert.equal(getLiveStatus('s-async').status, 'advice')
  assert.equal(getTaskUsage('s-async').calls, 1)
  assert.equal(getTaskReviews('s-async').recent.at(-1).kind, 'periodic')
  // The workspace changed after the review started: the newer edit must stay
  // unreviewed (dirty), otherwise the delivery review would miss it.
  const d2 = await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(d2.messages.length, 1, 'the finished advice is delivered at the next pre-step')
  const text = d2.messages[0].content[0].text
  assert.equal(d2.messages[0].source.kind, 'plugin:advisor-mode')
  assert.equal(d2.messages[0].source.form, 'notice')
  assert.match(text, /Found a real issue at step 1/)
  assert.match(text, /based on step 1/)
  assert.match(text, /delivered at step 2/)
  assert.match(d2.messages[0].source.summary, /based on step 1/)
  // A queued notice is delivered once only.
  const d3 = await h.on('agent/pre-step')({ agent, step: 3, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(d3.messages.filter(m => /Found a real issue at step 1/.test(m.content[0].text)).length, 0, 'the notice is not repeated')
  // The edit made during the review is still unreviewed: turn end must run a
  // blocking pre-delivery review over it.
  h.script = null
  h.answer = 'Final review looks good.\n<verdict>{"severity":"major"}</verdict>'
  await h.on('agent/turn-stopping')({ agent, turn: 1, signal: execFor(agent).signal })
  assert.equal(agent.steered.length, 1, 'the write during the background review kept the change dirty')
  assert.equal(getTaskReviews('s-async').recent.at(-1).kind, 'final')
}

{
  // A clean background review (NO_CONCERNS) delivers nothing; a minor note also
  // stays silent. Steps taken during the review survive settlement so the next
  // check-in fires on schedule.
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 10 })
  const agent = makeAgent(h, 's-async-clean')
  let release
  h.script = async function* () {
    await new Promise(resolve => { release = resolve })
    yield { type: 'text-delta', index: 0, text: 'NO_CONCERNS' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  for (let i = 0; i < 10; i += 1) await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  // Seven more steps happen while the background review is still running.
  for (let i = 0; i < 7; i += 1) await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  release()
  await wait()
  // The 7 steps after review start were not settled: 3 more reach 10 again.
  h.script = null
  h.answer = 'Second check found something.\n<verdict>{"severity":"major"}</verdict>'
  for (let i = 0; i < 2; i += 1) await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskUsage('s-async-clean').calls, 1, 'two more steps are not yet enough after subtracting only the reviewed drift')
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 3, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskUsage('s-async-clean').calls, 2, 'the steps taken during the background review still count toward the next interval')
}

{
  // A blocking stuck check supersedes a running background periodic review
  // quietly: no cancelled banner, no failure, no quota spent by the superseded call.
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent = makeAgent(h, 's-async-supersede')
  let bgAborted = false
  let first = true
  h.script = async function* (options) {
    if (first) {
      first = false
      await new Promise(resolve => {
        options.signal.addEventListener('abort', () => { bgAborted = true; resolve() }, { once: true })
      })
      yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'aborted' } } }
      return
    }
    yield { type: 'text-delta', index: 0, text: 'Stuck advice from the foreground check.\n<verdict>{"severity":"major"}</verdict>' }
    yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 30 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(getLiveStatus('s-async-supersede').status, 'running')
  // Two failing tool calls -> stuck at the next pre-step (synchronous).
  await h.on('tools/execute')({ agent, name: 'bash' }, async () => ({ isError: true }))
  await h.on('tools/execute')({ agent, name: 'bash' }, async () => ({ isError: true }))
  const stuck = await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(bgAborted, true, 'the running background check is superseded by the blocking stuck review')
  assert.equal(stuck.messages.length, 1)
  assert.match(stuck.messages[0].content[0].text, /Stuck advice from the foreground check/)
  await wait()
  assert.notEqual(getLiveStatus('s-async-supersede').status, 'cancelled', 'a superseded background call does not show a cancelled banner')
  assert.notEqual(getLiveStatus('s-async-supersede').status, 'interrupted')
  assert.equal(getTaskUsage('s-async-supersede').calls, 1, 'only the foreground stuck review was charged')
  assert.equal(getTaskReviews('s-async-supersede').recent.length, 1)
}

{
  // A new user message drops a queued background notice and aborts the running
  // one; a turn end supersedes a running background check quietly.
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent = makeAgent(h, 's-async-turn')
  let release
  h.script = async function* () {
    await new Promise(resolve => { release = resolve })
    yield { type: 'text-delta', index: 0, text: 'Old advice for the previous turn.\n<verdict>{"severity":"major"}</verdict>' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait(10)
  release()
  await wait()
  assert.equal(getLiveStatus('s-async-turn').status, 'advice')
  // User sends a new message before the next pre-step delivers the notice.
  await h.on('agent/inbox/inserted')({ agent, message: { role: 'user', source: { kind: 'user' } } })
  h.script = null
  h.answer = 'NO_CONCERNS'
  const d = await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(d.messages.length, 0, 'a notice from before the new user message is discarded')
  await wait()

  // Now start another background check and end the turn while it still runs.
  let aborted = false
  h.script = async function* (options) {
    await new Promise(resolve => options.signal.addEventListener('abort', () => { aborted = true; resolve() }, { once: true }))
    yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'aborted' } } }
  }
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 4, signal: execFor(agent).signal }, async () => baseDecision)
  await wait(10)
  // The end of the turn aborts the background check; the foreground delivery
  // review that follows answers immediately.
  h.script = null
  h.answer = 'Final delivery review is clean.'
  await h.on('agent/turn-stopping')({ agent, turn: 2, signal: execFor(agent).signal })
  await wait()
  assert.equal(aborted, true, 'the end of the turn aborts a background periodic check')
  assert.equal(getLiveStatus('s-async-turn').status, 'advice')
  assert.equal(getTaskReviews('s-async-turn').recent.at(-1).kind, 'final')
}

{
  // A user message arriving while an advice bundle is queued and the turn ends
  // without a blocking review: pending advice is steered to the model once.
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent = makeAgent(h, 's-async-flush')
  h.answer = 'Advice that arrived just before turn end.\n<verdict>{"severity":"major"}</verdict>'
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getLiveStatus('s-async-flush').status, 'advice')
  // Ending the turn: dirty is false (the review settled it), so no blocking
  // final review runs; the queued advice is steered instead of being lost.
  await h.on('agent/turn-stopping')({ agent, turn: 1, signal: execFor(agent).signal })
  assert.equal(agent.steered.length, 1, 'queued advice is not lost at turn end')
  assert.match(agent.steered[0].content[0].text, /Advice that arrived just before turn end/)
  assert.equal(getTaskReviews('s-async-flush').recent.length, 1, 'no duplicate final review ran')
}

// ===========================================================================
// NEXT-7: adaptive review interval
// ===========================================================================
{
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 4 })
  const agent = makeAgent(h, 's-adaptive')
  await h.tool('advisor_select').execute({ intervention: 'proactive', reviewEverySteps: 4, scope: 'session', provider: 'primary', model: 'primary-model' }, execFor(agent))
  const write = async () => h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  // First review at 4 steps -> clean. Streak 1 (< K=2): still base interval.
  h.answer = 'NO_CONCERNS'
  for (let i = 0; i < 4; i += 1) await write()
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskInterval('s-adaptive')?.effective, 4)
  // Next 4 steps -> second clean -> multiplier 1.5 -> effective 6.
  for (let i = 0; i < 4; i += 1) await write()
  await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskInterval('s-adaptive')?.effective, 6, 'two clean reviews stretch the interval to 1.5x')
  // Five steps are now below the adapted interval: no new review starts.
  const before = getTaskUsage('s-adaptive').calls
  for (let i = 0; i < 3; i += 1) await write()
  await h.on('agent/pre-step')({ agent, step: 3, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskUsage('s-adaptive').calls, before, 'below the adapted interval no check runs')
  // 3 writes so far; three more reach the adapted interval of 6.
  for (let i = 0; i < 3; i += 1) await write()
  await h.on('agent/pre-step')({ agent, step: 4, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskUsage('s-adaptive').calls, before + 1, 'the adapted interval triggers the next check')
  // One clean review after a stretch keeps the multiplier; each further 1.5x
  // needs adaptiveIntervalExpandAfter (K=2) clean reviews again.
  assert.equal(getTaskInterval('s-adaptive')?.effective, 6, 'a single clean review after a stretch does not stretch again immediately')
  for (let i = 0; i < 6; i += 1) await write()
  await h.on('agent/pre-step')({ agent, step: 5, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskInterval('s-adaptive')?.effective, 9, 'another clean review stretches 1.5x again (6 -> 9)')
  // A major finding tightens the interval to half the base (4 -> 2).
  for (let i = 0; i < 9; i += 1) await write()
  h.answer = 'A real problem.\n<verdict>{"severity":"major"}</verdict>'
  await h.on('agent/pre-step')({ agent, step: 6, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskInterval('s-adaptive')?.effective, 2, 'a major verdict tightens to half the base')
  // Tightened interval: 2 writes trigger the next check; a clean result ends the tightened period.
  h.answer = 'NO_CONCERNS'
  await write()
  await write()
  const callsBeforeTight = getTaskUsage('s-adaptive').calls
  await h.on('agent/pre-step')({ agent, step: 7, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskUsage('s-adaptive').calls, callsBeforeTight + 1, 'the tightened half interval triggers after 2 steps')
  assert.equal(getTaskInterval('s-adaptive')?.effective, 4, 'one clean review returns to the base interval')
}

{
  // adaptiveInterval: false keeps the fixed cadence; a manual base change resets it.
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 2, adaptiveInterval: false })
  const agent = makeAgent(h, 's-adaptive-off')
  h.answer = 'NO_CONCERNS'
  for (let round = 0; round < 3; round += 1) {
    for (let i = 0; i < 2; i += 1) await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
    await h.on('agent/pre-step')({ agent, step: round + 1, signal: execFor(agent).signal }, async () => baseDecision)
    await wait()
  }
  assert.equal(getTaskInterval('s-adaptive-off')?.effective, 2, 'adaptiveInterval: false never stretches')
  assert.equal(getTaskUsage('s-adaptive-off').calls, 3)

  const h2 = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 2 })
  const agent2 = makeAgent(h2, 's-adaptive-reset')
  h2.answer = 'NO_CONCERNS'
  for (let round = 0; round < 2; round += 1) {
    for (let i = 0; i < 2; i += 1) await h2.on('tools/execute')({ agent: agent2, name: 'edit' }, async () => ({ isError: false }))
    await h2.on('agent/pre-step')({ agent: agent2, step: round + 1, signal: execFor(agent2).signal }, async () => baseDecision)
    await wait()
  }
  assert.equal(getTaskInterval('s-adaptive-reset')?.effective, 3)
  await h2.tool('advisor_select').execute({ intervention: 'proactive', reviewEverySteps: 4, scope: 'session' }, execFor(agent2))
  await h2.on('tools/execute')({ agent: agent2, name: 'edit' }, async () => ({ isError: false }))
  await h2.on('agent/pre-step')({ agent: agent2, step: 3, signal: execFor(agent2).signal }, async () => baseDecision)
  assert.equal(getTaskInterval('s-adaptive-reset')?.effective, 4, 'a manual base interval change resets the multiplier')
}

// ===========================================================================
// NEXT-14: model pricing, estimated cost, cost budget
// ===========================================================================
{
  const pricing = normalizeModelPricing({
    'Primary/Primary-Model': { input: 3, output: 15, cachedInput: 0.3 },
    'generic-model': { input: 1, output: 2 },
    'backup/*': { input: 0.5, output: 1, cacheRead: 0.1 },
    '*': { input: 0.1, output: 0.2 },
    'bad': { input: -1, output: 2 },
    'bad2': { input: 'x', output: 2 },
  })
  assert.equal(pricing.size, 4)
  assert.deepEqual(lookupModelPrice(pricing, 'primary', 'primary-model'), { input: 3, output: 15, cachedInput: 0.3 }, 'exact provider/model wins')
  assert.deepEqual(lookupModelPrice(pricing, 'any', 'generic-model'), { input: 1, output: 2 }, 'bare model rule matches any provider')
  assert.deepEqual(lookupModelPrice(pricing, 'backup', 'other'), { input: 0.5, output: 1, cachedInput: 0.1 }, 'provider wildcard matches, cacheRead alias accepted')
  assert.deepEqual(lookupModelPrice(pricing, 'unknown', 'unknown'), { input: 0.1, output: 0.2 }, 'global wildcard is the last resort')
  assert.equal(lookupModelPrice(pricing, 'unknown', 'x'), lookupModelPrice(pricing, 'unknown', 'x'))
  assert.equal(lookupModelPrice(normalizeModelPricing({}), 'p', 'm'), undefined)
  assert.equal(normalizeModelPricing({ bad: { input: -1, output: 2 } }), undefined, 'invalid entries yield no table')

  // DSH TokenUsage: inputTokens is uncached input; cache read is separate.
  const usage = { inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 2_000_000 }
  // 1M uncached * $3 + 2M cached * $0.30 + 0.1M out * $15 = 3 + 0.6 + 1.5 = $5.10
  assert.equal(estimateCallCostUsd(pricing, { provider: 'primary', model: 'primary-model' }, usage), 5.1)
  // Without a cached price cache reads are billed at the normal input price.
  assert.equal(estimateCallCostUsd(pricing, { provider: 'any', model: 'generic-model' }, { inputTokens: 1_000_000, outputTokens: 500_000, cacheReadTokens: 1_000_000 }), 3, 'cache reads without a cached rate are billed at the input rate')
  assert.equal(estimateCallCostUsd(pricing, { provider: 'none', model: 'none' }, { inputTokens: 1_000_000 }), 0.1)
  assert.equal(estimateCallCostUsd(pricing, { provider: 'unknown-route', model: 'zzz' }, {}), undefined, 'no token usage yields no estimate')
  const noPrice = normalizeModelPricing({ 'p/m': { input: 0, output: 0 } })
  assert.equal(estimateCallCostUsd(noPrice, { provider: 'p', model: 'm' }, { inputTokens: 10, outputTokens: 5 }), 0, 'an explicit zero price is $0, not undefined')
  assert.equal(estimateCallCostUsd(undefined, { provider: 'p', model: 'm' }, { inputTokens: 10 }), undefined)
  assert.equal(roundMicro(0.1 + 0.2), 0.3)
  assert.equal(formatCostUsd(0), '$0.00')
  assert.equal(formatCostUsd(0.00005), '<$0.0001')
  assert.equal(formatCostUsd(0.0042), '$0.0042')
  assert.equal(formatCostUsd(0.5), '$0.500')
  assert.equal(formatCostUsd(5.1), '$5.10')
}

{
  // Unpriced ledger: usageLine output is byte-identical to v0.9.0 (no cost suffix).
  const plain = emptyUsage()
  recordAdvisorUsage(plain, { kind: 'consult', usage: { inputTokens: 120, outputTokens: 30 }, durationMs: 1000 })
  assert.equal(plain.costUsd, undefined)
  assert.equal(usageLine(plain), 'advisor so far: 1 call(s), 120 in, 30 out, 1.0s')
  // Priced and partially priced calls.
  const mixed = emptyUsage()
  recordAdvisorUsage(mixed, { kind: 'consult', usage: { inputTokens: 1000, outputTokens: 100 }, durationMs: 500, costUsd: 0.01 })
  recordAdvisorUsage(mixed, { kind: 'consult', usage: { inputTokens: 1000, outputTokens: 100 }, durationMs: 500 })
  assert.equal(mixed.pricedCalls, 1)
  assert.equal(mixed.unpricedCalls, 1)
  assert.equal(mixed.costUsd, 0.01)
  assert.match(usageLine(mixed), /~\$0\.010\*$/)
}

{
  // Runtime: a priced review accumulates cost, advisor_models renders it, and
  // maxTaskCostUsd pauses automatic reviews with a cost-specific notice.
  const h = createHarness({
    provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1,
    modelPricing: { 'primary/primary-model': { input: 10, output: 20 } },
    maxTaskCostUsd: 0.25,
  })
  const agent = makeAgent(h, 's-cost')
  h.script = async function* () {
    // 100k input * $10/M = $1.00 + 1k output * $20/M = $0.02 -> $1.02
    yield { type: 'text-delta', index: 0, text: 'Costly advice.\n<verdict>{"severity":"minor"}</verdict>' }
    yield { type: 'usage', usage: { inputTokens: 100_000, outputTokens: 1_000 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  const usage = getTaskUsage('s-cost')
  assert.equal(usage.costUsd, 1.02, 'the call cost is accumulated in the ledger')
  assert.equal(usage.pricedCalls, 1)
  assert.equal(getTaskBudget('s-cost')?.paused, true, 'the estimated cost crossing the cap pauses auto reviews')
  assert.equal(getTaskBudget('s-cost')?.reason, 'cost')
  assert.equal(getTaskBudget('s-cost').costLimit, 0.25)
  const models = await h.tool('advisor_models').execute({}, execFor(agent))
  assert.match(models.spend, /~\$1\.02/)
  const rendered = h.tool('advisor_models').output.render({}, models)
  assert.match(rendered[0].text, /~\$1\.02/)
  // Paused: the next pre-step announces the cost cap once, in the user's language.
  await h.on('tools/execute')({ agent, name: 'edit' }, async () => ({ isError: false }))
  const notice = await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(notice.messages.length, 1)
  assert.match(notice.messages[0].content[0].text, /estimated cost for this task reached its cap/)
  const again = await h.on('agent/pre-step')({ agent, step: 3, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(again.messages.length, 0, 'the cost pause is announced only once per task')
  // The same cap is reported by explicit consultations in a mode where the tool is offered.
  const hb = createHarness({ provider: 'primary', model: 'primary-model', modelPricing: { 'primary/primary-model': { input: 10, output: 20 } }, maxTaskCostUsd: 0.25 })
  const agentB = makeAgent(hb, 's-cost-consult')
  hb.script = async function* () {
    yield { type: 'text-delta', index: 0, text: 'Costly but useful advice.' }
    yield { type: 'usage', usage: { inputTokens: 100_000, outputTokens: 1_000 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  await hb.tool('consult_advisor').execute({ question: 'Check' }, execFor(agentB))
  assert.equal(getTaskBudget('s-cost-consult')?.paused, true, 'an explicit consultation also trips the cost cap')
  await assert.rejects(() => hb.tool('consult_advisor').execute({ question: 'Again' }, execFor(agentB)), /estimated-cost cap/)
  assert.match((await hb.tool('advisor_models').execute({}, execFor(agentB))).spend, /~\$1\.02/)
}

{
  // A task with no matching price is never paused by a cost cap.
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1, maxTaskCostUsd: 0.0001 })
  const agent = makeAgent(h, 's-cost-unpriced')
  h.answer = 'Unpriced advice.\n<verdict>{"severity":"minor"}</verdict>'
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskBudget('s-cost-unpriced')?.paused ?? false, false, 'no cost estimate means no cost-based pause')
  assert.equal(getTaskUsage('s-cost-unpriced').unpricedCalls, 1)
}

// ===========================================================================
// NEXT-16: side conversation (user asks the advisor directly)
// ===========================================================================
{
  const h = createHarness({ provider: 'primary', model: 'primary-model', reviewEverySteps: 5, modelPricing: { 'primary/primary-model': { input: 2, output: 4 } } })
  const sideRepo = mkdtempSync(join(tmpdir(), 'advisor-sidechat-repo-'))
  execFileSync('git', ['init', '-q'], { cwd: sideRepo, stdio: 'ignore' })
  writeFileSync(join(sideRepo, 'side.js'), 'export const side = 1\n')
  const agent = makeAgent(h, 's-sidechat', { cwd: sideRepo })
  h.emit('agent/created', { agent })
  // Mark a working-tree change first so the request carries evidence.
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  h.answer = 'Your plan looks sound.\n<verdict>{"severity":"blocker"}</verdict>'
  const beforeReviews = getTaskReviews('s-sidechat')
  const controls = getRuntimeControls()
  assert.equal(typeof controls.askSideChat, 'function')
  const reply = await controls.askSideChat('s-sidechat', { message: 'Is the retry plan sound?' })
  assert.equal(reply.ok, true, JSON.stringify(reply))
  assert.equal(reply.reply, 'Your plan looks sound.', 'machine blocks are stripped from the side-chat reply')
  assert.equal(reply.messages.length, 2)
  assert.equal(reply.messages[0].role, 'user')
  assert.equal(reply.messages[1].role, 'assistant')
  assert.equal(reply.provider, 'primary')
  assert.match(h.lastStreamBody, /\[side conversation: the user is asking the advisor directly/)
  assert.match(h.lastStreamBody, /Do the task\./, 'the main transcript is included')
  assert.match(h.lastStreamBody, /Is the retry plan sound\?/)
  assert.match(h.lastStreamBody, /repository evidence collected by the runtime/, 'dirty workspace evidence is attached')
  // Gate state, transcript, reviews and usage isolation:
  assert.equal(agent.steered.length, 0, 'side chat never writes to the main conversation')
  assert.equal(agent.followed.length, 0)
  assert.equal(getLiveStatus('s-sidechat'), undefined, 'side chat never touches the live review dock')
  assert.deepEqual(getTaskReviews('s-sidechat'), beforeReviews, 'no review statistics or history entry is created')
  const usage = getTaskUsage('s-sidechat')
  assert.equal(usage.calls, 1, 'the side question is charged to the usage ledger')
  assert.equal(usage.costUsd > 0, true, 'and priced when a price is configured')
  // The dirty flag is untouched: in on_demand mode the end-of-turn finish
  // reminder still asks the main model to consult the advisor about the change.
  await h.on('agent/turn-stopping')({ agent, turn: 1, signal: execFor(agent).signal })
  assert.equal(agent.steered.length, 1, 'the change is still unreviewed after side chat')
  assert.equal(getTaskReviews('s-sidechat'), undefined, 'side chat alone records no review')
  // The follow-up carries the earlier side conversation; "clear" empties it.
  h.answer = 'Yes, keep the backoff cap.'
  const second = await controls.askSideChat('s-sidechat', { message: 'And the backoff?' })
  assert.equal(second.ok, true)
  assert.match(h.lastStreamBody, /Is the retry plan sound\?/, 'earlier side questions are replayed as context')
  assert.equal(controls.getSideChat('s-sidechat').messages.length, 4)
  assert.equal(controls.clearSideChat('s-sidechat').ok, true)
  assert.equal(controls.getSideChat('s-sidechat').messages.length, 0)
  // Validation: empty/too long messages, missing session, unknown action.
  assert.equal((await controls.askSideChat('s-sidechat', { message: '  ' })).status, 400)
  assert.equal((await controls.askSideChat('s-sidechat', { message: 'x'.repeat(2001) })).status, 400)
  assert.equal((await controls.askSideChat('no-such-session', { message: 'hi' })).status, 409)
  // Referencing an earlier advice round adds that round's text to the request.
  h.script = null
  h.answer = 'Recorded advice without structured verdict.'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  const recordedRound = getTaskReviews('s-sidechat').recent.at(-1).round
  h.answer = 'Round explanation.'
  const withRound = await controls.askSideChat('s-sidechat', { message: 'Why?', round: recordedRound })
  assert.equal(withRound.ok, true)
  assert.match(h.lastStreamBody, new RegExp(`earlier advice from round ${recordedRound}`))
  assert.match(h.lastStreamBody, /Recorded advice without structured verdict\./)
  // Redaction applies to the side-chat egress: secrets in the question or transcript never leave.
  h.answer = 'Noted.'
  await controls.askSideChat('s-sidechat', { message: 'Use token sk-abcdefghijklmnopqrstuvwxyz123456 to test' })
  assert.doesNotMatch(h.lastStreamBody, /sk-abcdefghijklmnopqrstuvwxyz123456/)
  assert.match(h.lastStreamBody, /\[REDACTED:sk\]|REDACTED/)
}

// ===========================================================================
// NEXT-15: user stance — adopt / dismiss / follow-up
// ===========================================================================
{
  assert.match(createFeedbackUserMessage('adopt', 2, 'Add a retry', 'en').content[0].text, /act on the advisor's advice from round 2: Add a retry/)
  assert.match(createFeedbackUserMessage('adopt', 2, 'Add a retry', 'zh').content[0].text, /请按顾问第 2 轮的建议处理：Add a retry/)
  assert.match(createFeedbackUserMessage('dismiss', 3, '', 'zh').content[0].text, /忽略顾问第 3 轮的建议/)
  const msg = createFeedbackUserMessage('adopt', 1, 'api_key = "sk-abcdefghijklmnopqrstuv"', 'en')
  assert.doesNotMatch(msg.content[0].text, /sk-abcdefghijklmnopqrstuv/)
  assert.equal(msg.source.kind, 'user', 'the message is a genuine user message')
  assert.equal(msg.content[0].text.length <= 240, true)
  // Adoption summary excludes dismissed checks from the denominator and pending count.
  const adoption = { checks: [
    { id: 'a', round: 1, status: 'pending', severity: 'blocker' },
    { id: 'b', round: 1, status: 'pending', severity: 'major' },
    { id: 'c', round: 2, status: 'executed', severity: 'major' },
  ] }
  assert.equal(dismissChecksForRound(adoption, 1), 2)
  assert.equal(adoption.checks[0].status, 'dismissed')
  const summary = adoptionSummary(adoption)
  assert.equal(summary.dismissed, 2)
  assert.equal(summary.pending, 0)
  assert.equal(summary.pendingBlockers, 0)
  assert.equal(summary.rate, 100, 'dismissed checks leave the adoption denominator')
  assert.equal(dismissChecksForRound(adoption, 99), 0)
}

{
  const h = createHarness({ provider: 'primary', model: 'primary-model', reviewEverySteps: 50 })
  const agent = makeAgent(h, 's-feedback')
  h.emit('agent/created', { agent })
  h.answer = 'The retry can loop forever. Fix the backoff.\n<verdict>{"severity":"blocker","checks":[{"type":"command","target":"npm test"}]}</verdict>'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(getTaskReviews('s-feedback').recent.at(-1).severity, 'blocker')
  const controls = getRuntimeControls()
  // Invalid requests.
  assert.equal(controls.decideFeedback('s-feedback', { round: 0, action: 'adopt' }).status, 400)
  assert.equal(controls.decideFeedback('s-feedback', { round: 1, action: 'shrug' }).status, 400)
  assert.equal(controls.decideFeedback('s-feedback', { round: 99, action: 'adopt' }).status, 404)
  // Adopt: records the stance, pushes a real user message via followup, marks requirements stale.
  const adopted = controls.decideFeedback('s-feedback', { round: 1, action: 'adopt' })
  assert.equal(adopted.ok, true)
  assert.equal(adopted.action, 'adopted')
  assert.equal(agent.followed.length, 1, 'the stance is written as a user message')
  assert.equal(agent.followed[0].role, 'user')
  assert.equal(agent.followed[0].source.kind, 'user')
  assert.match(agent.followed[0].content[0].text, /act on the advisor's advice from round 1/)
  assert.equal(getTaskReviews('s-feedback').recent.at(-1).userAction, 'adopted')
  assert.equal(getTaskReviews('s-feedback').adoption.pendingBlockers, 1, 'adopting keeps the pending check')
  // Followup unavailable → steer fallback.
  const h2 = createHarness({ provider: 'primary', model: 'primary-model' })
  const agent2 = makeAgent(h2, 's-feedback-steer', { followup: false })
  h2.emit('agent/created', { agent: agent2 })
  h2.answer = 'Fix this blocker.\n<verdict>{"severity":"blocker","checks":[{"type":"command","target":"npm test"}]}</verdict>'
  await h2.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent2))
  assert.equal(getTaskReviews('s-feedback-steer').adoption.pendingBlockers, 1)
  const fallback = getRuntimeControls().decideFeedback('s-feedback-steer', { round: 1, action: 'dismiss', excerpt: 'not needed' })
  assert.equal(fallback.ok, true)
  assert.equal(agent2.steered.length, 1, 'without followup the message falls back to steer')
  assert.equal(agent2.steered[0].source.kind, 'user')
  assert.match(agent2.steered[0].content[0].text, /Ignore the advisor's advice from round 1/)
  assert.equal(fallback.reviews.adoption.dismissed, 1, 'the dismissed round\'s pending check is marked dismissed')
  assert.equal(fallback.reviews.adoption.pendingBlockers, 0)
  // A dismissed blocker releases the forced pre-delivery re-check: the turn
  // end in on_demand mode only runs the ordinary finish reminder path.
  await h2.on('tools/execute')({ agent: agent2, name: 'write' }, async () => ({ isError: false }))
  await h2.on('agent/turn-stopping')({ agent: agent2, turn: 1, signal: execFor(agent2).signal })
  assert.equal(getTaskReviews('s-feedback-steer').recent.length, 1, 'no forced final re-check for a dismissed blocker')
  assert.equal(getTaskReviews('s-feedback-steer').recent.at(-1).kind, 'consult')
  assert.equal(agent2.steered.length, 2, 'the ordinary on-demand finish reminder still applies to the write')
  assert.match(agent2.steered[1].content[0].text, /consult_advisor/)
}

// ===========================================================================
// NEXT-18: Markdown review report
// ===========================================================================
{
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'hybrid', reviewEverySteps: 5, modelPricing: { 'primary/primary-model': { input: 2, output: 4 } } })
  const agent = makeAgent(h, 's-report')
  h.emit('agent/created', { agent })
  h.answer = 'First round advice: add retry backoff.\n<requirements>[{"id":"R1","text":"Add retry with backoff","quote":"add retry","status":"open"}]</requirements>\n<verdict>{"severity":"blocker","checks":[{"type":"command","target":"npm test"}]}</verdict>'
  const consult = await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(consult.severity, 'blocker')
  // A second consultation (with text) produces round 2's advice history.
  h.answer = 'Second check: tests should be run.'
  await h.tool('consult_advisor').execute({ question: 'Check again' }, execFor(agent))
  h.answer = 'NO_CONCERNS'
  const models = await h.tool('advisor_models').execute({}, execFor(agent))
  assert.equal(models.report, undefined, 'advisor_models stays unchanged unless includeReport is requested')
  const withReport = await h.tool('advisor_models').execute({ includeReport: true }, execFor(agent))
  assert.equal(typeof withReport.report, 'string')
  assert.match(withReport.report, /^# 顾问审阅报告/m)
  assert.match(withReport.report, /## 需求清单/)
  assert.match(withReport.report, /- \[ \] \*\*R1\*\* Add retry with backoff/)
  assert.match(withReport.report, /## 审阅记录/)
  assert.match(withReport.report, /\| 1 \| 按需咨询 \| 阻断 \| — \| 120\/30 \| (?:—|\d+\.\ds) \| First round advice: add retry backoff\. \|/)
  assert.match(withReport.report, /\| 2 \| 按需咨询 \| 重要 \| — \| 120\/30 \| (?:—|\d+\.\ds) \| Second check: tests should be run\. \|/)
  assert.match(withReport.report, /## 建议采纳情况/)
  assert.match(withReport.report, /采纳率 0%/)
  assert.match(withReport.report, /`npm test` — pending \(阻断\)/)
  const renderedModels = h.tool('advisor_models').output.render({ includeReport: true }, withReport)
  assert.match(renderedModels[0].text, /--- review report \(Markdown\) ---/)
  const controls = getRuntimeControls()
  const data = await controls.exportReport('s-report', { locale: 'en' })
  assert.equal(data.locale, 'en')
  assert.equal(data.sessionId, 's-report')
  assert.equal(Array.isArray(data.reviews), true)
  assert.equal(data.reviews.length, 2)
  assert.equal(typeof data.spend, 'string')
  // A real git repo gives the report a diff --stat section (including untracked files).
  const reportRepo = mkdtempSync(join(tmpdir(), 'advisor-report-repo-'))
  execFileSync('git', ['init', '-q'], { cwd: reportRepo, stdio: 'ignore' })
  writeFileSync(join(reportRepo, 'new-file.js'), 'export const report = true\n')
  h.emit('agent/created', { agent: makeAgent(h, 's-report-git', { cwd: reportRepo }) })
  const { buildReviewReport } = await import('../report.js')
  const { collectDiffStat } = await import('../git.js')
  const diffStat = await collectDiffStat(reportRepo)
  assert.match(diffStat, /Untracked files:/)
  assert.match(diffStat, /new-file\.js/)
  const englishReport = buildReviewReport({ ...data, diffStat })
  assert.match(englishReport, /^# Advisor review report/m)
  assert.match(englishReport, /## Anchored requirements/)
  assert.match(englishReport, /## Working tree change summary \(diff --stat\)/)
  assert.match(englishReport, /new-file\.js/)
  // Secrets are redacted before they can reach an exported report.
  const secretReport = buildReviewReport({ ...data, diffStat: 'token sk-abcdefghijklmnopqrstuvwxyz123456 leaked' })
  assert.doesNotMatch(secretReport, /sk-abcdefghijklmnopqrstuvwxyz123456/)
}

// ===========================================================================
// Review-round regressions
// ===========================================================================
{
  // Report adoption rate is computed from live checks (0/1 pending -> 0%,
  // 1/2 executed with one dismissed -> 100%), and dismissed items leave the denominator.
  const h = createHarness({ provider: 'primary', model: 'primary-model' })
  const agent = makeAgent(h, 's-report-rate')
  h.answer = 'Add retry backoff.\n<verdict>{"severity":"major","checks":[{"type":"command","target":"npm test"},{"type":"file","target":"src/a.js"}]}</verdict>'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.match((await h.tool('advisor_models').execute({ includeReport: true }, execFor(agent))).report, /采纳率 0%/)
  await h.on('tools/execute')({ agent, name: 'bash', arguments: { command: 'npm test' } }, async () => ({ isError: false }))
  assert.match((await h.tool('advisor_models').execute({ includeReport: true }, execFor(agent))).report, /采纳率 50%/)
  // Dismissing the remaining pending item makes the adoption rate 100%.
  assert.equal(getRuntimeControls().decideFeedback('s-report-rate', { round: 1, action: 'dismiss' }).ok, true)
  const report = (await h.tool('advisor_models').execute({ includeReport: true }, execFor(agent))).report
  assert.match(report, /采纳率 100%/)
  assert.match(report, /已忽略 1 项/)
  assert.match(report, /`src\/a\.js` — dismissed/)
  // A diff stat containing triple backticks is fenced with a longer fence.
  const { buildReviewReport } = await import('../report.js')
  const fenced = buildReviewReport({ sessionId: 'x', diffStat: 'weird ``` inside\nnext' })
  assert.match(fenced, /````text\nweird ``` inside\nnext\n````/)
}

{
  // decideFeedback must not mutate state when the agent rejects the message.
  const h = createHarness({ provider: 'primary', model: 'primary-model' })
  const agent = makeAgent(h, 's-feedback-reject')
  agent.followup = () => { throw new Error('inbox rejected') }
  h.answer = 'Fix the blocker.\n<verdict>{"severity":"blocker","checks":[{"type":"command","target":"npm test"}]}</verdict>'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  const before = getTaskReviews('s-feedback-reject')
  assert.equal(before.recent[0].userAction, undefined)
  const rejected = getRuntimeControls().decideFeedback('s-feedback-reject', { round: 1, action: 'dismiss' })
  assert.equal(rejected.ok, false)
  assert.equal(rejected.status, 409)
  const after = getTaskReviews('s-feedback-reject')
  assert.deepEqual(after.recent, before.recent, 'no stance recorded when delivery failed')
  assert.equal(after.adoption.dismissed, 0)
  assert.equal(after.adoption.pendingBlockers, 1, 'the blocker check is still pending')
  // The final review is still forced for the unresolved blocker.
  h.answer = 'Still broken.'
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/turn-stopping')({ agent, turn: 1, signal: execFor(agent).signal })
  assert.equal(getTaskReviews('s-feedback-reject').recent.at(-1).trigger, 'unresolved blocker from round 1')
  // An agent with neither followup nor steer is refused before any mutation.
  const h3 = createHarness({ provider: 'primary', model: 'primary-model' })
  const bare = makeAgent(h3, 's-feedback-bare', { followup: false })
  delete bare.steer
  h3.answer = 'Blocker.\n<verdict>{"severity":"blocker"}</verdict>'
  await h3.tool('consult_advisor').execute({ question: 'Check' }, execFor(bare))
  const noSink = getRuntimeControls().decideFeedback('s-feedback-bare', { round: 1, action: 'adopt' })
  assert.equal(noSink.status, 409)
  assert.equal(getTaskReviews('s-feedback-bare').recent[0].userAction, undefined)
}

{
  // Deferred periodic advice is delivered even when the review itself used the
  // last allowed consultation (quota only gates STARTING a new check).
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1, maxConsultations: 1 })
  const agent = makeAgent(h, 's-quota-deliver')
  h.answer = 'Last-budget advice worth reading.\n<verdict>{"severity":"major"}</verdict>'
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  assert.equal(getTaskUsage('s-quota-deliver').calls, 1)
  const delivered = await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(delivered.messages.length, 1, 'finished advice is delivered even at the quota boundary')
  assert.match(delivered.messages[0].content[0].text, /Last-budget advice worth reading/)
  assert.equal(h.calls, 1, 'no new review starts past the quota')
}

{
  // Queued advice is dropped when the advisor was explicitly disabled (None)
  // or declined, at both pre-step and turn end.
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent = makeAgent(h, 's-none-drop')
  h.answer = 'Advice before the user turned the advisor off.\n<verdict>{"severity":"major"}</verdict>'
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait()
  await h.tool('advisor_select').execute({ clear: true, scope: 'session' }, execFor(agent))
  const d = await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(d.messages.length, 0, 'explicitly disabled advisor drops queued advice at pre-step')
  await h.on('agent/turn-stopping')({ agent, turn: 1, signal: execFor(agent).signal })
  assert.equal(agent.steered.length, 0)

  const h2 = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent2 = makeAgent(h2, 's-none-drop-turn')
  h2.answer = 'Advice dropped at turn end.\n<verdict>{"severity":"major"}</verdict>'
  await h2.on('tools/execute')({ agent: agent2, name: 'write' }, async () => ({ isError: false }))
  await h2.on('agent/pre-step')({ agent: agent2, step: 1, signal: execFor(agent2).signal }, async () => baseDecision)
  await wait()
  await h2.tool('advisor_select').execute({ clear: true, scope: 'session' }, execFor(agent2))
  await h2.on('agent/turn-stopping')({ agent: agent2, turn: 1, signal: execFor(agent2).signal })
  assert.equal(agent2.steered.length, 0, 'explicitly disabled advisor drops queued advice at turn end')
}

{
  // A background periodic call superseded BEFORE dispatch (while describeRoute
  // is still pending) never reaches the provider and is never charged.
  let releaseRoute
  const h = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent = makeAgent(h, 's-supersede-early')
  const originalResolve = h.llm.resolveModelInfo
  let holdRoute = true
  h.llm.resolveModelInfo = (provider, model) => holdRoute
    ? new Promise(resolve => { releaseRoute = () => resolve(originalResolve(provider, model)) })
    : originalResolve(provider, model)
  h.answer = 'NO_CONCERNS'
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: execFor(agent).signal }, async () => baseDecision)
  await wait(10)
  assert.equal(typeof releaseRoute, 'function', 'the background review is waiting for route metadata')
  const controls = getRuntimeControls()
  const manual = controls.triggerManualReview('s-supersede-early')
  assert.equal(manual.ok, true, 'the manual review supersedes the background check')
  releaseRoute()
  await wait()
  assert.equal(getTaskUsage('s-supersede-early').calls, 1, 'the superseded pre-dispatch background call is not charged; only the manual review is')
  assert.equal(getTaskUsage('s-supersede-early').unavailable, 0)
  assert.equal(h.prepared.length, 1, 'only the manual review reached prepareCall')
  holdRoute = false
  // Now supersede while prepareCall is pending: no charge and no failure either.
  const h2 = createHarness({ provider: 'primary', model: 'primary-model', intervention: 'proactive', reviewEverySteps: 1 })
  const agent2 = makeAgent(h2, 's-supersede-prepare')
  let releasePrepare
  const originalPrepare = h2.llm.prepareCall
  let holdPrepare = true
  let prepareCalls = 0
  h2.llm.prepareCall = async (cfg) => {
    prepareCalls += 1
    if (holdPrepare) {
      await new Promise((resolve, reject) => {
        releasePrepare = () => reject(new Error('aborted by supersede'))
      })
    }
    return originalPrepare(cfg)
  }
  h2.answer = 'NO_CONCERNS'
  await h2.on('tools/execute')({ agent: agent2, name: 'write' }, async () => ({ isError: false }))
  await h2.on('agent/pre-step')({ agent: agent2, step: 1, signal: execFor(agent2).signal }, async () => baseDecision)
  await wait(10)
  assert.equal(prepareCalls, 1, 'background review is inside prepareCall')
  h2.script = async function* () {
    yield { type: 'text-delta', index: 0, text: 'Manual advice.' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  getRuntimeControls().triggerManualReview('s-supersede-prepare')
  holdPrepare = false
  releasePrepare()
  await wait()
  const usage2 = getTaskUsage('s-supersede-prepare')
  assert.equal(usage2.calls, 1, 'only the manual review is charged')
  assert.equal(usage2.unavailable, 0, 'the superseded prepareCall rejection is not a failure')
  assert.equal(getTaskReviews('s-supersede-prepare').recent.length, 1)
  assert.equal(getTaskReviews('s-supersede-prepare').recent[0].kind, 'manual')
}

{
  // consult_advisor's paused-cost error names the configured cap.
  const h = createHarness({ provider: 'primary', model: 'primary-model', modelPricing: { 'primary/primary-model': { input: 10, output: 20 } }, maxTaskCostUsd: 0.25 })
  const agent = makeAgent(h, 's-cost-name')
  h.script = async function* () {
    yield { type: 'text-delta', index: 0, text: 'Advice.' }
    yield { type: 'usage', usage: { inputTokens: 100_000, outputTokens: 1_000 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  await assert.rejects(() => h.tool('consult_advisor').execute({ question: 'Again' }, execFor(agent)), /\$0\.250/)
}

console.log('advisor-mode v0.10.0 kernel tests passed')
