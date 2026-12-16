import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-trust-test-'))

const { apply } = await import('../core.js')
const { normalizeUntrustedProviders, isUntrustedRoute, trustPolicy, RESTRICTED_ROUTE_NOTE } = await import('../trust.js')
const { getLiveStatus, setRuntimeDefaults } = await import('../state.js')

// ---------------------------------------------------------------------------
// Pure matching rules
// ---------------------------------------------------------------------------
assert.deepEqual(normalizeUntrustedProviders([' OpenRouter ', 'openrouter', 'openrouter/*', 42, '', '  ']), ['openrouter', 'openrouter/*'])
assert.deepEqual(normalizeUntrustedProviders('acme'), ['acme'])
assert.deepEqual(normalizeUntrustedProviders(undefined), [])
assert.deepEqual(normalizeUntrustedProviders({}), [])
assert.equal(normalizeUntrustedProviders(['x'.repeat(500)])[0].length, 200)

const rules = ['openrouter', 'acme/deepseek-*', 'local/llama', 'evil:*', '*']
assert.equal(isUntrustedRoute({ provider: 'openrouter', model: 'anything' }, ['openrouter']), true, 'provider-level rule matches every model')
assert.equal(isUntrustedRoute({ provider: 'OpenRouter', model: 'x' }, ['openrouter']), true, 'case-insensitive')
assert.equal(isUntrustedRoute({ provider: 'openrouter', model: 'x' }, ['openrouter/*']), true)
assert.equal(isUntrustedRoute({ provider: 'openrouter', model: 'x' }, ['openrouter:*']), true)
assert.equal(isUntrustedRoute({ provider: 'openrouter', model: 'x' }, ['other']), false)
assert.equal(isUntrustedRoute({ provider: 'acme', model: 'deepseek-r1' }, ['acme/deepseek-*']), true, 'model prefix wildcard')
assert.equal(isUntrustedRoute({ provider: 'acme', model: 'claude' }, ['acme/deepseek-*']), false)
assert.equal(isUntrustedRoute({ provider: 'local', model: 'llama' }, ['local/llama']), true, 'exact provider/model')
assert.equal(isUntrustedRoute({ provider: 'local', model: 'llama2' }, ['local/llama']), false)
assert.equal(isUntrustedRoute({ provider: 'bedrock', model: 'anthropic/claude' }, ['bedrock/anthropic/claude']), true, 'model ids containing a slash')
assert.equal(isUntrustedRoute({ provider: 'anything', model: 'm' }, ['*']), true, 'global wildcard')
assert.equal(isUntrustedRoute({ provider: 'anything', model: 'm', untrusted: true }, []), true, 'per-route flag')
assert.equal(isUntrustedRoute(null, ['*']), false)
assert.equal(isUntrustedRoute(undefined, ['*']), false)
assert.equal(isUntrustedRoute({ provider: 'x', model: 'y' }, rules), true)
// Raw (non-normalized) rules are accepted defensively.
assert.equal(isUntrustedRoute({ provider: 'openrouter', model: 'x' }, [' OpenRouter ']), true)
const policy = trustPolicy({ provider: 'openrouter', model: 'x' }, ['openrouter'])
assert.deepEqual(policy, { restricted: true, allowRepositoryEvidence: false, allowImages: false, allowRepoRules: false, allowChangeFocus: false })
assert.equal(trustPolicy({ provider: 'trusted', model: 'x' }, ['openrouter']).restricted, false)

// ---------------------------------------------------------------------------
// Harness: real git repo + controllable llm with images and fallback
// ---------------------------------------------------------------------------
const repo = mkdtempSync(join(tmpdir(), 'advisor-trust-repo-'))
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
git('init', '-q')
git('config', 'user.email', 'test@example.com')
git('config', 'user.name', 'Test')
writeFileSync(join(repo, 'app.js'), 'export const value = 1\n')
git('add', '.')
git('commit', '-qm', 'init')
writeFileSync(join(repo, 'app.js'), 'export const value = 2 // changed-by-trust-test\n')
mkdirSync(join(repo, '.dsh'), { recursive: true })
writeFileSync(join(repo, '.dsh/advisor-rules.md'), 'REPO-RULES-SECRET-MARKER\n')

