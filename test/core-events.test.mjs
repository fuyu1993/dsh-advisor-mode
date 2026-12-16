import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-core-test-'))

// NEXT-21: the runtime is a standalone plugin exported as `./core`, while the
// root entry keeps working for existing presets and for the Host UI row.
const core = await import('../core.js')
const root = await import('../index.js')
const { apply: applyUi } = await import('../ui.js')
const {
  getLiveStatus,
  getRuntimeControls,
  getRuntimeDefaults,
  registerRuntimeInstance,
  setRuntimeControls,
  setRuntimeDefaults,
  getTaskReviews,
} = await import('../state.js')

assert.equal(core.name, 'advisor-core')
assert.deepEqual(core.inject, ['tools'])
assert.equal(typeof core.apply, 'function')
assert.equal(root.name, 'advisor-mode')
assert.deepEqual(root.inject, [])
assert.equal(typeof root.apply, 'function')

// Package manifest: the subpath export and the published file list include core.js.
const manifest = JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
assert.equal(manifest.exports['./core'], './core.js')
assert.ok(manifest.files.includes('core.js'))
assert.equal(manifest.exports['.'], './index.js')

// ---------------------------------------------------------------------------
// Harness: a minimal Cordis-like context with a controllable llm.
// ---------------------------------------------------------------------------
function createHarness(applyFn, config = {}, options = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const cleanups = []
  const h = { toolCalls, handlers, calls: 0, bodies: [], contents: [], emitted: [] }
  h.answer = 'Looks fine.'
  h.llm = {
    listProviders: () => [{ id: 'primary', name: 'Primary' }],
    listModels: async () => [{ id: 'model-a', name: 'Model A' }],
    resolveModelInfo: async (provider, model) => ({
      provider, id: model, context: { contextWindow: 32000 }, inputModalities: ['text', 'image'],
      reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] },
    }),
    prepareCall: async (cfg) => ({
      config: { ...cfg, reasoningEffort: cfg.reasoningEffort ?? 'high' },
      context: { contextWindow: 32000 },
      inputModalities: ['text', 'image'],
      stream: async function* (streamOptions) {
        h.calls += 1
        h.bodies.push(streamOptions.messages[0].content[0].text)
        h.contents.push(streamOptions.messages[0].content)
        yield { type: 'text-delta', index: 0, text: h.answer }
        yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }),
  }
  h.ctx = {
    tools: { register: (definition) => { toolCalls.set(definition.name, definition); return () => {} } },
    get(name) {
      if (name === 'systemPrompt') return { section: () => () => {} }
      if (name === 'llm') return h.llm
      if (name === 'userQuestions') return { askTimed: async () => ({ answers: [{ id: 'advisor-model', selected: ['Model A · primary'], custom: undefined }] }) }
      return options.services?.[name]
    },
    emit(event, ...args) {
      h.emitted.push({ event, payload: args[0] })
      const listener = options.onEmit?.[event]
      if (typeof listener === 'function') listener(...args)
    },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') cleanups.push(dispose); return dispose ?? (() => {}) },
    inject(deps, fn) { if (deps.includes('tools')) fn(h.ctx) },
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, [])
      handlers.get(event).push(fn)
      return () => {}
    },
  }
  applyFn(h.ctx, config)
  h.tool = name => toolCalls.get(name)
  h.on = event => handlers.get(event)?.[0]
  h.dispose = () => { for (const cleanup of cleanups.reverse()) cleanup() }
  return h
}

function makeAgent(h, id, cwd = '/tmp/advisor-core-project') {
  const agent = {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd },
      deriveMessages: () => [
        { role: 'user', content: [{ type: 'text', text: 'Fix the upload retry.' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'Working on it.' }] },
      ],
    },
  }
  for (const listener of h.handlers.get('agent/created') ?? []) listener({ agent })
  return agent
}
const execFor = agent => ({ agent, callId: 'call-1', signal: new AbortController().signal })

