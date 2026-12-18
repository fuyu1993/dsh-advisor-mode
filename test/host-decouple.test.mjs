import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-host-decouple-test-'))

const state = await import('../state.js')
const { loadStore, resolveEffectiveConfig, writeAdvisorPreference, normalizeExcludedPresets, isPresetExcluded, getRuntimeControls, getRuntimeDefaults, hasHostRuntimeInstance } = state
const { presetIdOfSession, rootIdOfAgent } = await import('../shared.js')
const core = await import('../core.js')
const { offeredToolsFor, consultationOffered, registerAdvisorTools } = await import('../tools.js')

const SELF = '@fuyu1993/dsh-advisor-mode/core'
const CORDIS_ROOT = Symbol.for('cordis.root')

// ---------------------------------------------------------------------------
// DECOUPLE-1: enabled / defaultEnabled / excludedPresets precedence
// ---------------------------------------------------------------------------
{
  // Empty store + Host-level defaults (off, chat excluded).
  const defaults = { defaultEnabled: false, excludedPresets: ['chat'] }
  assert.deepEqual(normalizeExcludedPresets(undefined), ['chat'])
  assert.deepEqual(normalizeExcludedPresets([]), [])
  assert.deepEqual(normalizeExcludedPresets([' Chat ', 'CHAT', '', 3]), ['chat'])
  assert.equal(isPresetExcluded('chat', ['chat']), true)
  assert.equal(isPresetExcluded('standard', ['chat']), false)
  assert.equal(isPresetExcluded(undefined, ['chat']), false)

  const store = { sessions: {} }
  // Standard is off by default at Host level.
  let eff = resolveEffectiveConfig(store, 's1', defaults, { presetId: 'standard' })
  assert.equal(eff.enabled, false)
  assert.equal(eff.enabledScope, 'config')
  // PTC / Minimal / Cordis are also available but off by default.
  for (const presetId of ['ptc', 'minimal', 'cordis', 'agy']) {
    assert.equal(resolveEffectiveConfig(store, 's1', defaults, { presetId }).enabled, false, `${presetId} is off by default`)
  }
  // chat is excluded even with defaultEnabled:true or global enabled:true.
  assert.equal(resolveEffectiveConfig(store, 's1', { defaultEnabled: true, excludedPresets: ['chat'] }, { presetId: 'chat' }).enabled, false)
  assert.equal(resolveEffectiveConfig(store, 's1', { defaultEnabled: true, excludedPresets: ['chat'] }, { presetId: 'chat' }).excluded, true)
  // Subagent never enables itself.
  assert.equal(resolveEffectiveConfig({ sessions: { s1: { enabled: true } } }, 's1', defaults, { presetId: 'standard', isSubagent: true }).enabled, false)
  assert.equal(resolveEffectiveConfig({ sessions: { s1: { enabled: true } } }, 's1', defaults, { presetId: 'standard', isSubagent: true }).enabledScope, 'subagent')
  // Legacy advisor preset defaults ON even at Host level defaultEnabled:false.
  eff = resolveEffectiveConfig(store, 'legacy-1', defaults, { presetId: 'advisor' })
  assert.equal(eff.enabled, true)
  assert.equal(eff.enabledScope, 'preset')
  // Explicit session disable overrides the legacy preset default.
  assert.equal(resolveEffectiveConfig({ sessions: { 'legacy-1': { enabled: false } } }, 'legacy-1', defaults, { presetId: 'advisor' }).enabled, false)
  // Global enabled precedes defaultEnabled.
  assert.equal(resolveEffectiveConfig({ enabled: true, sessions: {} }, 's1', defaults, { presetId: 'standard' }).enabled, true)
  assert.equal(resolveEffectiveConfig({ enabled: false, sessions: {} }, 's1', { defaultEnabled: true }, { presetId: 'standard' }).enabled, false)
  // Session explicit switch wins over global and config.
  assert.equal(resolveEffectiveConfig({ enabled: false, sessions: { s1: { enabled: true } } }, 's1', defaults, { presetId: 'standard' }).enabled, true)
  assert.equal(resolveEffectiveConfig({ enabled: true, sessions: { s1: { enabled: false } } }, 's1', defaults, { presetId: 'standard' }).enabled, false)
  // Turning off keeps the saved model: the pref document persists both.
  writeAdvisorPreference({ scope: 'global', hasSelection: true, selection: { provider: 'mock', model: 'm4', reasoningEffort: 'high' }, hasEnabled: true, enabled: false })
  let doc = loadStore()
  assert.equal(doc.enabled, false)
  assert.equal(doc.selection.model, 'm4')
  // Re-enabling restores the saved model without touching selection.
  writeAdvisorPreference({ scope: 'global', hasEnabled: true, enabled: true })
  doc = loadStore()
  assert.equal(doc.enabled, true)
  assert.equal(doc.selection.model, 'm4')
  eff = resolveEffectiveConfig(doc, 's1', defaults, { presetId: 'standard' })
  assert.equal(eff.enabled, true)
  assert.equal(eff.selection.model, 'm4')
  // Session toggle is independent from selection and a blank-session toggle
  // survives a later global model change (overlap-only clearing).
  writeAdvisorPreference({ scope: 'session', sessionId: 'blank-1', hasEnabled: true, enabled: true })
  writeAdvisorPreference({ scope: 'global', sessionId: 'blank-1', hasSelection: true, selection: { provider: 'mock', model: 'm5' } })
  doc = loadStore()
  assert.equal(doc.sessions['blank-1']?.enabled, true, 'blank-session enable survives a global model change')
  assert.equal(resolveEffectiveConfig(doc, 'blank-1', defaults, { presetId: 'standard' }).enabled, true)
  assert.equal(resolveEffectiveConfig(doc, 'blank-1', defaults, { presetId: 'standard' }).selection.model, 'm5')
  // Legacy preference file without enabled loads cleanly (backward compat).
  const legacyPath = join(process.env.DSH_HOME, 'advisor-mode.json')
  writeFileSync(legacyPath, JSON.stringify({ selection: { provider: 'mock', model: 'legacy' }, sessions: { old: { selection: { provider: 'mock', model: 'x' } } } }))
  doc = loadStore()
  assert.equal(doc.enabled, undefined)
  assert.equal(doc.selection.model, 'legacy')
  assert.equal(resolveEffectiveConfig(doc, 'old', defaults, { presetId: 'standard' }).enabled, false)
  // presetIdOfSession: newest durable event wins, header fallback.
  assert.equal(presetIdOfSession({ header: { agentPreset: 'standard' }, snapshotEvents: () => [{ type: 'agent-preset/selected', data: { agentPreset: 'advisor' } }, { type: 'agent-preset/selected', data: { agentPreset: 'ptc' } }] }), 'ptc')
  assert.equal(presetIdOfSession({ header: { agentPreset: 'standard' } }), 'standard')
  assert.equal(presetIdOfSession(undefined), undefined)
}

// ---------------------------------------------------------------------------
// DECOUPLE-3: pure offeredToolsFor predicate
// ---------------------------------------------------------------------------
{
  assert.deepEqual(offeredToolsFor(false, false, 'on_demand'), [])
  assert.deepEqual(offeredToolsFor(true, true, 'on_demand'), [])
  assert.deepEqual(offeredToolsFor(false, true, 'proactive'), ['advisor_models', 'advisor_select'])
  assert.deepEqual(offeredToolsFor(false, true, 'on_demand'), ['consult_advisor', 'advisor_models', 'advisor_select'])
  assert.deepEqual(offeredToolsFor(false, true, 'hybrid'), ['consult_advisor', 'advisor_models', 'advisor_select'])
  assert.equal(consultationOffered(false, 'on_demand'), true)
  assert.equal(consultationOffered(false, 'proactive'), false)
  assert.equal(consultationOffered(true, 'on_demand'), false)
  assert.equal(consultationOffered(false, 'on_demand', false), false)
}

// ---------------------------------------------------------------------------
// DECOUPLE-3: registerAdvisorTools works without a `trackEffect` dep (plain
// legacy caller): its fallback must delegate to ctx.effect, not recurse.
// ---------------------------------------------------------------------------
{
  const plainTools = new Map()
  const plainCtx = {
    tools: { register(def) { plainTools.set(def.name, def); return () => plainTools.delete(def.name) } },
    on() { return () => {} },
    effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
    get() { return undefined },
  }
  registerAdvisorTools({
    ctx: plainCtx, maxConsultations: 3, adviceMaxChars: 100, timeoutSeconds: 10,
    stateOf: () => ({}), effectiveFor: () => ({ enabled: true, intervention: 'on_demand' }),
    getStore: () => ({ sessions: {} }), setStore: () => {}, describeRoute: async () => ({}),
    executeReview: async () => ({}), liveAgents: () => [],
  })
  assert.deepEqual([...plainTools.keys()].sort(), ['advisor_models', 'advisor_select', 'consult_advisor'], 'fallback registers all three tools without recursion')
}