function createHarness(config = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers, calls: [], bodies: [], contents: [], prepared: [] }
  h.answer = 'Looks fine.'
  h.failProviders = new Set()
  h.llm = {
    listProviders: () => [{ id: 'trusted', name: 'Trusted' }, { id: 'openrouter', name: 'OpenRouter' }, { id: 'backup', name: 'Backup' }],
    listModels: async (provider) => [{ id: provider === 'backup' ? 'backup-model' : `${provider}-model`, name: 'M' }],
    resolveModelInfo: async (provider, model) => ({
      provider, id: model, context: { contextWindow: 32000 }, inputModalities: ['text', 'image'],
      reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] },
    }),
    prepareCall: async (cfg) => {
      h.prepared.push(cfg)
      return {
        config: { ...cfg, reasoningEffort: cfg.reasoningEffort ?? 'high' },
        context: { contextWindow: 32000 },
        inputModalities: ['text', 'image'],
        stream: async function* (options) {
          h.calls.push({ provider: cfg.provider, model: cfg.model })
          h.bodies.push(options.messages[0].content[0].text)
          h.contents.push(options.messages[0].content)
          if (h.failProviders.has(cfg.provider)) {
            yield { type: 'finish', reason: { kind: 'error', failure: { message: 'gateway down' } } }
            return
          }
          if (typeof h.script === 'function') {
            yield* h.script(options, cfg, h)
            return
          }
          yield { type: 'text-delta', index: 0, text: h.answer }
          yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20 } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  h.ctx = {
    tools: { register: (definition) => { toolCalls.set(definition.name, definition); return () => {} } },
    get(name) {
      if (name === 'systemPrompt') return { section: () => () => {} }
      if (name === 'llm') return h.llm
      if (name === 'userQuestions') return { askTimed: async () => ({ answers: [{ id: 'advisor-model', selected: ['M · trusted'], custom: undefined }] }) }
      return undefined
    },
    effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
    inject(deps, fn) { if (deps.includes('tools')) fn(h.ctx) },
    on(event, fn) { if (!handlers.has(event)) handlers.set(event, []); handlers.get(event).push(fn); return () => {} },
  }
  apply(h.ctx, config)
  h.tool = name => toolCalls.get(name)
  h.on = event => handlers.get(event)?.[0]
  return h
}

function makeAgent(h, id) {
  const agent = {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd: repo },
      deriveMessages: () => [
        { role: 'user', content: [{ type: 'text', text: 'Change the value and check it.' }, { type: 'image', attachment: { attachmentId: 'sha256:abcdef0123456789', mediaType: 'image/png', width: 10, height: 10, bytes: 10 } }] },
        { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] },
      ],
    },
  }
  for (const listener of h.handlers.get('agent/created') ?? []) listener({ agent })
  return agent
}
const execFor = agent => ({ agent, callId: 'call-1', signal: new AbortController().signal })
const SECRET_DIFF_MARKER = 'changed-by-trust-test'

