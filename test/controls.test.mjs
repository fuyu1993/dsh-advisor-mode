import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-controls-test-'))

const { apply } = await import('../index.js')
const {
  getLiveStatus,
  getRuntimeControls,
  setLiveStatus,
  setRuntimeControls,
} = await import('../state.js')

// ---------------------------------------------------------------------------
// Harness: preset runtime + a stand-in Host UI half sharing the same registries.
// ---------------------------------------------------------------------------
function createHarness(config = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers, gates: 0 }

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
          h.bodies = h.bodies ?? []
          h.bodies.push(options.messages[0].content[0].text)
          // A controllable stream: real reviews wait for the signal so a
          // cancellation has something to abort, unless told to answer at once.
          if (h.behaviour === 'wait') {
            await new Promise((resolve) => {
              if (options.signal.aborted) resolve()
              else options.signal.addEventListener('abort', resolve, { once: true })
            })
            yield { type: 'finish', reason: { kind: 'aborted' } }
            return
          }
          if (h.behaviour === 'fail') {
            yield { type: 'finish', reason: { kind: 'error', failure: { message: 'gateway down' } } }
            return
          }
          yield { type: 'text-delta', index: 0, text: h.answer ?? 'Looks fine.' }
          yield { type: 'usage', usage: { inputTokens: 90, outputTokens: 20 } }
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
  h.on = (event) => handlers.get(event)?.[0]
  /** Run every listener of one event (several hooks may be registered). */
  h.emit = (event, payload) => {
    for (const listener of handlers.get(event) ?? []) listener(payload)
  }
  h.tool = (name) => toolCalls.get(name)
  return h
}

function makeAgent(id, messages) {
  return {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd: '/tmp/advisor-controls' },
      deriveMessages: () => messages ?? [{ role: 'user', content: [{ type: 'text', text: 'Build the feature.' }] }],
    },
  }
}

const execFor = (agent) => ({ agent, callId: 'call-1', signal: new AbortController().signal })

// ---------------------------------------------------------------------------
// The control surface is published for the Host UI half.
// ---------------------------------------------------------------------------
const h = createHarness()
const controls = getRuntimeControls()
assert.ok(controls !== undefined, 'the preset publishes its controls')
assert.equal(typeof controls.cancelReview, 'function')
assert.equal(typeof controls.triggerManualReview, 'function')

// The agent index is populated by the lifecycle hooks, so a review can find
// the conversation to read.
const agent = makeAgent('s-manual')
h.emit('agent/created', { agent })

// ---------------------------------------------------------------------------
// Manual review: runs in on_demand without switching the mode.
// ---------------------------------------------------------------------------
{
  const h2 = createHarness({ intervention: 'on_demand' })
  const a = makeAgent('s-manual-run')
  h2.emit('agent/created', { agent: a })
  h2.answer = '**Requirement check** — the retry path is untested.'
  const started = getRuntimeControls().triggerManualReview('s-manual-run', {})
  assert.equal(started.ok, true, 'a manual review is accepted')
  assert.equal(started.status, 202)
  // Give the detached review one turn of the loop to finish.
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(h2.calls, 1, 'exactly one advisor call was made')
  assert.match(h2.bodies[0], /review requested by the user from the advisor panel/)
  assert.match(h2.bodies[0], /NO_CONCERNS/, 'the manual request keeps the quiet-token rule')
  const live = getLiveStatus('s-manual-run')
  assert.equal(live.kind, 'manual')
  assert.equal(live.status, 'advice')
  assert.equal(a.steered.length, 1, 'the advice reaches the conversation as a runtime notice')
  assert.match(a.steered[0].content[0].text, /retry path is untested/)
  // The summary follows the conversation language (English here).
  assert.match(a.steered[0].source.summary, /manual review/i)
}