// ---------------------------------------------------------------------------
// Harness with a REAL local AgentToolRegistry-style include contract and a real
// DSH-like SystemPrompt registry (scopes, dynamic text, retirement notices).
// ---------------------------------------------------------------------------
function createHostHarness(applyFn, config = {}, options = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const cleanups = []
  const h = { toolCalls, handlers, calls: 0, bodies: [], emitted: [], agents: [], sessions: new Map() }
  h.answer = 'NO_CONCERNS'
  h.llm = {
    listProviders: () => [{ id: 'primary', name: 'Primary' }],
    listModels: async () => [{ id: 'model-a', name: 'Model A' }],
    resolveModelInfo: async (provider, model) => ({ provider, id: model, context: { contextWindow: 32000 }, inputModalities: ['text'], reasoning: { efforts: [{ id: 'high' }] } }),
    prepareCall: async (cfg) => ({
      config: { ...cfg, maxTokens: cfg.maxTokens ?? 16384 },
      context: { contextWindow: 32000 }, inputModalities: ['text'],
      stream: async function* (streamOptions) {
        h.calls += 1
        yield { type: 'text-delta', index: 0, text: h.answer }
        yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 2 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }),
  }
  const included = []
  h.included = included
  h.toolsRegistry = {
    register: (definition) => { toolCalls.set(definition.name, definition); return () => toolCalls.delete(definition.name) },
    include(registry) { included.push(registry); return () => { const i = included.indexOf(registry); if (i >= 0) included.splice(i, 1) } },
  }
  // Simulated real DSH ctx.tools resolution for unscoped views.
  h.agentTools = (agent) => {
    const out = new Map()
    for (const def of toolCalls.values()) out.set(def.name, def)
    for (const registry of included) {
      for (const tool of registry.getAll(agent)) out.set(tool.name, tool)
    }
    return [...out.values()].map(t => t.name).sort()
  }
  const promptSections = new Map()
  h.promptSections = promptSections
  h.systemPromptService = {
    section(def) {
      promptSections.set(def.name, def)
      return () => promptSections.delete(def.name)
    },
    textFor(agent) {
      const def = promptSections.get('advisor-mode-protocol')
      if (def === undefined) return ''
      const value = typeof def.text === 'function' ? def.text({ agent }) : def.text
      return value ?? ''
    },
  }
  h.gateProbe = { git: 0 }
  const rawCtx = {
    logger: { warn: (msg) => { (h.warnings ??= []).push(String(msg)) } },
    tools: options.hostMode ? h.toolsRegistry : h.toolsRegistry,
    get(name) {
      if (name === 'systemPrompt') return h.systemPromptService
      if (name === 'llm') return h.llm
      if (name === 'sessions') return { get: id => h.sessions.get(id) }
      if (name === 'agents') return { list: () => h.agents }
      if (name === 'agentPresets' && options.hostMode) return { inspectCompositions: () => [] }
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
      return () => {
        const list = handlers.get(event)
        if (list) { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1) }
      }
    },
  }
  // Like a Cordis plugin context, the harness is a proxy: reading an
  // undeclared service such as `ctx.root` throws `cannot get property "root"
  // without inject`. The application root context is only reachable through
  // the global `cordis.root` symbol (`Context.root`), shared by child scopes.
  h.ctx = new Proxy(rawCtx, {
    get(target, prop, receiver) {
      if (prop === CORDIS_ROOT) return options.root
      if (prop === 'root') throw new Error('cannot get property "root" without inject')
      return Reflect.get(target, prop, receiver)
    },
  })
  applyFn(h.ctx, config)
  h.on = event => handlers.get(event)?.[0]
  h.onAll = event => handlers.get(event) ?? []
  h.dispose = () => { for (const cleanup of cleanups.reverse()) try { cleanup() } catch {} }
  // A real existing working directory: the evidence probe spawns git there.
  const cwd = options.cwd ?? mkdtempSync(join(tmpdir(), 'advisor-decouple-cwd-'))
  h.makeAgent = (id, preset = 'standard', headerExtra = {}) => {
    const session = {
      header: { id, agentPreset: preset, cwd, ...headerExtra },
      events: [],
      snapshotEvents() { return this.events },
      deriveMessages: () => [
        { role: 'user', content: [{ type: 'text', text: 'Fix the upload retry.' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'Working on it.' }] },
      ],
    }
    const agent = {
      id,
      steered: [],
      session,
      steer(msg) { this.steered.push(msg) },
    }
    h.agents.push(agent)
    h.sessions.set(id, session)
    for (const listener of h.onAll('agent/created')) listener({ agent })
    return agent
  }
  return h
}

const execFor = (agent, name = 'bash') => ({ agent, name, arguments: {}, callId: 'c1', signal: new AbortController().signal })

// Track workspaceFingerprint-triggering git probes? The git functions spawn
// `git`; with the zero-overhead guard none should be reached for disabled
// agents, so we assert on task-state allocation via black-box route/state.