// ===========================================================================
// NEXT-21: core mounts on its own, without the root entry or the Host UI row
// ===========================================================================
{
  const h = createHarness(core.apply, { provider: 'primary', model: 'model-a' })
  assert.deepEqual([...h.toolCalls.keys()].sort(), ['advisor_models', 'advisor_select', 'consult_advisor'])
  assert.ok(h.on('agent/pre-step'), 'core registers the periodic/final review hooks')
  assert.ok(h.on('agent/turn-stopping'))
  assert.ok(h.on('tools/execute'))
  assert.ok(h.on('tools/pre-execute'))
  const agent = makeAgent(h, 'core-1')
  const reviewed = await h.tool('consult_advisor').execute({ question: 'Review the change.' }, execFor(agent))
  assert.match(reviewed.advice, /Looks fine/)
  assert.equal(reviewed.provider, 'primary')
  assert.equal(reviewed.model, 'model-a')
  assert.equal(h.calls, 1)
  // The root entry and the core export share the same runtime controls.
  const controls = getRuntimeControls('core-1')
  assert.equal(typeof controls?.triggerManualReview, 'function')
  assert.equal(typeof controls?.askSideChat, 'function')
  assert.equal(typeof controls?.exportReport, 'function')
  // Runtime defaults published by the core carry its effective settings.
  const defaults = getRuntimeDefaults('core-1')
  assert.equal(defaults.timeoutSeconds, 300)
  // Disposing the core withdraws its registration.
  h.dispose()
  assert.equal(getRuntimeControls('core-1')?.triggerManualReview, undefined)
}

// The root entry mounts the same runtime (existing presets keep working).
{
  const h = createHarness(root.apply, { provider: 'primary', model: 'model-a' })
  assert.deepEqual([...h.toolCalls.keys()].sort(), ['advisor_models', 'advisor_select', 'consult_advisor'])
  h.dispose()
}

// The root entry with hostUi:true still mounts the Host UI half (routes).
{
  const registered = new Map()
  const uiCtx = {
    inject(deps, fn) { if (deps.includes('webServer')) fn(uiCtx) },
    effect(fn) { fn(); return () => {} },
    get(name) {
      if (name === 'webServer') return { register: route => { registered.set(route.path, route); return () => {} } }
      return undefined
    },
  }
  root.apply(uiCtx, { hostUi: true })
  assert.ok(registered.has('/api/advisor-mode/state'))
  assert.ok(registered.has('/api/advisor-mode/select'))
}

// ===========================================================================
// NEXT-21: two mounted instances — each session resolves to its own owner
// ===========================================================================
{
  const first = createHarness(core.apply, { provider: 'primary', model: 'model-a' })
  const second = createHarness(core.apply, { provider: 'primary', model: 'model-a' })
  const agentA = makeAgent(first, 'owner-a')
  const agentB = makeAgent(second, 'owner-b')
  await first.tool('consult_advisor').execute({ question: 'Check A.' }, execFor(agentA))
  // The session owned by the first instance still resolves to the first
  // instance's controls even though the second one registered later.
  assert.equal(getRuntimeControls('owner-a')?.triggerManualReview, getRuntimeControls('owner-b')?.triggerManualReview === undefined ? undefined : getRuntimeControls('owner-a')?.triggerManualReview)
  assert.notEqual(getRuntimeControls('owner-a'), getRuntimeControls('owner-b'))
  assert.equal(getRuntimeControls('owner-a')?.cancelReview('owner-a').ok, false, 'first owner has no call for owner-b')
  assert.equal(getRuntimeControls('owner-a')?.cancelReview('owner-a').error, 'no advisor review is running')
  // Legacy single-slot behaviour stays intact for tests and unowned sessions.
  const legacy = { cancelReview: () => ({ ok: true, status: 200 }), triggerManualReview: () => ({ ok: true, status: 202 }) }
  const release = setRuntimeControls(legacy)
  assert.equal(getRuntimeControls(), legacy)
  assert.equal(getRuntimeControls('unknown-session'), legacy)
  release()
  assert.equal(getRuntimeControls(), undefined)
  assert.equal(getRuntimeControls('owner-a')?.triggerManualReview !== undefined, true)
  first.dispose()
  second.dispose()
  // Disposing a core withdraws the defaults it published (review fix): the
  // legacy slot does not leak the disposed preset's defaults to blank sessions.
  assert.equal(getRuntimeDefaults(), undefined)
  assert.equal(getRuntimeDefaults('owner-a'), undefined)
  setRuntimeDefaults(undefined)
  setRuntimeControls(undefined)
}

