import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-signals-test-'))

const { apply } = await import('../index.js')
const { getLiveStatus, getTaskReviews } = await import('../state.js')
const {
  verificationCategory,
  parseExitCode,
  extractVerificationCard,
  formatVerificationCard,
  detectChangeFocus,
  formatChangeFocusBlock,
  normalizeRiskSignalConfig,
  isCriticalPath,
  observeRiskSignal,
  createRiskSignalState,
  clearRiskSignals,
  formatRiskTriggers,
} = await import('../signals.js')

// ---------------------------------------------------------------------------
// NEXT-4: verification evidence card
// ---------------------------------------------------------------------------
assert.equal(verificationCategory('npm test'), 'test')
assert.equal(verificationCategory('npm run test -- --watch=false'), 'test')
assert.equal(verificationCategory('pytest -q tests/'), 'test')
assert.equal(verificationCategory('cargo test --all'), 'test')
assert.equal(verificationCategory('npx tsc --noEmit'), 'typecheck')
assert.equal(verificationCategory('npm run lint'), 'lint')
assert.equal(verificationCategory('eslint src/'), 'lint')
assert.equal(verificationCategory('npm run build'), 'build')
assert.equal(verificationCategory('ls -la'), undefined)
assert.equal(verificationCategory('git status'), undefined)
assert.equal(verificationCategory('npm run dev'), undefined, 'a dev server is not a verification run')
// Watch / interactive flags are never a verification pass, even when the
// command contains 'test'; only an explicit off-switch keeps it counted.
for (const command of ['tsc --watch', 'tsc -w', 'vitest --watch', 'npm test -- --watch', 'npm test -- --watchAll', 'npx jest --watch', 'pytest --ui']) {
  assert.equal(verificationCategory(command), undefined, `${command} is a watch/interactive run`)
}
assert.equal(verificationCategory('npm test -- --watch=false'), 'test', 'an explicit off-switch still counts')
assert.equal(verificationCategory('npm test -- --watchAll=false'), 'test')
assert.equal(parseExitCode('Exit code: 2\n1 failing'), 2)
assert.equal(parseExitCode('all good'), 0)
assert.equal(parseExitCode('boom', true), 1)

function call(id, name, args) {
  return { role: 'assistant', content: [{ type: 'tool-call', id, name, arguments: JSON.stringify(args) }] }
}
function result(callId, text, isError = false) {
  return { role: 'tool', source: { kind: 'tool', callId }, isError, content: [{ type: 'text', text }] }
}

{
  // Latest verification after the last change: ranAfterLastChange is true.
  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'Fix the parser.' }] },
    call('c1', 'edit', { path: 'src/parser.js', old_string: 'a', new_string: 'b' }),
    result('c1', 'ok'),
    call('c2', 'bash', { command: 'npm test' }),
    result('c2', 'ok 12 tests\nExit code: 0'),
    call('c3', 'bash', { command: 'npx tsc --noEmit' }),
    result('c3', 'src/a.ts(3,1): error TS2322\nExit code: 2'),
    call('c4', 'bash', { command: 'ls -la' }),
    result('c4', 'total 8'),
  ]
  const card = extractVerificationCard(messages)
  assert.equal(card.ranAfterLastChange, true)
  assert.equal(card.latest.length, 2)
  assert.equal(card.latest[0].category, 'typecheck')
  assert.equal(card.latest[0].exitCode, 2)
  assert.equal(card.latest[0].passed, false)
  assert.match(card.latest[0].tail, /error TS2322/)
  assert.equal(card.latest[1].category, 'test')
  assert.equal(card.latest[1].exitCode, 0)
  assert.equal(card.latest[1].passed, true)
  assert.equal(card.latest[1].tail.split('\n').length, 2, 'the last non-empty lines are kept')

  const block = formatVerificationCard(card)
  assert.match(block, /\[verification evidence extracted by the runtime/)
  assert.match(block, /ran AFTER the most recent file change: YES/)
  assert.match(block, /npm test.*exit 0 \(PASS\)/)
  assert.match(block, /npx tsc --noEmit.*exit 2 \(FAIL\)/)
  assert.equal(formatVerificationCard({ latest: [], ranAfterLastChange: false }), '')

  // A later edit flips the card to "not verified after the latest change".
  const afterEdit = [...messages, call('c5', 'edit', { path: 'src/parser.js', old_string: 'b', new_string: 'c' })]
  const card2 = extractVerificationCard(afterEdit)
  assert.equal(card2.ranAfterLastChange, false)
  assert.match(formatVerificationCard(card2), /ran AFTER the most recent file change: NO/)
}