// ===========================================================================
// DECOUPLE-2/3: Host-level mount (defaultEnabled:false) is OFF by default and
// imposes zero tools, zero prompt text, zero hooks work on Standard/PTC/Minimal.
// ===========================================================================
{
  const host = createHostHarness(core.apply, { hostMounted: true, defaultEnabled: false, excludedPresets: ['chat'] }, { hostMode: true })
  // Every declared config key was accepted, tools live in per-instance registry.
  assert.equal(host.included.length, 1, 'one AgentToolRegistry included')
  assert.deepEqual([...host.toolCalls.keys()].sort(), [], 'no plain global tool registrations when include exists')
  const standard = host.makeAgent('std-off', 'standard')
  const ptc = host.makeAgent('ptc-off', 'ptc')
  const minimal = host.makeAgent('min-off', 'minimal')
  for (const agent of [standard, ptc, minimal]) {
    assert.deepEqual(host.agentTools(agent), [], `${agent.id}: zero tools while disabled`)
    assert.equal(host.systemPromptService.textFor(agent), '', `${agent.id}: zero prompt text while disabled`)
    // Hooks pass straight through without allocating task state.
    let nextCalled = 0
    await host.on('agent/pre-step')({ agent, step: 1, signal: new AbortController().signal }, async () => { nextCalled += 1; return { kind: 'enter', messages: [] } })
    assert.equal(nextCalled, 1, 'pre-step calls next for disabled agent')
    await host.on('agent/turn-stopping')({ agent, turn: 1 })
    await host.on('tools/pre-execute')({ agent, name: 'bash', arguments: { command: 'echo hi' } }, async () => { nextCalled += 1; return { kind: 'allow' } })
    assert.equal(nextCalled, 2, 'pre-execute calls next for disabled agent')
    await host.on('tools/execute')({ agent, name: 'write', arguments: {} }, async () => { nextCalled += 1; return { isError: false } })
    assert.equal(nextCalled, 3, 'tools/execute calls next for disabled agent')
    host.on('agent/inbox/inserted')({ agent, message: { role: 'user', source: { kind: 'user' } } })
    // No task state was allocated: getRuntimeControls(...).hasSession not public;
    // instead triggerManualReview must refuse and no live state exists.
    assert.equal(state.getLiveStatus(agent.id), undefined, 'disabled hooks never touch live state')
  }
  // Execute guards on all three tools even if a stale schema leaked out.
  for (const name of ['consult_advisor', 'advisor_models', 'advisor_select']) {
    const def = host.included[0].get(name)
    assert.ok(def, `${name} is registered in the registry`)
    await assert.rejects(() => def.execute({ question: 'x' }, execFor(standard)), /disabled/i, `${name} rejects disabled session`)
  }
  // Chat preset excluded even if protocol says on.
  const chat = host.makeAgent('chat-off', 'chat')
  assert.deepEqual(host.agentTools(chat), [])
  assert.equal(host.systemPromptService.textFor(chat), '')
  // Legacy advisor preset defaults ON at Host level (defaultEnabled:false).
  const legacy = host.makeAgent('legacy-on', 'advisor')
  assert.deepEqual(host.agentTools(legacy), ['advisor_models', 'advisor_select', 'consult_advisor'])
  assert.match(host.systemPromptService.textFor(legacy), /Advisor mode protocol/)

  // ---- dynamic enabling: per-session enable from a Standard conversation ----
  const liveControls = getRuntimeControls('std-off')
  assert.equal(typeof liveControls?.syncAllAgents, 'function')
  assert.equal(getRuntimeDefaults('std-off')?.defaultEnabled, false)
  assert.equal(hasHostRuntimeInstance(), true)
  writeAdvisorPreference({ scope: 'session', sessionId: 'std-off', hasEnabled: true, enabled: true, hasSelection: true, selection: { provider: 'primary', model: 'model-a' } })
  liveControls.syncAllAgents('std-off')
  assert.deepEqual(host.agentTools(standard), ['advisor_models', 'advisor_select', 'consult_advisor'], 'enabled standard gets all three tools')
  assert.match(host.systemPromptService.textFor(standard), /Advisor mode protocol/)
  assert.deepEqual(host.agentTools(ptc), [], 'other disabled sessions stay clean')
  // consultation now actually calls the advisor.
  host.answer = 'Looks good.\n<verdict>{"severity":"none","checks":[]}</verdict>'
  const reviewed = await host.included[0].get('consult_advisor').execute({ question: 'Check.' }, execFor(standard))
  assert.match(reviewed.advice, /Looks good/)
  assert.equal(host.calls, 1)

  // Switch intervention live: proactive hides consult_advisor but keeps other two.
  writeAdvisorPreference({ scope: 'session', sessionId: 'std-off', intervention: 'proactive' })
  liveControls.syncAllAgents('std-off')
  assert.deepEqual(host.agentTools(standard), ['advisor_models', 'advisor_select'])
  await assert.rejects(() => host.included[0].get('advisor_models').execute({}, execFor(ptc)), /disabled/i)
  // Switching to hybrid brings consult_advisor back.
  writeAdvisorPreference({ scope: 'session', sessionId: 'std-off', intervention: 'hybrid' })
  liveControls.syncAllAgents('std-off')
  assert.deepEqual(host.agentTools(standard), ['advisor_models', 'advisor_select', 'consult_advisor'])

  // Disable mid-session: tools vanish, prompt empty, model kept.
  writeAdvisorPreference({ scope: 'session', sessionId: 'std-off', hasEnabled: true, enabled: false })
  liveControls.syncAllAgents('std-off')
  assert.deepEqual(host.agentTools(standard), [])
  assert.equal(host.systemPromptService.textFor(standard), '')
  const prefs = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
  assert.equal(prefs.sessions['std-off'].selection.model, 'model-a', 'disable preserves the chosen model')
  // Re-enable restores tools with the kept model.
  writeAdvisorPreference({ scope: 'session', sessionId: 'std-off', hasEnabled: true, enabled: true })
  liveControls.syncAllAgents('std-off')
  assert.deepEqual(host.agentTools(standard), ['advisor_models', 'advisor_select', 'consult_advisor'])

  // Subagent of enabled root gets no tools and no prompt of its own; subagent of disabled root likewise.
  const sub = host.makeAgent('std-off-sub', 'standard', { parentSession: 'std-off' })
  liveControls.syncAllAgents('std-off')
  assert.deepEqual(host.agentTools(sub), [], 'subagent never gets advisor tools')

  // Preset switch during conversation: standard -> chat removes tools/text.
  ptc.session.events.push({ type: 'agent-preset/selected', data: { agentPreset: 'chat' } })
  assert.equal(presetIdOfSession(ptc.session), 'chat')
  assert.equal(resolveEffectiveConfig(loadStore(), 'ptc-off', getRuntimeDefaults('ptc-off'), { presetId: 'chat' }).excluded, true)

  host.dispose()
  assert.equal(getRuntimeControls('std-off')?.triggerManualReview, undefined, 'dispose withdraws controls')
  assert.equal(hasHostRuntimeInstance(), false)
}

// ===========================================================================
// Subagent dirty tracking: a write by a subagent of an ENABLED root marks the
// root dirty and its turn-stopping review runs; a subagent of a DISABLED root
// allocates nothing and never reviews.
// ===========================================================================
{
  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-host-subagent-'))
  const host = createHostHarness(core.apply, { defaultEnabled: false, excludedPresets: ['chat'] }, { hostMode: true })
  writeAdvisorPreference({ scope: 'session', sessionId: 'sub-root-on', hasSelection: true, selection: { provider: 'primary', model: 'model-a' }, hasEnabled: true, enabled: true, intervention: 'hybrid' })
  const rootOn = host.makeAgent('sub-root-on', 'standard')
  const childOn = host.makeAgent('sub-child-on', 'standard', { parentSession: 'sub-root-on' })
  getRuntimeControls('sub-root-on').syncAllAgents()
  assert.deepEqual(host.agentTools(childOn), [], 'subagent gets no advisor tools')
  await host.on('tools/execute')({ agent: childOn, name: 'write', arguments: {} }, async () => ({ isError: false }))
  // Root is hybrid and dirty from the child's write: turn-stopping triggers a final review.
  const beforeCalls = host.calls
  await host.on('agent/turn-stopping')({ agent: rootOn, turn: 1 })
  assert.ok(host.calls > beforeCalls, 'enabled root reviews after a subagent write (dirty tracking works through the subagent)')
  // Disabled root: subagent write must not allocate state or trigger review.
  const rootOff = host.makeAgent('sub-root-off', 'standard')
  const childOff = host.makeAgent('sub-child-off', 'standard', { parentSession: 'sub-root-off' })
  await host.on('tools/execute')({ agent: childOff, name: 'write', arguments: {} }, async () => ({ isError: false }))
  const beforeOff = host.calls
  await host.on('agent/turn-stopping')({ agent: rootOff, turn: 1 })
  assert.equal(host.calls, beforeOff, 'disabled root never reviews after a subagent write')
  host.dispose()
  process.env.DSH_HOME = savedHome
}

// ===========================================================================
// Mid-session disable aborts an in-flight advisor call and clears live state.
// ===========================================================================
{
  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-host-abort-'))
  const host = createHostHarness(core.apply, { defaultEnabled: false, excludedPresets: ['chat'] }, { hostMode: true })
  writeAdvisorPreference({ scope: 'session', sessionId: 'abort-1', hasSelection: true, selection: { provider: 'primary', model: 'model-a' }, hasEnabled: true, enabled: true, intervention: 'on_demand' })
  let aborted = false
  let streamStarted = false
  host.llm.prepareCall = async (cfg) => ({
    config: { ...cfg, maxTokens: 1000 }, context: { contextWindow: 32000 }, inputModalities: ['text'],
    stream: async function* (opts) {
      streamStarted = true
      if (opts.signal?.aborted) { aborted = true; return }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 2000)
        opts.signal?.addEventListener('abort', () => { clearTimeout(timer); aborted = true; resolve() }, { once: true })
      })
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  const agent = host.makeAgent('abort-1', 'standard')
  getRuntimeControls('abort-1').syncAllAgents()
  const started = getRuntimeControls('abort-1').triggerManualReview('abort-1', {})
  assert.equal(started.ok, true)
  // Wait until the manual review is registered as running.
  for (let i = 0; i < 50 && state.getLiveStatus('abort-1')?.status !== 'running'; i += 1) await new Promise(r => setTimeout(r, 10))
  assert.equal(state.getLiveStatus('abort-1')?.status, 'running', 'review is in flight')
  for (let i = 0; i < 100 && !streamStarted; i += 1) await new Promise(r => setTimeout(r, 5))
  assert.equal(streamStarted, true, 'the model stream is active before disabling')
  writeAdvisorPreference({ scope: 'session', sessionId: 'abort-1', hasEnabled: true, enabled: false })
  getRuntimeControls('abort-1').syncAllAgents('abort-1')
  for (let i = 0; i < 100 && state.getLiveStatus('abort-1') !== undefined; i += 1) await new Promise(r => setTimeout(r, 10))
  assert.equal(aborted, true, 'in-flight call was aborted on disable')
  assert.equal(state.getLiveStatus('abort-1'), undefined, 'live status cleared on disable')
  assert.deepEqual(host.agentTools(agent), [])
  host.dispose()
  process.env.DSH_HOME = savedHome
}