// ===========================================================================
// Restricted route: no diff, no repo rules, no focus, no images
// ===========================================================================
{
  const h = createHarness({
    provider: 'trusted', model: 'trusted-model',
    untrustedProviders: ['openrouter'],
    loadRepoRules: true,
    reviewGuidelines: 'USER-GUIDELINE-MARKER',
  })
  const agent = makeAgent(h, 'trust-1')
  await h.tool('advisor_select').execute({ provider: 'openrouter', model: 'openrouter-model', scope: 'session' }, execFor(agent))
  // Write observed -> dirty with repo in dirtyCwds.
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  const reviewed = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(reviewed.restricted, true)
  assert.match(reviewed.note ?? '', /Restricted route/)
  const body = h.bodies.at(-1)
  assert.ok(!body.includes(SECRET_DIFF_MARKER), 'diff is withheld')
  assert.ok(!body.includes('REPO-RULES-SECRET-MARKER'), 'repo rules file is withheld')
  assert.ok(!body.includes('Frontend UI'), 'change-focus hints derived from changed paths are withheld')
  assert.ok(!body.includes('app.js'), 'changed path names do not leak through focus/evidence')
  assert.ok(body.includes('Change the value and check it'), 'conversation transcript is still sent')
  assert.ok(body.includes('USER-GUIDELINE-MARKER'), 'user-authored review rules still apply')
  assert.ok(body.includes(RESTRICTED_ROUTE_NOTE), 'the advisor is told why the diff is missing')
  assert.equal(h.contents.at(-1).filter(block => block.type === 'image').length, 0, 'no image blocks reach the restricted route')
  assert.equal(getLiveStatus('trust-1').restricted, true)
  // A restricted review never commits a reviewed snapshot.
  await h.tool('advisor_select').execute({ provider: 'trusted', model: 'trusted-model', scope: 'session' }, execFor(agent))
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  const trusted = await h.tool('consult_advisor').execute({ question: 'Review again.' }, execFor(agent))
  assert.equal(trusted.restricted, undefined)
  const trustedBody = h.bodies.at(-1)
  assert.ok(trustedBody.includes(SECRET_DIFF_MARKER), 'the next trusted review still sees the full diff (no snapshot was committed by the restricted route)')
  assert.ok(trustedBody.includes('REPO-RULES-SECRET-MARKER'))
  assert.equal(h.contents.at(-1).filter(block => block.type === 'image').length, 1, 'a trusted vision route still receives images')
  assert.ok(!trustedBody.includes(RESTRICTED_ROUTE_NOTE))
}

// ===========================================================================
// Failover: trusted primary -> restricted backup must strip the diff & images
// ===========================================================================
{
  const h = createHarness({
    provider: 'trusted', model: 'trusted-model',
    fallback: { provider: 'openrouter', model: 'openrouter-model' },
    untrustedProviders: ['openrouter'],
    loadRepoRules: true,
  })
  const agent = makeAgent(h, 'trust-2')
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  h.failProviders.add('trusted')
  const reviewed = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(reviewed.provider, 'openrouter')
  assert.equal(reviewed.fallback, true)
  assert.equal(reviewed.restricted, true)
  assert.equal(h.calls.length, 2)
  const [primaryBody, backupBody] = h.bodies
  assert.ok(primaryBody.includes(SECRET_DIFF_MARKER), 'the trusted primary was allowed to see the diff')
  assert.ok(!backupBody.includes(SECRET_DIFF_MARKER), 'the restricted backup must not receive the evidence collected for the primary')
  assert.ok(!backupBody.includes('REPO-RULES-SECRET-MARKER'))
  assert.ok(!backupBody.includes('app.js'))
  assert.ok(backupBody.includes('Change the value and check it'))
  assert.ok(backupBody.includes(RESTRICTED_ROUTE_NOTE))
  assert.equal(h.contents[0].filter(block => block.type === 'image').length, 1)
  assert.equal(h.contents[1].filter(block => block.type === 'image').length, 0, 'backup gets no images')
  assert.equal(getLiveStatus('trust-2').provider, 'openrouter')
  assert.equal(getLiveStatus('trust-2').restricted, true)
}