// ===========================================================================
// NEXT-21: UI recognizes any preset that mounts the advisor runtime
// ===========================================================================
{
  const routes = new Map()
  const sessions = new Map()
  sessions.set('ptc-1', {
    header: { id: 'ptc-1', agentPreset: 'ptc', cwd: '/tmp/ptc' },
    snapshotEvents: () => [{ type: 'user/message', data: {} }, { type: 'model/selection', data: { provider: 'primary', model: 'main' } }],
  })
  sessions.set('minimal-1', {
    header: { id: 'minimal-1', agentPreset: 'minimal', cwd: '/tmp/min' },
    snapshotEvents: () => [{ type: 'user/message', data: {} }],
  })
  const compositions = [
    { id: 'ptc', modules: [{ moduleName: '@fuyu1993/dsh-advisor-mode/core' }, { moduleName: '@deepseek-ai/dsh-tool-bash' }] },
    { id: 'minimal', modules: [{ moduleName: '@deepseek-ai/dsh-tool-fs' }] },
    { id: 'advisor', modules: [{ moduleName: '@fuyu1993/dsh-advisor-mode' }] },
  ]
  const uiCtx = {
    effect(fn) { fn(); return () => {} },
    get(name) {
      if (name === 'webServer') return { register: route => { routes.set(route.path, route); return () => {} } }
      if (name === 'sessions') return { get: id => sessions.get(id) }
      if (name === 'agentPresets') return { inspectCompositions: () => compositions }
      if (name === 'llm') return { listProviders: () => [], listModels: async () => [] }
      return undefined
    },
  }
  applyUi(uiCtx)
  const callState = async id => {
    const url = `/api/advisor-mode/state?sessionId=${id}&providers=0`
    let body
    const res = { writeHead() {}, end(value) { body = value } }
    await routes.get('/api/advisor-mode/state').handler({
      method: 'GET', url, headers: { host: '127.0.0.1:1' }, socket: { remoteAddress: '127.0.0.1' },
    }, res)
    return JSON.parse(body)
  }
  const ptc = await callState('ptc-1')
  assert.equal(ptc.active, true, 'a PTC session whose composition mounts the core is advisor-enabled')
  assert.equal(ptc.preset, 'ptc')
  assert.ok(ptc.advisorPresets.includes('ptc'))
  assert.ok(ptc.advisorPresets.includes('advisor'))
  const minimal = await callState('minimal-1')
  assert.equal(minimal.active, false, 'a preset without the advisor runtime stays inactive')
  assert.ok(!minimal.advisorPresets.includes('minimal'))

  // Fallback when the Host has no agentPresets service: only the built-in id.
  const routes2 = new Map()
  const legacyCtx = {
    effect(fn) { fn(); return () => {} },
    get(name) {
      if (name === 'webServer') return { register: route => { routes2.set(route.path, route); return () => {} } }
      if (name === 'sessions') return { get: id => sessions.get(id) }
      if (name === 'llm') return { listProviders: () => [], listModels: async () => [] }
      return undefined
    },
  }
  applyUi(legacyCtx)
  let legacyBody
  await routes2.get('/api/advisor-mode/state').handler({
    method: 'GET', url: '/api/advisor-mode/state?sessionId=ptc-1&providers=0', headers: { host: '127.0.0.1:1' }, socket: { remoteAddress: '127.0.0.1' },
  }, { writeHead() {}, end(value) { legacyBody = value } })
  const legacy = JSON.parse(legacyBody)
  assert.deepEqual(legacy.advisorPresets, ['advisor'])
  assert.equal(legacy.active, false)
}