{
  // More than 3 runs: only the 3 most recent distinct (category, command) remain.
  const messages = []
  for (let i = 0; i < 5; i += 1) {
    messages.push(call(`c${i}`, 'bash', { command: `npm test -- suite${i}` }), result(`c${i}`, 'ok'))
  }
  const card = extractVerificationCard(messages)
  assert.equal(card.latest.length, 3)
  assert.equal(card.latest[0].command, 'npm test -- suite4')
}

// ---------------------------------------------------------------------------
// NEXT-5: change-type focus
// ---------------------------------------------------------------------------
assert.deepEqual(detectChangeFocus(['src/utils.js']), [], 'an ordinary source file has no special focus')
assert.deepEqual(detectChangeFocus([]), [])
{
  const focus = detectChangeFocus([
    'src/components/Upload.tsx',
    'migrations/001_add_retries.sql',
    'src/auth/jwt.ts',
    '.github/workflows/ci.yml',
    'package.json',
  ])
  assert.deepEqual(focus.map(item => item.id), ['frontend_ui', 'migrations', 'auth_security', 'ci_deploy', 'deps'])
  assert.deepEqual(focus[0].matchedPaths, ['src/components/Upload.tsx'])
  const block = formatChangeFocusBlock(focus)
  assert.match(block, /Frontend\/UI files changed: check the latest rendered screenshot/)
  assert.match(block, /rolled back safely/)
  assert.match(block, /security boundary/)
  assert.match(block, /CI\/deployment configuration/)
  assert.match(block, /Dependency manifests changed/)
  assert.equal(formatChangeFocusBlock([]), '')
}
assert.deepEqual(detectChangeFocus(['package-lock.json']).map(i => i.id), [], 'lockfiles do not count as dependency manifests')
assert.deepEqual(detectChangeFocus(['src/authn/login.js']).map(i => i.id), ['auth_security'])

// ---------------------------------------------------------------------------
// NEXT-8: risk signals
// ---------------------------------------------------------------------------
{
  const config = normalizeRiskSignalConfig(undefined, {})
  assert.deepEqual(config, {
    thrash: true, repeatedCommand: true, largeDeletion: true, criticalPath: true,
    thrashEdits: 3, repeatedCommands: 3, largeDeletionLines: 80,
  })
  assert.equal(normalizeRiskSignalConfig(false, {}).thrash, false)
  assert.equal(normalizeRiskSignalConfig({ thrash: false }, {}).thrash, false)
  assert.equal(normalizeRiskSignalConfig({ thrash: false }, {}).repeatedCommand, true)
  assert.equal(normalizeRiskSignalConfig(undefined, { thrashEdits: 99 }).thrashEdits, 10)

  assert.equal(isCriticalPath('.github/workflows/ci.yml'), true)
  assert.equal(isCriticalPath('migrations/001.sql'), true)
  assert.equal(isCriticalPath('src/auth/jwt.ts'), true)
  assert.equal(isCriticalPath('package.json'), true)
  assert.equal(isCriticalPath('package-lock.json'), false, 'lockfiles are excluded')
  assert.equal(isCriticalPath('src/utils.js'), false)

  const risk = createRiskSignalState()
  const t0 = 1_000_000
  // Thrash: the third edit to the same file within the window fires.
  assert.deepEqual(observeRiskSignal(risk, config, { name: 'edit', arguments: { path: 'src/a.js' }, at: t0 }), [])
  assert.deepEqual(observeRiskSignal(risk, config, { name: 'edit', arguments: { path: 'src/a.js' }, at: t0 + 1 }), [])
  const thrash = observeRiskSignal(risk, config, { name: 'edit', arguments: { path: 'src/a.js' }, at: t0 + 2 })
  assert.equal(thrash.length, 1)
  assert.equal(thrash[0].kind, 'thrash')
  assert.match(thrash[0].detail, /src\/a\.js edited 3 times/)

  // Repeated command: the third identical non-trivial command fires; trivial
  // commands and a different command do not.
  observeRiskSignal(risk, config, { name: 'bash', arguments: { command: 'npm run build' }, at: t0 })
  observeRiskSignal(risk, config, { name: 'bash', arguments: { command: 'npm run build' }, at: t0 + 1 })
  const repeated = observeRiskSignal(risk, config, { name: 'bash', arguments: { command: 'npm run build' }, at: t0 + 2 })
  assert.equal(repeated.some(item => item.kind === 'repeated_command'), true)
  for (let i = 0; i < 3; i += 1) observeRiskSignal(risk, config, { name: 'bash', arguments: { command: 'git status' }, at: t0 + i })
  assert.equal(risk.pendingTriggers.some(item => item.detail.includes('git status')), false, 'trivial commands are ignored')

  // Large deletion: net removed lines in one edit.
  const bigOld = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n')
  const big = observeRiskSignal(risk, config, { name: 'edit', arguments: { path: 'src/big.js', old_string: bigOld, new_string: 'one line' }, at: t0 })
  assert.equal(big.some(item => item.kind === 'large_deletion'), true)
  assert.match(big.find(item => item.kind === 'large_deletion').detail, /99 net lines deleted/)

  // Critical path fires once per path.
  const critical = observeRiskSignal(risk, config, { name: 'write', arguments: { path: '.github/workflows/ci.yml', content: 'x' }, at: t0 })
  assert.equal(critical.some(item => item.kind === 'critical_path'), true)
  const again = observeRiskSignal(risk, config, { name: 'write', arguments: { path: '.github/workflows/ci.yml', content: 'y' }, at: t0 })
  assert.equal(again.length, 0)

  // Per-signal switches are honoured.
  const noThrash = normalizeRiskSignalConfig({ thrash: false }, {})
  const risk2 = createRiskSignalState()
  for (let i = 0; i < 5; i += 1) observeRiskSignal(risk2, noThrash, { name: 'edit', arguments: { path: 'src/a.js' }, at: t0 + i })
  assert.equal(risk2.pendingTriggers.length, 0)

  // Clearing after a real verdict resets pending triggers.
  assert.ok(risk.pendingTriggers.length > 0)
  assert.match(formatRiskTriggers(risk.pendingTriggers), /Early-review triggers detected by the runtime: thrash/)
  clearRiskSignals(risk)
  assert.equal(risk.pendingTriggers.length, 0)
  assert.equal(formatRiskTriggers([]), '')
}