// ===========================================================================
// Failover: restricted primary -> trusted backup may collect evidence lazily
// ===========================================================================
{
  const h = createHarness({
    provider: 'openrouter', model: 'openrouter-model',
    fallback: { provider: 'trusted', model: 'trusted-model' },
    untrustedProviders: ['openrouter'],
  })
  const agent = makeAgent(h, 'trust-3')
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  h.failProviders.add('openrouter')
  const reviewed = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(reviewed.provider, 'trusted')
  assert.equal(reviewed.fallback, true)
  assert.equal(reviewed.restricted, undefined, 'the trusted backup is not restricted')
  const [primaryBody, backupBody] = h.bodies
  assert.ok(!primaryBody.includes(SECRET_DIFF_MARKER), 'restricted primary never receives the diff')
  assert.ok(!primaryBody.includes('app.js'))
  assert.ok(backupBody.includes(SECRET_DIFF_MARKER), 'trusted backup collects the evidence it is allowed to see')
  assert.ok(!backupBody.includes(RESTRICTED_ROUTE_NOTE))
  assert.equal(h.contents[1].filter(block => block.type === 'image').length, 1)
}

// ===========================================================================
// Same trust tier: a larger backup keeps the primary body (prefix cache)
// ===========================================================================
{
  const h = createHarness({
    provider: 'trusted', model: 'trusted-model',
    fallback: { provider: 'backup', model: 'backup-model' },
    untrustedProviders: ['openrouter'],
  })
  const agent = makeAgent(h, 'trust-4')
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  h.failProviders.add('trusted')
  const reviewed = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(reviewed.provider, 'backup')
  assert.equal(reviewed.restricted, undefined)
  assert.equal(h.bodies[0], h.bodies[1], 'same-tier failover keeps the identical request body')
}

// ===========================================================================
// advisor_models marks restricted models and the current selection
// ===========================================================================
{
  const h = createHarness({ provider: 'openrouter', model: 'openrouter-model', untrustedProviders: ['openrouter'] })
  const agent = makeAgent(h, 'trust-5')
  const listed = await h.tool('advisor_models').execute({}, execFor(agent))
  assert.equal(listed.restricted, true)
  const openrouter = listed.providers.find(provider => provider.provider === 'openrouter')
  assert.equal(openrouter.models[0].restricted, true)
  const trusted = listed.providers.find(provider => provider.provider === 'trusted')
  assert.equal(trusted.models[0].restricted, undefined)
  const rendered = h.tool('advisor_models').output.render({}, listed)
  assert.match(rendered[0].text, /restricted/)
}

// ===========================================================================
// Side conversation: restricted route gets no diff or images; failover re-evaluates
// ===========================================================================
{
  const h = createHarness({
    provider: 'trusted', model: 'trusted-model',
    fallback: { provider: 'openrouter', model: 'openrouter-model' },
    untrustedProviders: ['openrouter'],
  })
  const agent = makeAgent(h, 'trust-6')
  await h.tool('advisor_select').execute({ provider: 'openrouter', model: 'openrouter-model', scope: 'session' }, execFor(agent))
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  const controls = (await import('../state.js')).getRuntimeControls('trust-6')
  assert.equal(typeof controls?.askSideChat, 'function', 'the side chat runtime is reachable for the session')
  const answer = await controls.askSideChat('trust-6', { message: 'Is this change safe?', includeDiff: true })
  assert.equal(answer.ok, true)
  assert.equal(answer.restricted, true)
  const body = h.bodies.at(-1)
  assert.ok(!body.includes(SECRET_DIFF_MARKER), 'side chat on a restricted route carries no diff')
  assert.ok(body.includes(RESTRICTED_ROUTE_NOTE))
  assert.equal(h.contents.at(-1).filter(block => block.type === 'image').length, 0)

  // Trusted primary fails -> restricted backup: the evidence must be stripped.
  await h.tool('advisor_select').execute({ provider: 'trusted', model: 'trusted-model', scope: 'session' }, execFor(agent))
  h.failProviders.add('trusted')
  const fallbackAnswer = await controls.askSideChat('trust-6', { message: 'Second opinion?', includeDiff: true })
  assert.equal(fallbackAnswer.ok, true)
  assert.equal(fallbackAnswer.usedFallback, true)
  assert.equal(fallbackAnswer.restricted, true)
  const [primaryBody, backupBody] = h.bodies.slice(-2)
  assert.ok(primaryBody.includes(SECRET_DIFF_MARKER))
  assert.ok(!backupBody.includes(SECRET_DIFF_MARKER), 'restricted backup side-chat gets no diff collected for the primary')
  assert.equal(h.contents.at(-1).filter(block => block.type === 'image').length, 0)

}