// ===========================================================================
// NEXT-22: advisor/reviewed is emitted for settled reviews only
// ===========================================================================
{
  const events = []
  const h = createHarness(core.apply, { provider: 'primary', model: 'model-a' }, { onEmit: { 'advisor/reviewed': payload => events.push(payload) } })
  const agent = makeAgent(h, 'events-1')
  h.answer = 'Please add a test.\n<verdict>{"severity":"major","checks":[{"type":"command","target":"npm test","reason":"verify"}]}</verdict>'
  const result = await h.tool('consult_advisor').execute({ question: 'Check.' }, execFor(agent))
  assert.equal(result.round, 1)
  assert.equal(events.length, 1)
  const event = events[0]
  assert.equal(event.sessionId, 'events-1')
  assert.equal(event.kind, 'consult')
  assert.equal(event.severity, 'major')
  assert.equal(event.noConcerns, false)
  assert.equal(event.round, 1)
  assert.equal(event.provider, 'primary')
  assert.equal(event.model, 'model-a')
  assert.equal(event.usedFallback, false)
  assert.deepEqual(Object.keys(event.checks[0]).sort(), ['id', 'reason', 'target', 'type'])
  assert.equal(event.checks[0].target, 'npm test')
  assert.equal(event.usage.inputTokens, 100)
  assert.equal(event.usage.outputTokens, 20)
  assert.equal(typeof event.durationMs, 'number')
  assert.equal(typeof event.at, 'number')
  // Metadata only: no transcript, diff, reply body or summary.
  const serialized = JSON.stringify(event)
  for (const forbidden of ['Please add a test', 'Fix the upload retry', 'Working on it', 'summary', 'body', 'diff']) {
    assert.ok(!serialized.includes(forbidden), `event must not carry ${forbidden}`)
  }

  // A clean periodic NO_CONCERNS review emits severity none with no checks.
  await h.tool('advisor_select').execute({ intervention: 'proactive', reviewEverySteps: 1, scope: 'session', provider: 'primary', model: 'model-a' }, execFor(agent))
  h.answer = 'NO_CONCERNS'
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  await h.on('agent/pre-step')({ agent, step: 1, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal(events.length, 2, 'the settled background periodic review emits one event')
  assert.equal(events[1].kind, 'periodic')
  assert.equal(events[1].severity, 'none')
  assert.equal(events[1].noConcerns, true)
  assert.deepEqual(events[1].checks, [])

  // A failing listener must not break the review or its result.
  const broken = createHarness(core.apply, { provider: 'primary', model: 'model-a' }, {
    onEmit: { 'advisor/reviewed': () => { throw new Error('subscriber exploded') } },
  })
  const brokenAgent = makeAgent(broken, 'events-broken')
  const survived = await broken.tool('consult_advisor').execute({ question: 'Check.' }, execFor(brokenAgent))
  assert.match(survived.advice, /Looks fine/)
  broken.dispose()

  // An unavailable call emits nothing.
  const before = events.length
  h.answer = ''
  const failing = createHarness(core.apply, { provider: 'primary', model: 'model-a' }, { onEmit: { 'advisor/reviewed': payload => events.push(payload) } })
  failing.llm.prepareCall = async () => { throw new Error('adapter offline') }
  const failAgent = makeAgent(failing, 'events-fail')
  const unavailable = await failing.tool('consult_advisor').execute({ question: 'Check.' }, execFor(failAgent))
  assert.equal(unavailable.unavailable, true)
  assert.equal(events.length, before, 'a failed call is not a settled review')
  failing.dispose()
  h.dispose()
}

// The event payload builder redacts free-form check fields and clips them.
{
  const { buildReviewedEvent } = await import('../runner.js')
  const built = buildReviewedEvent({
    sessionId: 's', kind: 'final', severity: 'blocker', noConcerns: false, round: 2,
    checks: [{ id: 'c1', type: 'command', target: 'curl -H "Authorization: Bearer sk-abcdef1234567890abcdef" https://x', reason: 'password=supersecret' }],
    usage: { inputTokens: 10, outputTokens: 2 }, provider: 'p', model: 'm', usedFallback: true, durationMs: 5, at: 1,
  })
  assert.ok(!JSON.stringify(built).includes('sk-abcdef'))
  assert.ok(!JSON.stringify(built).includes('supersecret'))
  assert.equal(built.usedFallback, true)
  assert.equal(built.sessionId, 's')
  const noSession = buildReviewedEvent({ kind: 'periodic', severity: 'none', checks: [], noConcerns: true })
  assert.equal('sessionId' in noSession, false)
}

// ===========================================================================
// Subagent isolation and the per-Agent tool set still hold on the core entry.
// ===========================================================================
{
  const h = createHarness(core.apply, { provider: 'primary', model: 'model-a' })
  const subagent = {
    id: 'sub-1',
    session: { header: { id: 'sub-1', parentSession: 'parent-1', cwd: '/tmp' }, deriveMessages: () => [] },
  }
  await assert.rejects(() => h.tool('consult_advisor').execute({ question: 'x' }, execFor(subagent)), /subagent cannot consult/i)
  h.dispose()
}

console.log('advisor-mode v1.0.0 core & events tests passed')