// ---------------------------------------------------------------------------
// Runtime wiring: the blocks reach the request, the focus follows the diff and
// risk triggers go through the stuck channel.
// ---------------------------------------------------------------------------
function createHarness(config = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers, bodies: [], calls: 0, answer: 'Looks fine.' }

  h.llm = {
    listProviders: () => [{ id: 'primary', name: 'Primary' }],
    listModels: async () => [{ id: 'model', name: 'Model' }],
    resolveModelInfo: async (provider, model) => ({
      provider, id: model,
      context: { contextWindow: 64000 },
      inputModalities: ['text'],
      reasoning: { efforts: [{ id: 'low' }] },
    }),
    prepareCall: async (cfg) => {
      h.calls += 1
      return {
        config: cfg,
        context: { contextWindow: 64000 },
        inputModalities: ['text'],
        stream: async function* (options) {
          h.bodies.push(options.messages[0].content[0].text)
          yield { type: 'text-delta', index: 0, text: h.answer }
          yield { type: 'usage', usage: { inputTokens: 80, outputTokens: 20 } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const ctx = {
    tools: { register: (definition) => { toolCalls.set(definition.name, definition) } },
    get(name) {
      if (name === 'systemPrompt') return { section: () => () => {} }
      if (name === 'llm') return h.llm
      return undefined
    },
    effect(fn) { fn(); return () => {} },
    inject(deps, fn) { if (deps.includes('tools')) fn(ctx) },
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, [])
      handlers.get(event).push(fn)
      return () => {}
    },
  }
  apply(ctx, { provider: 'primary', model: 'model', ...config })
  h.tool = (name) => toolCalls.get(name)
  h.on = (event) => handlers.get(event)?.[0]
  return h
}

// A real git working tree, so the repository probe finds the changed paths.
const focusRepo = mkdtempSync(join(tmpdir(), 'advisor-signals-repo-'))
execFileSync('git', ['init', '-q'], { cwd: focusRepo, stdio: 'ignore' })
execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'], { cwd: focusRepo, stdio: 'ignore' })
mkdirSync(join(focusRepo, 'src/auth'), { recursive: true })
writeFileSync(join(focusRepo, 'src/auth/jwt.ts'), 'export const verify = () => true\n')

function makeAgent(id, messages, cwd = '/tmp/advisor-signals') {
  return {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd },
      deriveMessages: () => messages ?? [{ role: 'user', content: [{ type: 'text', text: 'Do the task.' }] }],
    },
  }
}