// Side conversation, second direction: restricted primary fails -> trusted
// backup collects the diff it is allowed to see.
{
  const h = createHarness({
    provider: 'openrouter', model: 'openrouter-model',
    fallback: { provider: 'trusted', model: 'trusted-model' },
    untrustedProviders: ['openrouter'],
  })
  const agent = makeAgent(h, 'trust-6b')
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  h.failProviders.add('openrouter')
  const controls = (await import('../state.js')).getRuntimeControls('trust-6b')
  const recovered = await controls.askSideChat('trust-6b', { message: 'Third opinion?', includeDiff: true })
  assert.equal(recovered.ok, true)
  assert.equal(recovered.provider, 'trusted')
  assert.equal(recovered.usedFallback, true)
  assert.equal(recovered.restricted, undefined)
  const [primaryBody, backupBody] = h.bodies.slice(-2)
  assert.ok(!primaryBody.includes(SECRET_DIFF_MARKER), 'restricted primary side-chat gets no diff')
  assert.ok(backupBody.includes(SECRET_DIFF_MARKER), 'trusted backup side-chat collects the evidence')
  assert.equal(h.contents.at(-1).filter(block => block.type === 'image').length, 1)
}

// ===========================================================================
// Review fixes: sticky restricted fallback never probes git; restricted
// primary -> trusted sticky backup collects evidence and updates snapshots.
// ===========================================================================
{
  // Trusted primary failed twice already: the restricted backup is the sticky
  // route. No git probe may run for it (evidenceParts stays empty) and the
  // reviewed snapshot is not touched.
  const h = createHarness({
    provider: 'trusted', model: 'trusted-model',
    fallback: { provider: 'openrouter', model: 'openrouter-model' },
    untrustedProviders: ['openrouter'],
  })
  const agent = makeAgent(h, 'trust-sticky-1')
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  // Two primary failures make the backup sticky for this turn.
  h.failProviders = new Set(['trusted'])
  await h.tool('consult_advisor').execute({ question: 'One.' }, execFor(agent))
  await h.tool('consult_advisor').execute({ question: 'Two.' }, execFor(agent))
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  const callsBefore = h.calls.length
  const sticky = await h.tool('consult_advisor').execute({ question: 'Sticky.' }, execFor(agent))
  assert.equal(sticky.provider, 'openrouter')
  assert.equal(sticky.fallback, true)
  assert.equal(sticky.restricted, true)
  assert.equal(h.calls.length - callsBefore, 1, 'the sticky restricted backup is called directly (no primary attempt)')
  const stickyBody = h.bodies.at(-1)
  assert.ok(!stickyBody.includes(SECRET_DIFF_MARKER), 'sticky restricted backup receives no diff')
  assert.ok(!stickyBody.includes('app.js'))
  assert.ok(stickyBody.includes(RESTRICTED_ROUTE_NOTE))
  // A restricted call never commits a reviewed snapshot: the next trusted
  // review on a new turn still receives the full diff. Verify through the
  // runner state exposed on the task by emitting a new turn boundary is
  // heavyweight, so check the snapshot map indirectly with a fresh trusted run
  // on a new harness whose first call is restricted and second is trusted.
  const h2 = createHarness({ provider: 'openrouter', model: 'openrouter-model', untrustedProviders: ['openrouter'] })
  const agent2 = makeAgent(h2, 'trust-sticky-1b')
  await h2.on('tools/execute')({ agent: agent2, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  await h2.tool('consult_advisor').execute({ question: 'Restricted.' }, execFor(agent2))
  await h2.tool('advisor_select').execute({ provider: 'trusted', model: 'trusted-model', scope: 'session' }, execFor(agent2))
  await h2.on('tools/execute')({ agent: agent2, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  h2.failProviders = new Set()
  const trusted2 = await h2.tool('consult_advisor').execute({ question: 'Trusted.' }, execFor(agent2))
  assert.equal(trusted2.provider, 'trusted')
  assert.ok(h2.bodies.at(-1).includes(SECRET_DIFF_MARKER), 'a restricted call never advances reviewedSnapshots')
}

{
  // Restricted primary (fails) -> trusted sticky backup: the backup collects
  // evidence itself and commits reviewed snapshots for the right tree.
  const h = createHarness({
    provider: 'openrouter', model: 'openrouter-model',
    fallback: { provider: 'trusted', model: 'trusted-model' },
    untrustedProviders: ['openrouter'],
  })
  const agent = makeAgent(h, 'trust-sticky-2')
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  // First failure on the restricted primary is charged its own usage and is saved as a snapshot?
  // Run one failing call to make the trusted backup sticky.
  h.failProviders = new Set(['openrouter'])
  await h.tool('consult_advisor').execute({ question: 'One.' }, execFor(agent))
  // After one failover usedFallback=true; force the sticky state for a second
  // review by having the primary fail twice in total.
  await h.on('tools/execute')({ agent, name: 'write', arguments: '{}' }, async () => ({ isError: false }))
  await h.tool('consult_advisor').execute({ question: 'Two.' }, execFor(agent))
  await h.on('tools/execute')({ agent, name: 'write' }, async () => ({ isError: false }))
  const callsBefore = h.calls.length
  const sticky = await h.tool('consult_advisor').execute({ question: 'Three.' }, execFor(agent))
  assert.equal(sticky.provider, 'trusted')
  assert.equal(sticky.fallback, true)
  assert.equal(sticky.restricted, undefined)
  assert.equal(h.calls.length - callsBefore, 1, 'sticky trusted backup called directly')
  // The trusted backup already received and committed the snapshot on the
  // earlier failover review; this direct sticky call therefore carries the
  // incremental repository-evidence block (full diff --stat) instead of the
  // full diff body again.
  const stickyBody = h.bodies.at(-1)
  assert.ok(stickyBody.includes('[repository evidence collected by the runtime'), 'trusted sticky backup receives repository evidence')
  assert.ok(!stickyBody.includes(RESTRICTED_ROUTE_NOTE))
}

// ===========================================================================
// UI: /state reports restricted flags and marks models
// ===========================================================================
{
  const routes = new Map()
  const sessions = new Map()
  sessions.set('ui-1', {
    header: { id: 'ui-1', agentPreset: 'advisor', cwd: repo },
    snapshotEvents: () => [{ type: 'user/message', data: {} }, { type: 'model/selection', data: { provider: 'trusted', model: 'main' } }],
  })
  const { apply: applyUi } = await import('../ui.js')
  setRuntimeDefaults({ untrustedProviders: ['openrouter'], fallback: { provider: 'openrouter', model: 'openrouter-model' }, timeoutSeconds: 300 })
  const uiCtx = {
    effect(fn) { fn(); return () => {} },
    get(name) {
      if (name === 'webServer') return { register: route => { routes.set(route.path, route); return () => {} } }
      if (name === 'sessions') return { get: id => sessions.get(id) }
      if (name === 'llm') return { listProviders: () => [{ id: 'trusted', name: 'Trusted' }, { id: 'openrouter', name: 'OpenRouter' }], listModels: async (p) => [{ id: `${p}-model`, name: 'M' }], resolveModelInfo: async (provider, model) => ({ context: { contextWindow: 32000 } }) }
      return undefined
    },
  }
  applyUi(uiCtx)
  const post = async (path, body) => {
    let out
    await routes.get(path).handler({
      method: 'POST', url: path, headers: { host: '127.0.0.1:1', origin: 'http://127.0.0.1:1', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)) },
    }, { writeHead() {}, end(v) { out = v } })
    return JSON.parse(out)
  }
  const state = async () => {
    let out
    await routes.get('/api/advisor-mode/state').handler({
      method: 'GET', url: '/api/advisor-mode/state?sessionId=ui-1', headers: { host: '127.0.0.1:1' }, socket: { remoteAddress: '127.0.0.1' },
    }, { writeHead() {}, end(v) { out = v } })
    return JSON.parse(out)
  }
  const picked = await post('/api/advisor-mode/select', { sessionId: 'ui-1', scope: 'session', provider: 'openrouter', model: 'openrouter-model' })
  assert.equal(picked.restricted, true)
  const stateRestricted = await state()
  assert.equal(stateRestricted.restricted, true)
  assert.equal(stateRestricted.fallbackRestricted, true)
  assert.deepEqual(stateRestricted.untrustedProviders, ['openrouter'])
  const providers = stateRestricted.providers
  assert.equal(providers.find(p => p.provider === 'openrouter').models[0].restricted, true)
  assert.equal(providers.find(p => p.provider === 'trusted').models[0].restricted, undefined)
  // The chat route forwards the side conversation's restricted flag.
  const { setRuntimeControls } = await import('../state.js')
  setRuntimeControls({
    askSideChat: async () => ({ ok: true, reply: 'Fine.', messages: [{ role: 'assistant', text: 'Fine.' }], provider: 'openrouter', model: 'openrouter-model', usedFallback: false, restricted: true, usage: { calls: 1 }, spend: 'advisor so far: 1 call(s)' }),
    getSideChat: () => ({ messages: [], busy: false }),
    clearSideChat: () => ({ ok: true, status: 200, messages: [] }),
    cancelSideChat: () => ({ ok: true, status: 200 }),
  })
  const chat = await post('/api/advisor-mode/chat', { sessionId: 'ui-1', message: 'Is it safe?' })
  assert.equal(chat.ok, true)
  assert.equal(chat.restricted, true, 'the chat route forwards restricted from the side conversation')
  setRuntimeControls(undefined)
  const switched = await post('/api/advisor-mode/select', { sessionId: 'ui-1', scope: 'session', provider: 'trusted', model: 'trusted-model' })
  assert.equal(switched.restricted, undefined)
  const stateTrusted = await state()
  assert.equal(stateTrusted.restricted, undefined)
  assert.equal(stateTrusted.fallbackRestricted, true)
  setRuntimeDefaults(undefined)
}

// ===========================================================================
// client.js: restricted-mode badge, dialog warning and prompt copy exist
// ===========================================================================
{
  const { readFileSync } = await import('node:fs')
  const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(client, /restrictedBadge: '受限'/)
  assert.match(client, /restrictedBadge: 'Restricted'/)
  assert.match(client, /restrictedHint: '受限模式/)
  assert.match(client, /chatRestrictedHint: '受限模式/)
  assert.match(client, /restrictedHint: 'Restricted mode/)
  assert.match(client, /'data-warn': true, key: 'restricted', title: copy\.restrictedHint \}, copy\.restrictedBadge\)/)
  assert.match(client, /dsh-adv-restricted-hint', key: 'restricted' \}, copy\.restrictedHint\)/)
  assert.match(client, /dsh-adv-restricted-hint', key: 'restricted' \}, copy\.chatRestrictedHint\)/)
  assert.match(client, /live\.restricted === true\) line \+= ` · \$\{copy\.restrictedBadge\}`/)
  assert.match(client, /state\.restricted === true \|\| \(state\.live\?\.status === 'running' && state\.live\?\.restricted === true\)/)
}

console.log('advisor-mode v1.0.0 trust tests passed')