// NO_CONCERNS stays quiet: no steer, but the dock banner still updates.
{
  const h3 = createHarness()
  const a = makeAgent('s-manual-quiet')
  h3.emit('agent/created', { agent: a })
  h3.answer = 'NO_CONCERNS'
  getRuntimeControls().triggerManualReview('s-manual-quiet', { question: 'Is the plan sound?' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(h3.calls, 1)
  assert.match(h3.bodies[0], /Is the plan sound\?/, 'a user question is forwarded')
  assert.equal(getLiveStatus('s-manual-quiet').status, 'no_concerns')
  assert.equal(a.steered.length, 0, 'a quiet verdict does not interrupt the model')
}

// Guard rails: no session, no advisor, already running, quota exhausted.
{
  const h4 = createHarness()
  assert.equal(getRuntimeControls().triggerManualReview('s-unknown').status, 409)
  assert.equal(getRuntimeControls().triggerManualReview('s-unknown').ok, false)

  const a = makeAgent('s-manual-none')
  h4.emit('agent/created', { agent: a })
  await h4.tool('advisor_select').execute({ clear: true, scope: 'session' }, execFor(a))
  const noAdvisor = getRuntimeControls().triggerManualReview('s-manual-none')
  assert.equal(noAdvisor.ok, false)
  assert.equal(noAdvisor.status, 400)
  assert.match(noAdvisor.error, /no advisor model/)
}

// A review that is already running refuses a second one with 409.
{
  const h5 = createHarness()
  const a = makeAgent('s-manual-busy')
  h5.emit('agent/created', { agent: a })
  h5.behaviour = 'wait'
  const first = getRuntimeControls().triggerManualReview('s-manual-busy')
  assert.equal(first.ok, true)
  await new Promise(resolve => setTimeout(resolve, 10))
  const second = getRuntimeControls().triggerManualReview('s-manual-busy')
  assert.equal(second.ok, false)
  assert.equal(second.status, 409)
  assert.match(second.error, /already running/)
  // Clean up the in-flight call so the process can exit.
  getRuntimeControls().cancelReview('s-manual-busy')
  await new Promise(resolve => setTimeout(resolve, 10))
}

// The consultation quota still bounds a manual review.
{
  const h6 = createHarness({ intervention: 'on_demand', maxConsultations: 1 })
  const a = makeAgent('s-manual-quota')
  h6.emit('agent/created', { agent: a })
  await h6.tool('consult_advisor').execute({ question: 'Check' }, execFor(a))
  const exhausted = getRuntimeControls().triggerManualReview('s-manual-quota')
  assert.equal(exhausted.ok, false)
  assert.equal(exhausted.status, 429)
}

// A paused token budget is a human override for a manual review, while an
// automatic one stays paused.
{
  const h7 = createHarness({ maxTaskTokens: 10, intervention: 'proactive', reviewEverySteps: 1 })
  const a = makeAgent('s-manual-budget')
  h7.emit('agent/created', { agent: a })
  await h7.tool('consult_advisor').execute({ question: 'Check' }, execFor(a)).catch(() => {})
  await h7.on('tools/execute')({ agent: a, name: 'edit' }, async () => ({ isError: false }))
  await h7.on('agent/pre-step')({ agent: a, step: 1, signal: execFor(a).signal }, async () => ({ kind: 'enter', messages: [] }))
  // The task is already over budget, so the automatic check-in never ran.
  assert.equal(h7.calls, undefined, 'no automatic call once the token budget is reached')
  const manual = getRuntimeControls().triggerManualReview('s-manual-budget')
  assert.equal(manual.ok, true, 'a manual review overrides a paused automatic budget')
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(h7.calls, 1, 'the manual review still reached the advisor')
}

// ---------------------------------------------------------------------------
// Cancel: aborts the running review and reports a distinct status.
// ---------------------------------------------------------------------------
{
  const h8 = createHarness()
  const a = makeAgent('s-cancel')
  h8.emit('agent/created', { agent: a })
  h8.behaviour = 'wait'
  const started = getRuntimeControls().triggerManualReview('s-cancel')
  assert.equal(started.ok, true)
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(getLiveStatus('s-cancel').status, 'running')

  const cancelled = getRuntimeControls().cancelReview('s-cancel')
  assert.equal(cancelled.ok, true)
  await new Promise(resolve => setTimeout(resolve, 20))
  const live = getLiveStatus('s-cancel')
  assert.equal(live.status, 'cancelled', 'an explicit cancel has its own status')
  assert.equal(live.kind, 'manual')

  // Nothing is running any more, so a second cancel reports 409.
  const again = getRuntimeControls().cancelReview('s-cancel')
  assert.equal(again.ok, false)
  assert.equal(again.status, 409)

  // A cancelled review spends no quota and leaves the workspace unreviewed.
  assert.equal(a.steered.length, 0)
}

// The model-facing text distinguishes "cancelled" from "interrupted".
{
  const h9 = createHarness()
  const a = makeAgent('s-cancel-consult')
  h9.emit('agent/created', { agent: a })
  h9.behaviour = 'wait'
  const pending = h9.tool('consult_advisor').execute({ question: 'Check' }, execFor(a))
  await new Promise(resolve => setTimeout(resolve, 10))
  getRuntimeControls().cancelReview('s-cancel-consult')
  const reviewed = await pending
  assert.equal(reviewed.interrupted, true)
  assert.match(reviewed.advice, /cancelled by the user/)
  assert.doesNotMatch(reviewed.advice, /sent a new message/)
}

// A new user message still reports the ordinary interruption, not a cancel.
{
  const h10 = createHarness()
  const a = makeAgent('s-interrupt')
  h10.emit('agent/created', { agent: a })
  h10.behaviour = 'wait'
  const pending = h10.tool('consult_advisor').execute({ question: 'Check' }, execFor(a))
  await new Promise(resolve => setTimeout(resolve, 10))
  await h10.on('agent/inbox/inserted')({ agent: a, message: { role: 'user', source: { kind: 'user' } } })
  const reviewed = await pending
  assert.equal(reviewed.interrupted, true)
  assert.match(reviewed.advice, /sent a new message/)
  assert.equal(getLiveStatus('s-interrupt').status, 'interrupted')
}

// ---------------------------------------------------------------------------
// The control slot can be released and is not clobbered by another instance.
// ---------------------------------------------------------------------------
{
  const disposable = setRuntimeControls({ cancelReview: () => ({ ok: true }), triggerManualReview: () => ({ ok: true }) })
  assert.equal(getRuntimeControls().cancelReview('x').ok, true)
  disposable()
  assert.equal(getRuntimeControls(), undefined, 'the disposer clears the slot')
}

// The Host UI half reads the same slot, so a cancel route sees the live controls.
setRuntimeControls({ cancelReview: () => ({ ok: true, status: 200 }), triggerManualReview: () => ({ ok: true, status: 202 }) })
assert.equal(getRuntimeControls().triggerManualReview('x').status, 202)
setLiveStatus('s-unused', undefined)

console.log('advisor-mode control tests passed')