const execFor = (agent) => ({ agent, callId: 'c', signal: new AbortController().signal })
const baseDecision = { kind: 'enter', startsRequestSeries: true, messages: [] }

{
  // The verification card is appended to the request of a consultation.
  const h = createHarness()
  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'Do the task.' }] },
    call('c1', 'bash', { command: 'npm test' }),
    result('c1', 'ok\nExit code: 0'),
  ]
  const agent = makeAgent('s-signals-card', messages)
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.match(h.bodies[0], /\[verification evidence extracted by the runtime from the transcript\]/)
  assert.match(h.bodies[0], /npm test.*exit 0 \(PASS\)/)
  assert.match(h.bodies[0], /ran AFTER the most recent file change: YES/)

  // autoVerificationCard: false suppresses the card.
  const h2 = createHarness({ autoVerificationCard: false })
  const agent2 = makeAgent('s-signals-card-off', messages)
  await h2.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent2))
  assert.doesNotMatch(h2.bodies[0], /verification evidence extracted by the runtime/)
}

{
  // Change-type focus is inferred from the paths of the repository evidence.
  const h = createHarness()
  const agent = makeAgent('s-signals-focus', undefined, focusRepo)
  await h.on('tools/execute')({ agent, name: 'write', arguments: { path: 'src/auth/jwt.ts', content: 'x' } }, async () => ({ isError: false }))
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.match(h.bodies[0], /Automatic review focus inferred from the changed paths/)
  assert.match(h.bodies[0], /\[auth\/security\]/)
  assert.match(h.bodies[0], /security boundary/)

  const h2 = createHarness({ autoFocusByChangeType: false })
  const agent2 = makeAgent('s-signals-focus-off', undefined, focusRepo)
  await h2.on('tools/execute')({ agent: agent2, name: 'write', arguments: { path: 'src/auth/jwt.ts', content: 'x' } }, async () => ({ isError: false }))
  await h2.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent2))
  assert.doesNotMatch(h2.bodies[0], /Automatic review focus/)
}

{
  // Three edits to the same file trigger a stuck review at the next step,
  // without waiting for the step interval; the request names the trigger.
  const h = createHarness({ intervention: 'proactive', reviewEverySteps: 50 })
  const agent = makeAgent('s-signals-thrash')
  h.answer = 'NO_CONCERNS'
  for (let i = 0; i < 3; i += 1) {
    await h.on('tools/execute')({ agent, name: 'edit', arguments: { path: 'src/thrash.js', old_string: 'a', new_string: 'b' } }, async () => ({ isError: false }))
  }
  const decision = await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(h.calls, 1, 'the stuck channel fired early')
  assert.match(h.bodies[0], /Early-review triggers detected by the runtime: thrash \(src\/thrash\.js edited 3 times/)
  assert.equal(getLiveStatus('s-signals-thrash').kind, 'stuck')
  assert.equal(decision.messages.length, 0, 'a clean verdict stays silent')

  // After the verdict settled the signals, the next step does not re-trigger.
  const again = await h.on('agent/pre-step')({ agent, step: 3, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(h.calls, 1, 'signals were cleared by the real verdict')
  assert.equal(again.messages.length, 0)
  assert.equal(getTaskReviews('s-signals-thrash').recent.at(-1).kind, 'stuck')
}

{
  // riskSignals: false disables every signal.
  const h = createHarness({ intervention: 'proactive', reviewEverySteps: 50, riskSignals: false })
  const agent = makeAgent('s-signals-off')
  h.answer = 'NO_CONCERNS'
  for (let i = 0; i < 4; i += 1) {
    await h.on('tools/execute')({ agent, name: 'edit', arguments: { path: 'src/a.js', old_string: 'a', new_string: 'b' } }, async () => ({ isError: false }))
  }
  await h.on('agent/pre-step')({ agent, step: 2, signal: execFor(agent).signal }, async () => baseDecision)
  assert.equal(h.calls, 0, 'no early review when the signals are disabled')
}

console.log('advisor-mode signal tests passed')