// ===========================================================================
// Multi-preset concurrent isolation: Standard (enabled, Model A, on_demand),
// Minimal (enabled, Model B, proactive), PTC (disabled) at the same time.
// ===========================================================================
{
  // Use a fresh Host home so earlier preferences do not leak into this block.
  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-host-iso-'))
  const host = createHostHarness(core.apply, { defaultEnabled: false, excludedPresets: ['chat'] }, { hostMode: true })
  writeAdvisorPreference({ scope: 'session', sessionId: 'iso-std', hasSelection: true, selection: { provider: 'primary', model: 'model-a' }, hasEnabled: true, enabled: true, intervention: 'on_demand' })
  writeAdvisorPreference({ scope: 'session', sessionId: 'iso-min', hasSelection: true, selection: { provider: 'primary', model: 'model-b' }, hasEnabled: true, enabled: true, intervention: 'proactive' })
  const std = host.makeAgent('iso-std', 'standard')
  const min = host.makeAgent('iso-min', 'minimal')
  const ptc = host.makeAgent('iso-ptc', 'ptc')
  getRuntimeControls('iso-std').syncAllAgents()
  assert.deepEqual(host.agentTools(std), ['advisor_models', 'advisor_select', 'consult_advisor'])
  assert.deepEqual(host.agentTools(min), ['advisor_models', 'advisor_select'])
  assert.deepEqual(host.agentTools(ptc), [])
  assert.match(host.systemPromptService.textFor(std), /Advisor mode protocol/)
  assert.match(host.systemPromptService.textFor(min), /Advisor mode protocol/)
  assert.equal(host.systemPromptService.textFor(ptc), '')
  // Each enabled session reviews with its OWN configured model.
  const calls = []
  host.llm.prepareCall = async (cfg) => {
    calls.push(cfg)
    return {
      config: { ...cfg, maxTokens: cfg.maxTokens ?? 16384 }, context: { contextWindow: 32000 }, inputModalities: ['text'],
      stream: async function* () { yield { type: 'text-delta', index: 0, text: 'NO_CONCERNS' }; yield { type: 'finish', reason: { kind: 'stop' } } },
    }
  }
  const stdTools = host.included[0]
  await stdTools.get('consult_advisor').execute({ question: 'Isolation check.' }, execFor(std))
  assert.equal(calls[0].model, 'model-a', 'Standard session uses its own Model A')
  // Trigger a periodic review in Minimal through its own pre-step hook; it must use Model B.
  min.steer = msg => { min.steered.push(msg) }
  await host.on('agent/pre-step')({ agent: min, step: 1, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
  // Drive minimal's periodic review (proactive, interval 10): count writes then pre-step.
  for (let i = 0; i < 10; i += 1) {
    await host.on('tools/execute')({ agent: min, name: 'write', arguments: {} }, async () => ({ isError: false }))
  }
  const beforeMinimal = calls.length
  await host.on('agent/pre-step')({ agent: min, step: 2, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
  // Background periodic review runs detached; wait for the prepared call.
  for (let i = 0; i < 40 && calls.length === beforeMinimal; i += 1) await new Promise(resolve => setTimeout(resolve, 10))
  assert.ok(calls.length > beforeMinimal, 'proactive Minimal session started its periodic review')
  assert.equal(calls[calls.length - 1].model, 'model-b', 'Minimal periodic review used its own Model B')
  // PTC (disabled) review gate passed through without any call.
  const beforePtc = calls.length
  await host.on('agent/pre-step')({ agent: ptc, step: 1, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [] }))
  assert.equal(calls.length, beforePtc, 'disabled PTC session never calls the advisor')
  host.dispose()
  process.env.DSH_HOME = savedHome
}

// ===========================================================================
// Complete:true preset safety (chat / minimal) — the dynamic advisor prompt
// section never declares `complete: true`, so assembling a complete preset is
// safe; disabled chat returns '' and enabled minimal still sees the section.
// ===========================================================================
{
  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-host-complete-'))
  const host = createHostHarness(core.apply, { defaultEnabled: true, excludedPresets: ['chat'] }, { hostMode: true })
  // Simulate DSH's complete-section rule: if two complete sections were active it throws.
  const chat = host.makeAgent('complete-chat', 'chat')
  const minimal = host.makeAgent('complete-minimal', 'minimal')
  const def = host.promptSections.get('advisor-mode-protocol')
  const sectionsFor = agent => [
    { name: 'persona', complete: true, text: 'persona' },
    { name: 'advisor-mode-protocol', complete: def.complete === true, text: def.text({ agent }) },
  ].filter(s => s.text.length > 0)
  const completeSections = sectionsFor(chat).filter(s => s.complete === true)
  assert.equal(completeSections.length, 1, 'chat complete preset stays assembly-safe while advisor is excluded')
  assert.deepEqual(host.agentTools(chat), [])
  assert.equal(def.complete, undefined, 'dynamic advisor section is never complete:true')
  // Minimal (also a complete:true persona) can enable advisor: only one complete section remains.
  writeAdvisorPreference({ scope: 'session', sessionId: 'complete-minimal', hasEnabled: true, enabled: true })
  getRuntimeControls('complete-minimal').syncAllAgents()
  assert.deepEqual(host.agentTools(minimal), ['advisor_models', 'advisor_select', 'consult_advisor'])
  assert.equal(sectionsFor(minimal).filter(s => s.complete === true).length, 1)
  assert.match(def.text({ agent: minimal }), /Advisor mode protocol/)
  host.dispose()
  process.env.DSH_HOME = savedHome
}

// ===========================================================================
// DECOUPLE-2: duplicate-mount protection and complete:true safety
// ===========================================================================
{
  const sharedRoot = { name: 'fake-host-root' }
  const host = createHostHarness(core.apply, { defaultEnabled: false }, { hostMode: true, root: sharedRoot })
  const beforePrompt = host.promptSections.size
  const beforeCalls = host.included.length
  // A second Host-level mount on the same host root stands down.
  const duplicateHost = createHostHarness(core.apply, { defaultEnabled: true }, { hostMode: true, root: sharedRoot })
  assert.equal(duplicateHost.included.length, 0, 'duplicate Host mount registers no tools')
  assert.equal(duplicateHost.promptSections.size, 0, 'duplicate Host mount registers no prompt section')
  assert.ok((duplicateHost.warnings ?? []).some(w => /already mounted/i.test(w)))
  // A preset-scoped duplicate on the same root also stands down.
  const duplicatePreset = createHostHarness(core.apply, {}, { root: sharedRoot })
  assert.equal(duplicatePreset.included.length, 0)
  host.dispose()
}

// Reverse order: a preset-scoped instance mounts first, then a Host-level one
// arrives on the same host root. The preset instance must stand down cleanly.
{
  const sharedRoot = { name: 'reverse-host-root' }
  const presetFirst = createHostHarness(core.apply, {}, { root: sharedRoot })
  assert.equal(presetFirst.included.length, 1, 'preset-first instance registered its tools initially')
  assert.ok(presetFirst.promptSections.size > 0)
  const hostAfter = createHostHarness(core.apply, { defaultEnabled: false }, { hostMode: true, root: sharedRoot })
  assert.equal(presetFirst.included.length, 0, 'preset-first instance stood down when Host mount arrived')
  assert.equal(presetFirst.promptSections.size, 0, 'preset-first prompt section disposed')
  assert.equal(typeof presetFirst.on('agent/pre-step'), 'undefined', 'preset-first hooks disposed')
  assert.equal(hostAfter.included.length, 1, 'Host instance owns the tools')
  hostAfter.dispose()
  presetFirst.dispose()
}

// ===========================================================================
// DECOUPLE-3: systemPrompt section returns '' when disabled, MODE_PROTOCOL
// when enabled, carries retirement text, and does not set replacement.
// ===========================================================================
{
  const host = createHostHarness(core.apply, { defaultEnabled: false }, {})
  const def = host.promptSections.get('advisor-mode-protocol')
  assert.equal(typeof def.text, 'function')
  assert.equal(typeof def.retirement, 'string')
  assert.ok(def.retirement.length > 0)
  assert.equal(def.replacement, undefined, 'no replacement so DSH emits built-in notices both ways')
  const disabled = host.makeAgent('p-off', 'standard')
  const enabled = host.makeAgent('p-on', 'advisor')
  assert.equal(def.text({ agent: disabled }), '')
  assert.match(def.text({ agent: enabled }), /Advisor mode protocol/)
  assert.equal(def.text({}), '')
  host.dispose()
}

// ===========================================================================
// DECOUPLE-4: ui.js Host-mode state & select enabled toggle
// ===========================================================================
{
  const routes = new Map()
  const sessions = new Map()
  sessions.set('std-1', { header: { id: 'std-1', agentPreset: 'standard' }, snapshotEvents: () => [{ type: 'user/message', data: {} }] })
  sessions.set('chat-1', { header: { id: 'chat-1', agentPreset: 'chat' }, snapshotEvents: () => [{ type: 'user/message', data: {} }] })
  sessions.set('legacy-1', { header: { id: 'legacy-1', agentPreset: 'advisor' }, snapshotEvents: () => [{ type: 'user/message', data: {} }] })
  const uiCtx = {
    effect(fn) { fn(); return () => {} },
    get(name) {
      if (name === 'webServer') return { register: route => { routes.set(route.path, route); return () => {} } }
      if (name === 'sessions') return { get: id => sessions.get(id) }
      if (name === 'llm') return { listProviders: () => [{ id: 'mock', name: 'Mock' }], listModels: async () => [{ id: 'm4', name: 'M4' }], resolveModelInfo: async (provider, model) => ({ provider, id: model, reasoning: { efforts: [] } }) }
      return undefined
    },
  }
  const { apply: applyUi } = await import('../ui.js')
  // Publish a Host-level instance with defaults via the real core? Simpler:
  // register a hostMounted runtime instance to simulate a live Host mount.
  const release = state.registerRuntimeInstance({ hostMounted: true, defaults: { defaultEnabled: false, excludedPresets: ['chat'], timeoutSeconds: 90 }, controls: { syncAllAgents() {} }, hasSession: () => false })
  applyUi(uiCtx)
  const call = async (path, req) => {
    let body
    let status = 0
    await routes.get(path).handler(req, { writeHead(code) { status = code }, end(v) { body = v } })
    const parsed = JSON.parse(body)
    parsed.status = status
    return parsed
  }
  const getState = id => call('/api/advisor-mode/state', { method: 'GET', url: `/api/advisor-mode/state?sessionId=${id}&providers=0`, headers: {}, socket: { remoteAddress: '127.0.0.1' } })
  const select = (payload) => call('/api/advisor-mode/select', { method: 'POST', url: '/api/advisor-mode/select', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:1', host: '127.0.0.1:1' }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(payload)) } })
  let st = await getState('std-1')
  assert.equal(st.hostMounted, true)
  assert.equal(st.available, true, 'standard preset is available in Host mode')
  assert.equal(st.enabled, false, 'standard is off by default')
  assert.equal(st.active, true, 'active stays the compat alias for available')
  assert.equal(st.defaultEnabled, false)
  assert.deepEqual(st.excludedPresets, ['chat'])
  const chat = await getState('chat-1')
  assert.equal(chat.available, false, 'chat preset excluded')
  assert.equal(chat.enabled, false)
  const legacy = await getState('legacy-1')
  assert.equal(legacy.available, true)
  assert.equal(legacy.enabled, true, 'legacy advisor preset defaults on under Host mode')
  // Choose a model on standard: saved, still off until enabled explicitly.
  let res = await select({ sessionId: 'std-1', provider: 'mock', model: 'm4' })
  assert.equal(res.status, 200)
  assert.equal(res.selection.model, 'm4')
  st = await getState('std-1')
  assert.equal(st.selection.model, 'm4')
  assert.equal(st.enabled, false)
  // Explicit enable true -> enabled without changing selection.
  res = await select({ sessionId: 'std-1', enabled: true })
  assert.equal(res.status, 200)
  assert.equal(res.enabled, true)
  st = await getState('std-1')
  assert.equal(st.enabled, true)
  assert.equal(st.selection.model, 'm4')
  // Explicit disable false keeps the model.
  res = await select({ sessionId: 'std-1', enabled: false })
  assert.equal(res.status, 200)
  assert.equal(res.enabled, false)
  assert.equal(res.selection.model, 'm4', 'disable keeps the chosen model')
  // Invalid type is rejected.
  res = await select({ sessionId: 'std-1', enabled: 'yes' })
  assert.equal(res.status, 400)
  // Reset restores global default (off at Host level).
  res = await select({ sessionId: 'std-1', enabled: true })
  assert.equal(res.enabled, true)
  res = await select({ sessionId: 'std-1', reset: true })
  assert.equal(res.status, 200)
  assert.equal(res.enabled, false)
  release()
  // After the Host runtime unloads (legacy preset-only mode), /state and
  // /select agree: only the built-in advisor preset is available.
  st = await getState('std-1')
  assert.equal(st.hostMounted, false)
  assert.equal(st.available, false, 'standard is unavailable without a Host runtime')
  const legacyState = await getState('legacy-1')
  assert.equal(legacyState.hostMounted, false)
  assert.equal(legacyState.available, true, 'legacy advisor preset stays available without a Host runtime')
  assert.equal(legacyState.enabled, true)
  res = await select({ sessionId: 'legacy-1', enabled: false })
  assert.equal(res.status, 200)
  assert.equal(res.available, true, 'POST /select reports available true for the legacy advisor preset')
  assert.equal(res.enabled, false)
  res = await select({ sessionId: 'legacy-1', enabled: true })
  assert.equal(res.available, true)
  assert.equal(res.enabled, true)
  const stdRes = await select({ sessionId: 'std-1', enabled: true })
  assert.equal(stdRes.available, false, 'POST /select reports available false for non-advisor preset without Host runtime')
}

// ===========================================================================
// DECOUPLE-5/6: client.js Host-mode cross-preset one-click toggle & visibility
// ===========================================================================
{
  const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let registeredModule
  globalThis.EventSource = class { constructor(url) { this.url = url } addEventListener() {} close() {} }
  const windowStub = {
    __ModuleLoader__: { load(mod) { registeredModule = mod } },
    setInterval: () => 1, clearInterval: () => {}, setTimeout: () => 1, clearTimeout: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, focus: () => {},
  }
  globalThis.window = windowStub
  globalThis.document = { visibilityState: 'visible', hidden: false, body: {}, head: { appendChild: () => {} }, createElement: () => ({ setAttribute: () => {}, textContent: '', remove: () => {}, style: {}, click() {} }) }
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })
  globalThis.Notification = undefined
  const responses = new Map()
  const selectCalls = []
  globalThis.fetch = async (url, init) => {
    const textUrl = String(url)
    if (textUrl.includes('/api/advisor-mode/select')) {
      const payload = JSON.parse(init.body)
      selectCalls.push(payload)
      const sid = payload.sessionId ?? 'blank'
      const prev = responses.get(sid) ?? {}
      const next = { ...prev, ...payload, selection: payload.clear ? null : (payload.provider ? { provider: payload.provider, model: payload.model } : prev.selection) }
      if (typeof payload.enabled === 'boolean') {
        if (payload.scope === 'global') {
          next.globalEnabled = payload.enabled
          next.enabled = payload.enabled
          // global change also affects other sessions inheriting it
          for (const [otherId, other] of responses) {
            if (otherId !== sid && other && typeof other === 'object') other.globalEnabled = payload.enabled
          }
        } else {
          next.enabled = payload.enabled
        }
      }
      delete next.sessionId
      responses.set(sid, next)
      return { ok: true, status: 200, json: async () => next }
    }
    const sid = decodeURIComponent(/sessionId=([^&]+)/.exec(textUrl)?.[1] ?? '')
    const state = responses.get(sid)
    return { ok: true, status: 200, json: async () => (state ?? {}) }
  }
  vm.runInThisContext(clientSource, { filename: 'client.js' })
  // Stateful hook stub keyed by the calling hook's source location in
  // client.js, so nested function-component renders share consistent state.
  const hookState = new Map()
  const hookKey = () => {
    const stack = new Error().stack ?? ''
    for (const line of stack.split('\n')) {
      const m = /client\.js:(\d+):(\d+)/.exec(line)
      if (m) return `${m[1]}:${m[2]}`
    }
    return 'anonymous'
  }
  const ReactStub = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: init => {
      const key = hookKey()
      if (!hookState.has(key)) hookState.set(key, typeof init === 'function' ? init() : init)
      const setter = value => {
        hookState.set(key, typeof value === 'function' ? value(hookState.get(key)) : value)
      }
      return [hookState.get(key), setter]
    },
    useEffect: fn => { fn() },
    useMemo: fn => fn(),
    useRef: init => ({ current: init }),
    useCallback: fn => fn,
  }
  const renderCast = (node) => node.type(node.props)
  const plugin = registeredModule.factory(id => id === 'react' ? ReactStub : id === 'react-dom' ? { createPortal: n => n } : null)
  const slots = new Map()
  const sessionsMap = {}
  const ctx = {
    slots: { inject(n, f) { return f() }, register(opts, component) { slots.set(opts.name, { opts, component }); return () => {} } },
    effect(fn) { return fn() ?? (() => {}) }, inject() {},
    get(service) {
      if (service === 'sessions') return { list: { getSnapshot: () => ({ byId: sessionsMap }), subscribe: () => () => {} }, subagentAddress: () => undefined }
      if (service === 'locale') return { getLocale: () => ({ active: 'zh-CN' }), subscribe: () => () => {} }
      return undefined
    },
  }
  const commands = new Map()
  // Re-apply with a commandUi service to inspect /advisor availability/options.
  ctx.get = (function (orig) {
    return function (service) {
      if (service === 'commandUi') return { register(c) { commands.set(c.name, c); return () => {} } }
      return orig.call(this, service)
    }
  })(ctx.get)
  ctx.inject = (deps, fn) => { if (deps.includes('commandUi')) fn(ctx) }
  plugin.apply(ctx)
  const store = window.__dshAdvisorStore
  const collectText = (node, acc = []) => { if (node == null) return acc; if (typeof node === 'string' || typeof node === 'number') { acc.push(String(node)); return acc } if (Array.isArray(node)) { node.forEach(n => collectText(n, acc)); return acc } if (typeof node.type === 'function') return collectText(node.type(node.props), acc); (node.children ?? []).forEach(n => collectText(n, acc)); return acc }
  const findAll = (node, pred, acc = []) => { if (!node || typeof node === 'string') return acc; if (Array.isArray(node)) { node.forEach(n => findAll(n, pred, acc)); return acc } if (pred(node)) acc.push(node); (node.children ?? []).forEach(n => findAll(n, pred, acc)); return acc }
  const baseHost = (overrides = {}) => ({ active: true, available: true, enabled: false, hostMounted: true, defaultEnabled: false, excludedPresets: ['chat'], isBlank: false, selection: { provider: 'mock', model: 'm4' }, intervention: 'on_demand', reviewEverySteps: 10, selectionScope: 'global', providers: [{ provider: 'mock', name: 'Mock', models: [{ model: 'm4', name: 'M4' }] }], ...overrides })
  sessionsMap['std-host'] = { id: 'std-host', blank: false, projectionValues: { agentPreset: 'standard' } }
  sessionsMap['chat-host'] = { id: 'chat-host', blank: false, projectionValues: { agentPreset: 'chat' } }
  sessionsMap['hero-host'] = { id: 'hero-host', blank: true, projectionValues: { agentPreset: 'standard' } }
  responses.set('std-host', baseHost())
  responses.set('chat-host', baseHost({ available: false, enabled: false }))
  responses.set('hero-host', baseHost({ isBlank: true, enabled: false }))
  // Count EventSource creations and poll timers while disabled sessions mount.
  let eventSourceCreates = 0
  let intervalCreates = 0
  const originalSetInterval = globalThis.window.setInterval
  globalThis.window.setInterval = (...args) => { intervalCreates += 1; return originalSetInterval(...args) }
  globalThis.EventSource = class { constructor(url) { eventSourceCreates += 1; this.url = url } addEventListener() {} close() {} }
  await store.load('std-host', false, true)
  await store.load('chat-host', false, true)
  await store.load('hero-host', false, true)
  const headerReg = slots.get('conversation.session.header.actions')
  const heroReg = slots.get('conversation.hero.options')
  const modelReg = slots.get('conversation.input.model.options')
  // Disabled Standard conversation: header pill hidden, but model menu entry visible showing Off.
  assert.equal(eventSourceCreates, 0, 'loading and rendering disabled sessions creates no EventSource')
  const stdHeader = headerReg.component({ ...headerReg.opts.inject('std-host') })
  assert.equal(stdHeader.children[0].type(stdHeader.children[0].props), null, 'disabled session shows no header pill')
  assert.equal(eventSourceCreates, 0, 'rendering a disabled session header creates no EventSource')
  assert.equal(intervalCreates, 0, 'disabled session starts no poll/status timer')
  const menuStd = modelReg.component({ ...modelReg.opts.inject('std-host'), locked: false, dismiss() {} })
  const menuStdEl = menuStd.type(menuStd.props)
  assert.equal(menuStdEl.type, 'button', 'model menu always offers the advisor entry on available presets')
  assert.match(collectText(menuStdEl).join(' '), /已关闭/)
  // Excluded chat: no menu entry.
  const menuChat = modelReg.component({ ...modelReg.opts.inject('chat-host'), locked: false, dismiss() {} })
  assert.equal(menuChat.type(menuChat.props), null, 'chat preset is excluded')
  // Blank Standard hero: low-interference toggle shows 顾问 · 已关闭.
  const heroEl = heroReg.component({ ...heroReg.opts.inject('hero-host') }).children[0]
  const heroPill = heroEl.type(heroEl.props)
  assert.equal(heroPill.type, 'button')
  assert.equal(heroPill.props['data-disabled'], true)
  assert.match(collectText(heroPill).join(' '), /已关闭/)
  // /advisor available on Standard and can enable quickly.
  const cmd = commands.get('advisor')
  assert.equal(typeof cmd, 'object')
  assert.equal(cmd.available({ sessionId: 'hero-host' }), true, '/advisor is available on Standard')
  assert.equal(cmd.available({ sessionId: 'chat-host' }), false, '/advisor hidden on chat')
  const optsBefore = await cmd.ui.options({ sessionId: 'std-host' })
  assert.ok(optsBefore.some(o => o.id === '__open_dialog__'))
  assert.ok(optsBefore.some(o => o.id === '__enable__'))
  assert.ok(!optsBefore.some(o => o.id === '__disable__'))
  await cmd.ui.onSelect({ id: '__enable__' }, { sessionId: 'std-host' })
  assert.ok(selectCalls.some(call => call.sessionId === 'std-host' && call.enabled === true))
  assert.equal(store.sessionStatus('std-host').enabled, true)
  // Enabled Standard: header pill appears; dialog shows disable confirmation.
  const enabledHeader = headerReg.component({ ...headerReg.opts.inject('std-host') })
  assert.equal(enabledHeader.children[0].type(enabledHeader.children[0].props).type, 'button', 'enabled session shows header pill')
  const optsEnabled = await cmd.ui.options({ sessionId: 'std-host' })
  assert.ok(optsEnabled.some(o => o.id === '__disable__'))
  assert.ok(!optsEnabled.some(o => o.id === '__enable__'))
  store.openDialog('std-host', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  const dialogHost = headerReg.component({ ...headerReg.opts.inject('std-host') }).children[2]
  const dialog = renderCast(dialogHost)
  // v1.3.0 (UI-03): the top status bar carries the state summary + a switch.
  const statusBar = findAll(dialog, n => n.props?.['data-adv-statusbar'] === true)[0]
  assert.ok(statusBar, 'dialog renders the fixed status summary bar')
  assert.match(collectText(statusBar).join(''), /已开启/)
  assert.match(collectText(statusBar).join(''), /M4/)
  const toggle = findAll(statusBar, n => n.props?.role === 'switch')[0]
  assert.ok(toggle, 'enabled dialog renders an explicit switch')
  assert.equal(toggle.props['aria-checked'], true)
  assert.equal(toggle.props['aria-label'], '启用顾问')
  // v1.3.0 (UI-06): an active Host chat only shows the secondary also-default
  // checkbox — the global default entry belongs to the home / new-chat screen.
  assert.equal(findAll(dialog, n => n.props?.className === 'dsh-adv-default-enable-toggle').length, 0, 'active chat hides the home-only global default checkbox')
  const alsoDefault = findAll(dialog, n => n.props?.className === 'dsh-adv-also-default-toggle')[0]
  assert.ok(alsoDefault, 'active Host chat shows the single secondary also-default checkbox')
  assert.equal(alsoDefault.props.checked, false)
  assert.doesNotMatch(collectText(dialog).join('|'), /默认仅应用于当前对话/)
  assert.doesNotMatch(collectText(dialog).join('|'), /对话前 · 将保存/)

  // v1.3.1 (UI-10): cards switch the intervention mode and the stepper is a
  // real draft editor — clearing a field keeps it empty, Escape reverts only
  // the draft (dialog stays open), blur commits the typed value.
  const renderStdDialog = () => renderCast(headerReg.component({ ...headerReg.opts.inject('std-host') }).children[2])
  const findStepperInput = (root) => findAll(root, n => n.type === 'input' && n.props?.className === 'dsh-adv-int-input')[0]
  let liveDialog = renderStdDialog()
  const proactiveCard = findAll(liveDialog, n => n.props?.role === 'radio')
    .find(n => collectText(n).join('').includes('定期审阅'))
  assert.ok(proactiveCard, 'v1.3.1 intervention cards render as radios')
  proactiveCard.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 40))
  liveDialog = renderStdDialog()
  const checkedRadio = findAll(liveDialog, n => n.props?.role === 'radio' && n.props['aria-checked'] === true)[0]
  assert.ok(checkedRadio && collectText(checkedRadio).join('').includes('定期审阅'), 'clicking the card moves the checked state')
  let liveInput = findStepperInput(liveDialog)
  assert.ok(liveInput, 'choosing periodic review reveals the interval stepper')
  assert.equal(liveInput.props.value, '10')
  // Clear the field: '' must be a real draft, not the "not editing" sentinel.
  liveInput.props.onChange({ target: { value: '' } })
  liveDialog = renderStdDialog()
  liveInput = findStepperInput(liveDialog)
  assert.equal(liveInput.props.value, '', 'a cleared stepper draft stays empty while editing')
  // Escape reverts the draft instead of closing the whole dialog.
  let escapeDefaultPrevented = false
  let escapeStopped = false
  liveInput.props.onKeyDown({
    key: 'Escape',
    preventDefault: () => { escapeDefaultPrevented = true },
    stopPropagation: () => { escapeStopped = true },
    nativeEvent: { stopImmediatePropagation: () => {} },
  })
  assert.equal(escapeDefaultPrevented, true, 'Escape on an active draft prevents the default action')
  assert.equal(escapeStopped, true, 'Escape on an active draft does not bubble to the dialog close handler')
  assert.equal(store.getDialog().open, true, 'the dialog stays open after Escape reverts an interval draft')
  liveDialog = renderStdDialog()
  liveInput = findStepperInput(liveDialog)
  assert.equal(liveInput.props.value, '10', 'Escape restores the saved interval')
  // Typing a value and blurring commits it (no Apply button).
  liveInput.props.onChange({ target: { value: '12' } })
  liveDialog = renderStdDialog()
  liveInput = findStepperInput(liveDialog)
  assert.equal(liveInput.props.value, '12', 'the typed draft is shown')
  liveInput.props.onBlur()
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(store.sessionStatus('std-host').reviewEverySteps, 12, 'blur commits the typed interval')
  liveDialog = renderStdDialog()
  liveInput = findStepperInput(liveDialog)
  assert.equal(liveInput.props.value, '12', 'the committed interval is shown after the round trip')

  // v1.3.2 (UI-13): search filters the catalogue, first Escape clears the
  // query without closing the dialog, and arrow/Enter selection keeps working.
  store.setDialogView('models')
  let searchDialog = renderStdDialog()
  const findSearchInput = (root) => findAll(root, n => n.type === 'input' && n.props?.type === 'search')[0]
  let searchInput = findSearchInput(searchDialog)
  assert.ok(searchInput, 'the model view renders the search input')
  assert.equal(collectText(findAll(searchDialog, n => n.props?.className === 'dsh-adv-search-meta')[0]).join(''), '1 个模型 · 1 个提供方')
  searchInput.props.onChange({ target: { value: 'zzz' } })
  searchDialog = renderStdDialog()
  searchInput = findSearchInput(searchDialog)
  assert.equal(searchInput.props.value, 'zzz', 'the search query is controlled')
  assert.equal(collectText(findAll(searchDialog, n => n.props?.className === 'dsh-adv-search-meta')[0]).join(''), '0 个模型 · 0 个提供方')
  assert.equal(collectText(searchDialog).join('|').includes('没有匹配的模型。'), true, 'no-match state is rendered')
  assert.ok(findAll(searchDialog, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-search-clear')).length === 1, 'the clear button appears for a non-empty query')
  let searchEscapePrevented = false
  let searchEscapeStopped = false
  searchInput.props.onKeyDown({
    key: 'Escape',
    preventDefault: () => { searchEscapePrevented = true },
    stopPropagation: () => { searchEscapeStopped = true },
    nativeEvent: { stopImmediatePropagation: () => {} },
  })
  assert.equal(searchEscapePrevented, true, 'first Escape in the search prevents the dialog close')
  assert.equal(searchEscapeStopped, true, 'first Escape does not bubble to the window key handler')
  assert.equal(store.getDialog().open, true, 'the dialog stays open when Escape clears the search')
  searchDialog = renderStdDialog()
  searchInput = findSearchInput(searchDialog)
  assert.equal(searchInput.props.value, '', 'the first Escape cleared the search query')
  assert.equal(collectText(findAll(searchDialog, n => n.props?.className === 'dsh-adv-search-meta')[0]).join(''), '1 个模型 · 1 个提供方')
  // With an empty query the input leaves Escape to the dialog (second press closes).
  let emptyEscapePrevented = false
  let emptyEscapeStopped = false
  searchInput.props.onKeyDown({
    key: 'Escape',
    preventDefault: () => { emptyEscapePrevented = true },
    stopPropagation: () => { emptyEscapeStopped = true },
    nativeEvent: { stopImmediatePropagation: () => {} },
  })
  assert.equal(emptyEscapePrevented, false, 'an empty search does not swallow Escape')
  assert.equal(emptyEscapeStopped, false)
  // ArrowDown highlights the first row; Enter selects it (raw effort values untouched).
  searchInput.props.onKeyDown({ key: 'ArrowDown', preventDefault: () => {} })
  searchDialog = renderStdDialog()
  assert.ok(findAll(searchDialog, n => n.props?.['data-active'] === true).length >= 1, 'ArrowDown activates keyboard highlight')
  const selectCountBefore = selectCalls.length
  searchInput = findSearchInput(searchDialog)
  searchInput.props.onKeyDown({ key: 'Enter', preventDefault: () => {} })
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.ok(selectCalls.length > selectCountBefore, 'Enter on the highlighted row selects the model')
  assert.equal(selectCalls[selectCalls.length - 1].sessionId, 'std-host')
  assert.equal(selectCalls[selectCalls.length - 1].model, 'm4')

  // v1.3.0 fix: toggling the switch off while the model view is open returns
  // to the overview so the confirmation banner becomes visible there.
  store.setDialogView('models')
  const modelDialog = renderCast(headerReg.component({ ...headerReg.opts.inject('std-host') }).children[2])
  assert.equal(store.getDialogView(), 'models')
  const modelSwitch = findAll(modelDialog, n => n.props?.role === 'switch')[0]
  assert.ok(modelSwitch, 'the model view keeps the status-bar switch visible')
  modelSwitch.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(store.getDialogView(), 'overview', 'toggling off from the model view returns to the overview for confirmation')
  const dialog2Host = headerReg.component({ ...headerReg.opts.inject('std-host') }).children[2]
  const dialog2 = renderCast(dialog2Host)
  const confirmBox = findAll(dialog2, n => n.props?.className === 'dsh-adv-disable-confirm')[0]
  assert.ok(confirmBox, 'mid-conversation disable shows a gentle confirmation')
  assert.match(collectText(confirmBox).join(''), /提示词缓存/)
  const confirmYes = findAll(confirmBox, n => n.props?.className === 'dsh-adv-btn dsh-adv-disable-confirm-yes')[0]
  confirmYes.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(selectCalls.some(call => call.sessionId === 'std-host' && call.enabled === false))
  assert.equal(store.sessionStatus('std-host').enabled, false)
  assert.equal(store.sessionStatus('std-host').selection.model, 'm4')

  // v1.3.3 (UI-17 / UI-18 / UI-19): the same session moves off → on → running
  // → clean without remounting; the pill, review button and two-line dock all
  // follow the injected live state.
  await cmd.ui.onSelect({ id: '__enable__' }, { sessionId: 'std-host' })
  assert.equal(store.sessionStatus('std-host').enabled, true, 'the session is enabled again for the live-state checks')
  const renderStdHeader = () => headerReg.component({ ...headerReg.opts.inject('std-host') })
  let stdPill = renderStdHeader().children[0].type(renderStdHeader().children[0].props)
  assert.equal(stdPill.props['data-state'], 'on')
  let stdReview = renderStdHeader().children[1].type(renderStdHeader().children[1].props)
  assert.equal(stdReview.props['aria-label'], '立即审阅')
  store.injectLive('std-host', { status: 'running', kind: 'manual', provider: 'mock', model: 'm4', startedAt: Date.now() - 4000, updatedAt: Date.now() })
  stdPill = renderStdHeader().children[0].type(renderStdHeader().children[0].props)
  assert.equal(stdPill.props['data-state'], 'running')
  assert.equal(stdPill.props['data-running'], true)
  assert.match(collectText(stdPill).join('|'), /顾问手动审阅中/)
  assert.equal(renderStdHeader().children[1].type(renderStdHeader().children[1].props), null, 'review now hides while running')
  const dockReg = slots.get('conversation.input.dock')
  const renderStdDock = () => renderCast(dockReg.component({ ...dockReg.opts.inject('std-host') }).children[0])
  const stdRunDock = renderStdDock()
  assert.equal(stdRunDock.props.role, 'status')
  assert.equal(stdRunDock.props['data-state'], 'running')
  assert.match(collectText(stdRunDock).join('|'), /顾问手动审阅中/)
  assert.match(collectText(stdRunDock).join('|'), /m4/)
  assert.ok(findAll(stdRunDock, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-dock-cancel')).length === 1, 'cancel stays mounted in the stateful render')
  // Settled clean: pill back to on, review returns, dock turns success.
  store.injectLive('std-host', { status: 'no_concerns', kind: 'manual', provider: 'mock', model: 'm4', updatedAt: Date.now() })
  stdPill = renderStdHeader().children[0].type(renderStdHeader().children[0].props)
  assert.equal(stdPill.props['data-state'], 'on')
  const stdReviewVNode = renderStdHeader().children[1]
  const stdReviewBack = stdReviewVNode.type(stdReviewVNode.props)
  assert.equal(stdReviewBack.props['aria-label'], '立即审阅')
  const stdDoneDock = renderStdDock()
  assert.equal(stdDoneDock.props['data-state'], 'no_concerns')
  assert.match(collectText(stdDoneDock).join('|'), /顾问手动审阅：没有发现问题/)
  // Clicking review flips the icon button into its busy spinner state, then back.
  stdReviewBack.props.onClick()
  const stdBusyReview = renderStdHeader().children[1].type(renderStdHeader().children[1].props)
  assert.equal(stdBusyReview.props['aria-busy'], 'true', 'review now exposes aria-busy while the POST is in flight')
  assert.equal(stdBusyReview.props.disabled, true)
  await new Promise(resolve => setTimeout(resolve, 20))
  const stdIdleReview = renderStdHeader().children[1].type(renderStdHeader().children[1].props)
  assert.notEqual(stdIdleReview.props['aria-busy'], 'true', 'review now returns to idle after the request settles')
}


// ===========================================================================
// Blank-session primary toggle is per-session (not global); the global default
// checkbox writes scope:'global' explicitly.
// ===========================================================================
{
  // Fresh client VM with a blank Standard session.
  let reg2
  globalThis.window = {
    __ModuleLoader__: { load(mod) { reg2 = mod } },
    setInterval: () => 1, clearInterval: () => {}, setTimeout: () => 1, clearTimeout: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, focus: () => {},
  }
  globalThis.document = { visibilityState: 'visible', hidden: false, body: {}, head: { appendChild: () => {} }, createElement: () => ({ setAttribute: () => {}, textContent: '', remove: () => {}, style: {}, click() {} }) }
  const calls2 = []
  const store2 = new Map()
  store2.set('blank-2', { active: true, available: true, enabled: false, hostMounted: true, defaultEnabled: false, globalEnabled: false, excludedPresets: ['chat'], isBlank: true, selection: { provider: 'mock', model: 'm4' }, intervention: 'on_demand', reviewEverySteps: 10, providers: [{ provider: 'mock', name: 'Mock', models: [{ model: 'm4', name: 'M4' }] }] })
  globalThis.fetch = async (url, init) => {
    const textUrl = String(url)
    if (textUrl.includes('/api/advisor-mode/select')) {
      const payload = JSON.parse(init.body); calls2.push(payload)
      const prev = store2.get(payload.sessionId) ?? {}
      const next = { ...prev, ...payload }
      if (payload.scope === 'session') next.enabled = payload.enabled
      if (payload.scope === 'global') next.globalEnabled = payload.enabled
      delete next.sessionId; store2.set(payload.sessionId, next)
      return { ok: true, status: 200, json: async () => next }
    }
    const sid = decodeURIComponent(/sessionId=([^&]+)/.exec(textUrl)?.[1] ?? '')
    return { ok: true, status: 200, json: async () => store2.get(sid) ?? {} }
  }
  vm.runInThisContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), { filename: 'client.js' })
  const hookState2 = new Map()
  const hookKey2 = () => { const stack = new Error().stack ?? ''; for (const line of stack.split('\n')) { const m = /client\.js:(\d+):(\d+)/.exec(line); if (m) return `${m[1]}:${m[2]}` } return 'a' }
  const R2 = { Fragment: Symbol('Fragment'), createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }), useState: init => { const key = hookKey2(); if (!hookState2.has(key)) hookState2.set(key, typeof init === 'function' ? init() : init); return [hookState2.get(key), v => hookState2.set(key, typeof v === 'function' ? v(hookState2.get(key)) : v)] }, useEffect: fn => { fn() }, useMemo: fn => fn(), useRef: init => ({ current: init }), useCallback: fn => fn }
  const plugin2 = reg2.factory(id => id === 'react' ? R2 : id === 'react-dom' ? { createPortal: n => n } : null)
  const slots2 = new Map()
  const cmds2 = new Map()
  const ctx2 = {
    slots: { inject(n, f) { return f() }, register(opts, component) { slots2.set(opts.name, { opts, component }); return () => {} } },
    effect(fn) { return fn() ?? (() => {}) },
    inject(deps, fn) { if (deps.includes('commandUi')) fn(ctx2) },
    get(service) {
      if (service === 'sessions') return { list: { getSnapshot: () => ({ byId: { 'blank-2': { id: 'blank-2', blank: true, projectionValues: { agentPreset: 'standard' } } } }), subscribe: () => () => {} }, subagentAddress: () => undefined }
      if (service === 'locale') return { getLocale: () => ({ active: 'zh-CN' }), subscribe: () => () => {} }
      if (service === 'commandUi') return { register(c) { cmds2.set(c.name, c); return () => {} } }
      return undefined
    },
  }
  plugin2.apply(ctx2)
  const store2Obj = window.__dshAdvisorStore
  const collect = (node, acc = []) => { if (node == null) return acc; if (typeof node === 'string' || typeof node === 'number') { acc.push(String(node)); return acc } if (Array.isArray(node)) { node.forEach(n => collect(n, acc)); return acc } if (typeof node.type === 'function') return collect(node.type(node.props), acc); (node.children ?? []).forEach(n => collect(n, acc)); return acc }
  const findAll2 = (node, pred, acc = []) => { if (!node || typeof node === 'string') return acc; if (Array.isArray(node)) { node.forEach(n => findAll2(n, pred, acc)); return acc } if (pred(node)) acc.push(node); (node.children ?? []).forEach(n => findAll2(n, pred, acc)); return acc }
  await store2Obj.load('blank-2', false, true)
  const hero2 = slots2.get('conversation.hero.options')
  // Open dialog from the hero pill and toggle enable.
  const pillEl = hero2.component({ ...hero2.opts.inject('blank-2') }).children[0]
  pillEl.type(pillEl.props).props.onClick()
  await new Promise(r => setTimeout(r, 0))
  const hostEl = hero2.component({ ...hero2.opts.inject('blank-2') }).children[1]
  const dialog = hostEl.type(hostEl.props)
  const toggle2 = findAll2(dialog, n => n.props?.className === 'dsh-adv-btn dsh-adv-primary dsh-adv-enable-cta')[0]
  assert.ok(toggle2, 'blank session dialog has the primary enable action while the advisor is off')
  toggle2.props.onClick()
  await new Promise(r => setTimeout(r, 0))
  assert.ok(calls2.some(c => c.sessionId === 'blank-2' && c.enabled === true && c.scope === 'session'), 'blank-session primary toggle writes scope:session, not global')
  assert.ok(!calls2.some(c => c.scope === 'global'), 'primary toggle never changes the global default')
  // The global default checkbox exists on blank sessions and writes scope:global explicitly.
  const hostEl2 = hero2.component({ ...hero2.opts.inject('blank-2') }).children[1]
  const dialog2 = hostEl2.type(hostEl2.props)
  const defaultCb2 = findAll2(dialog2, n => n.props?.className === 'dsh-adv-default-enable-toggle')[0]
  assert.ok(defaultCb2, 'blank session renders the global default checkbox')
  defaultCb2.props.onChange({ target: { checked: true } })
  await new Promise(r => setTimeout(r, 0))
  assert.ok(calls2.some(c => c.scope === 'global' && c.enabled === true), 'global checkbox writes enabled with scope:global')
  // /advisor enable/disable on blank session also uses session scope.
  const cmd2 = cmds2.get('advisor')
  await cmd2.ui.onSelect({ id: '__enable__' }, { sessionId: 'blank-2' })
  const lastCall = calls2[calls2.length - 1]
  assert.equal(lastCall.sessionId, 'blank-2')
  assert.equal(lastCall.enabled, true)
  assert.equal(lastCall.scope, 'session', '/advisor enable applies to the blank session scope')
}
console.log('advisor-mode v1.1.0 Host-level decoupling tests passed')
