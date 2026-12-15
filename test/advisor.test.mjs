import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-mode-test-'))

const { apply, consultationOffered, inject: rootInject, redactSecrets } = await import('../index.js')
const { getLiveStatus, getTaskReviews, getTaskUsage, subscribeSessionEvents, writeAdvisorPreference } = await import('../state.js')

assert.deepEqual(rootInject, [])

const toolCalls = new Map()
const toolOptions = new Map()
const handlers = new Map()
let planModeValue
let nextQuestionResult = { answers: [{ id: 'advisor-model', selected: ['Reviewer · mock'], custom: undefined }] }

const ctx = {
  tools: {
    register: (definition, options) => {
      toolCalls.set(definition.name, definition)
      toolOptions.set(definition.name, options)
    },
  },
  get(name) {
    if (name === 'systemPrompt') return { section: () => () => {} }
    if (name === 'userQuestions') {
      return {
        askTimed: async () => nextQuestionResult,
      }
    }
    if (name === 'llm') return ctx.llm
    if (name === 'planMode') return planModeValue
    return undefined
  },
  effect(fn) { fn(); return () => {} },
  inject(deps, fn) {
    if (deps.includes('tools')) fn(ctx)
  },
  on(event, fn) {
    if (!handlers.has(event)) handlers.set(event, [])
    handlers.get(event).push(fn)
    return () => {}
  },
}

let mockSupportsImages = false
let nextAdvisorText = '**Requirement check** — looks right. Run `npm test`.'

ctx.llm = {
  listProviders: () => [
    { id: 'mock', name: 'Mock' },
    { id: 'broken', name: 'Broken' },
  ],
  listModels: async (provider) => {
    if (provider === 'broken') throw new Error('adapter offline')
    return [
      { id: 'reviewer', name: 'Reviewer', description: 'strong reviewer', inputModalities: ['text', 'image'] },
      { id: 'fast', name: 'Fast' },
    ]
  },
  resolveModelInfo: async (provider, model) => ({
    provider,
    id: model,
    name: model,
    context: { contextWindow: 32000 },
    inputModalities: model === 'reviewer' ? ['text', 'image'] : ['text'],
    reasoning: { efforts: [{ id: 'low' }, { id: 'high' }], defaultEffort: 'high' },
  }),
  prepareCall: async (config) => {
    const resolvedConfig = {
      ...config,
      maxTokens: config.maxTokens ?? 16384,
      reasoningEffort: config.reasoningEffort ?? 'high',
    }
    ctx.lastPrepare = resolvedConfig
    return {
      config: resolvedConfig,
      context: { contextWindow: 32000 },
      inputModalities: mockSupportsImages ? ['text', 'image'] : ['text'],
      stream: async function* (options) {
        if (options.maxTokens !== resolvedConfig.maxTokens || options.reasoningEffort !== resolvedConfig.reasoningEffort) {
          throw new Error('prepared LLM call config changed before adapter dispatch')
        }
        ctx.lastStreamPurpose = options.purpose
        ctx.lastStreamSessionId = options.sessionId
        ctx.lastStreamSystem = options.system
        ctx.lastStreamContent = options.messages[0].content
        ctx.lastStreamBody = options.messages[0].content[0].text
        yield { type: 'text-delta', index: 0, text: nextAdvisorText }
        yield { type: 'usage', usage: { inputTokens: 120, outputTokens: 30 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
  },
}

apply(ctx, { reviewEverySteps: 3 })

const sampleImageRef = { attachmentId: 'sha256:abcdef0123456789', mediaType: 'image/png', width: 100, height: 80, bytes: 1234 }

const agent = {
  id: 'session-1',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-1', cwd: '/tmp/proj' },
    deriveMessages: () => ([
      { role: 'system', content: [{ type: 'text', text: 'You are a coding agent.' }] },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Add a retry to the upload call.' },
          { type: 'image', attachment: sampleImageRef },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'I will read the file.' },
          { type: 'tool-call', id: 'call-1', name: 'read', arguments: '{"path":"upload.ts"}' },
        ],
      },
      { role: 'tool', source: { kind: 'tool', callId: 'call-1' }, content: [{ type: 'text', text: 'export function upload() {}' }] },
    ]),
  },
}

const exec = { agent, callId: 'call-9', signal: new AbortController().signal }

// 1. All three tools registered; consult_advisor is offered in on_demand mode
assert.deepEqual([...toolCalls.keys()].sort(), ['advisor_models', 'advisor_select', 'consult_advisor'])
assert.equal(consultationOffered(false, 'on_demand'), true)

// 2. Models listing survives broken adapter and reports efforts + supportsImages
const listed = await toolCalls.get('advisor_models').execute({}, exec)
assert.equal(listed.current, undefined)
assert.equal(listed.intervention, 'on_demand')
const mock = listed.providers.find((provider) => provider.provider === 'mock')
assert.ok(mock.models.some((model) => model.model === 'reviewer' && model.contextWindow === 32000 && model.supportsImages === true))
assert.equal(listed.providers.find((provider) => provider.provider === 'broken').error, 'adapter offline')

// 3. First setup ALWAYS shows the picker
const first = await toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'fast', reasoningEffort: 'low' }, exec)
assert.equal(first.selection.model, 'reviewer')

// 4. Subsequent explicit route switches directly and persists
const selected = await toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'fast', reasoningEffort: 'low' }, exec)
assert.equal(selected.selection.model, 'fast')
assert.equal(selected.scope, 'global')
const saved = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
assert.equal(saved.selection.model, 'fast')
assert.equal(saved.selection.reasoningEffort, 'low')

// 5. External write to advisor-mode.json is picked up live
writeFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), JSON.stringify({ selection: { provider: 'mock', model: 'reviewer' } }))
await new Promise(resolve => setTimeout(resolve, 25))
const otherAgent = {
  id: 'session-3',
  session: {
    header: { id: 'session-3' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'header-selected task' }] }],
  },
}
const viaHeader = await toolCalls.get('consult_advisor').execute({ question: 'Check' }, { agent: otherAgent, callId: 'call-3', signal: new AbortController().signal })
assert.equal(viaHeader.model, 'reviewer')
assert.equal(ctx.lastPrepare.model, 'reviewer')

// 6. Invalid effort rejected
await assert.rejects(
  () => toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'fast', reasoningEffort: 'max' }, exec),
  /does not accept effort/,
)

// 7. Picker maps selected label back, and explicit effort attaches
const picked = await toolCalls.get('advisor_select').execute({}, exec)
assert.equal(picked.selection.model, 'reviewer')
await toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'reviewer', reasoningEffort: 'high' }, exec)

// 8. Image forwarding: omitted when inputModalities lacks 'image', included when present
mockSupportsImages = false
await toolCalls.get('consult_advisor').execute({ question: 'Check without vision' }, exec)
assert.equal(ctx.lastStreamContent.length, 1)
assert.match(ctx.lastStreamBody, /\[image #1 attached\]/)

mockSupportsImages = true
const result = await toolCalls.get('consult_advisor').execute({
  question: 'Is the plan complete?',
  focus: ['tests'],
  evidence: 'npm test — 12 passed',
}, exec)
assert.equal(ctx.lastStreamContent.length, 2)
assert.equal(ctx.lastStreamContent[1].type, 'image')
assert.equal(ctx.lastStreamContent[1].attachment.attachmentId, sampleImageRef.attachmentId)
assert.equal(ctx.lastStreamPurpose, 'advisor')
assert.equal(ctx.lastStreamSessionId, undefined)
assert.match(result.advice, /Requirement check/)
assert.equal(result.usage, '120 in / 30 out')
assert.equal(result.omitted, 0)

// 9. Second consultation includes earlier advice
const second = await toolCalls.get('consult_advisor').execute({ question: 'Anything left?' }, exec)
assert.ok(second.round > result.round)
assert.match(ctx.lastStreamBody, /Earlier advice in this task/)
assert.match(ctx.lastStreamBody, /Run `npm test`/)

// 10. Proactive periodic review mode: hides consult_advisor, silent on NO_CONCERNS, injects notice on concerns
await toolCalls.get('advisor_select').execute({ intervention: 'proactive', reviewEverySteps: 2, scope: 'session' }, exec)
assert.equal(consultationOffered(false, 'proactive'), false)

const preStep = handlers.get('agent/pre-step')[0]
const turnStopping = handlers.get('agent/turn-stopping')[0]
const toolExec = handlers.get('tools/execute')[0]
const baseDecision = { kind: 'enter', startsRequestSeries: true, messages: [] }
// NEXT-11: routine periodic check-ins run in the background; wait for the
// detached review to settle before asserting its status or delivering advice.
const settleBackground = async () => { await new Promise(resolve => setTimeout(resolve, 60)) }

// Step weight now accrues per tool call, not per pre-step: two writes = 2 steps.
const d1 = await preStep({ agent, step: 1, signal: exec.signal }, async () => baseDecision)
assert.equal(d1.messages.length, 0)

await toolExec({ agent, name: 'edit' }, async () => ({ isError: false }))
const d2 = await preStep({ agent, step: 2, signal: exec.signal }, async () => baseDecision)
assert.equal(d2.messages.length, 0)

// Second write reaches the interval -> periodic review; NO_CONCERNS stays silent.
await toolExec({ agent, name: 'edit' }, async () => ({ isError: false }))
nextAdvisorText = 'NO_CONCERNS'
const d3 = await preStep({ agent, step: 3, signal: exec.signal }, async () => baseDecision)
assert.equal(d3.messages.length, 0)
await settleBackground()
assert.equal(getLiveStatus('session-1').status, 'no_concerns')

// Reads only weigh 0.5, so a read plus one write (1.5) stays below the interval.
await toolExec({ agent, name: 'read' }, async () => ({ isError: false }))
await toolExec({ agent, name: 'edit' }, async () => ({ isError: false }))
const belowInterval = await preStep({ agent, step: 4, signal: exec.signal }, async () => baseDecision)
assert.equal(belowInterval.messages.length, 0)

// The next write crosses it.
await toolExec({ agent, name: 'edit' }, async () => ({ isError: false }))
nextAdvisorText = 'Missing null check in upload() before retrying.'
const d5 = await preStep({ agent, step: 5, signal: exec.signal }, async () => baseDecision)
// NEXT-11: the periodic check runs in the background, so the step that starts
// it is not blocked and carries no advice yet.
assert.equal(d5.startsRequestSeries, true)
assert.equal(d5.messages.length, 0)
await settleBackground()
assert.equal(getLiveStatus('session-1').status, 'advice')
// The finished advice is delivered as a notice at the next pre-step, and says
// which step it was computed from.
const d6 = await preStep({ agent, step: 6, signal: exec.signal }, async () => baseDecision)
assert.equal(d6.messages.length, 1)
assert.equal(d6.messages[0].source.kind, 'plugin:advisor-mode')
assert.equal(d6.messages[0].source.form, 'notice')
assert.match(d6.messages[0].content[0].text, /Missing null check/)
assert.match(d6.messages[0].content[0].text, /based on step 5/)
assert.match(d6.messages[0].content[0].text, /delivered at step 6/)

// Turn-stopping in periodic mode when dirty -> steers only when concerns found
await toolExec({ agent, name: 'edit' }, async () => ({ isError: false }))
nextAdvisorText = 'Run unit tests to verify the retry path.'
await turnStopping({ agent, turn: 1, signal: exec.signal })
assert.equal(agent.steered.length, 1)
assert.equal(agent.steered[0].source.kind, 'plugin:advisor-mode')
assert.match(agent.steered[0].content[0].text, /Run unit tests/)

// Exhaust per-turn cap on turn 1 (maxProactiveEndReviews = 3), then confirm turn 2 gets fresh reviews
for (let r = 0; r < 3; r++) {
  await toolExec({ agent, name: 'edit' }, async () => ({ isError: false }))
  await turnStopping({ agent, turn: 1, signal: exec.signal })
}
const steeredTurn1 = agent.steered.length
await toolExec({ agent, name: 'edit' }, async () => ({ isError: false }))
await turnStopping({ agent, turn: 2, signal: exec.signal })
assert.equal(agent.steered.length, steeredTurn1 + 1)

// 10b. Hybrid mode keeps consult_advisor AND the runtime backstop.
await toolCalls.get('advisor_select').execute({ intervention: 'hybrid', reviewEverySteps: 2, scope: 'session' }, exec)
assert.equal(consultationOffered(false, 'hybrid'), true)
await toolExec({ agent, name: 'read' }, async () => ({ isError: false }))
await toolExec({ agent, name: 'write' }, async () => ({ isError: false }))
nextAdvisorText = 'Hybrid backstop fired.'
await toolExec({ agent, name: 'write' }, async () => ({ isError: false }))
const hybridFire = await preStep({ agent, step: 9, signal: exec.signal }, async () => baseDecision)
assert.equal(hybridFire.messages.length, 0, 'the background check does not block this step')
await settleBackground()
const hybridDelivery = await preStep({ agent, step: 10, signal: exec.signal }, async () => baseDecision)
assert.equal(hybridDelivery.messages.length, 1)
assert.match(hybridDelivery.messages[0].content[0].text, /Hybrid backstop fired/)

// 10c. Consecutive failing tool calls force an early review even below the interval.
const stuckAgent = {
  id: 'session-stuck',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-stuck', cwd: '/tmp/proj' },
    deriveMessages: () => [
      { role: 'user', content: [{ type: 'text', text: 'fix the failing test' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'trying' }] },
    ],
  },
}
const stuckExec = { agent: stuckAgent, callId: 'call-stuck', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({ intervention: 'proactive', reviewEverySteps: 99, scope: 'session' }, stuckExec)
await toolExec({ agent: stuckAgent, name: 'bash' }, async () => ({ isError: true }))
await toolExec({ agent: stuckAgent, name: 'bash' }, async () => ({ isError: true }))
nextAdvisorText = 'Repeated failure: inspect the fixture path before retrying.'
const early = await preStep({ agent: stuckAgent, step: 3, signal: stuckExec.signal }, async () => baseDecision)
assert.equal(early.messages.length, 1)
// The stuck reason travels in the request to the advisor; the folded notice keeps
// the normal header so the transcript stays readable.
assert.match(ctx.lastStreamBody, /consecutive tool calls have failed/)
// The streak is captured before it is cleared: the advisor must see how many
// failures fired this review, not the zero left behind by the reset.
assert.match(ctx.lastStreamBody, /: 2 consecutive tool calls have failed/)

// 11. Switching to clear=true disables advisor for this session
const cleared = await toolCalls.get('advisor_select').execute({ clear: true, scope: 'session' }, exec)
assert.equal(cleared.cleared, true)
await assert.rejects(
  () => toolCalls.get('consult_advisor').execute({ question: 'Check' }, exec),
  /No advisor model is chosen/,
)

// Restore a valid advisor on a fresh session for error-degradation & truncation tests
const errAgent = {
  id: 'session-err',
  session: {
    header: { id: 'session-err' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'err task' }] }],
  },
}
const errExec = { agent: errAgent, callId: 'call-err', signal: new AbortController().signal }
ctx.llm.prepareCall = async () => ({
  context: { contextWindow: 32000 },
  stream: async function* () {
    yield { type: 'finish', reason: { kind: 'error', failure: { message: 'gateway down', code: 'E_DOWN' } } }
  },
})
const unavailable = await toolCalls.get('consult_advisor').execute({ question: 'Review?' }, errExec)
assert.equal(unavailable.unavailable, true)
assert.match(unavailable.advice, /Advisor unavailable: gateway down/)

ctx.llm.prepareCall = async () => { throw new Error('route retired') }
const retired = await toolCalls.get('consult_advisor').execute({ question: 'Review?' }, errExec)
assert.equal(retired.unavailable, true)
assert.match(retired.advice, /Advisor unavailable: route retired/)

ctx.llm.resolveModelInfo = async (provider, model) => ({
  provider,
  id: model,
  name: model,
  context: { contextWindow: 4000 },
  reasoning: { efforts: [{ id: 'low' }, { id: 'high' }], defaultEffort: 'high' },
})
ctx.llm.prepareCall = async (config) => {
  ctx.lastPrepare = config
  return {
    context: { contextWindow: 4000 },
    stream: async function* (options) {
      ctx.lastStreamBody = options.messages[0].content[0].text
      yield { type: 'text-delta', index: 0, text: 'ok' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
}
const bigAgent = {
  id: 'session-2',
  session: {
    header: { id: 'session-2' },
    deriveMessages: () => [
      { role: 'user', content: [{ type: 'text', text: 'the original task' }] },
      ...Array.from({ length: 400 }, (_, index) => ({
        role: index % 2 === 0 ? 'assistant' : 'tool',
        source: { kind: index % 2 === 0 ? 'model' : 'tool', callId: 'x' },
        content: [{ type: 'text', text: `${index}:`.padEnd(2000, 'z') }],
      })),
      { role: 'assistant', content: [{ type: 'text', text: 'the newest message' }] },
    ],
  },
}
const fitted = await toolCalls.get('consult_advisor').execute({ question: 'Review' }, { agent: bigAgent, callId: 'call-2', signal: new AbortController().signal })
assert.ok(fitted.omitted > 0 || fitted.folded > 0)
assert.match(ctx.lastStreamBody, /omitted|…/)
assert.match(ctx.lastStreamBody, /the original task/)
assert.match(ctx.lastStreamBody, /the newest message/)
// The fit is now token-budgeted: 8,000 tokens of latin source is at most
// ~3.8 chars/token, so the body must stay well under the naive 60k dump.
assert.ok(ctx.lastStreamBody.length < 34_000, `fitted body was ${ctx.lastStreamBody.length} chars`)

// max-tokens truncation preserves partial advice and adds truncation note
ctx.llm.prepareCall = async (config) => ({
  config,
  context: { contextWindow: 32000 },
  stream: async function* () {
    yield { type: 'text-delta', index: 0, text: 'Partial advice before limit' }
    yield { type: 'finish', reason: { kind: 'max-tokens' } }
  },
})
const truncAgent = {
  id: 'session-trunc',
  session: {
    header: { id: 'session-trunc' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'trunc task' }] }],
  },
}
const truncated = await toolCalls.get('consult_advisor').execute({ question: 'Check' }, { agent: truncAgent, callId: 'call-t', signal: new AbortController().signal })
assert.match(truncated.advice, /Partial advice before limit/)
assert.match(truncated.note, /Truncated/)

// User sending a new message interrupts an in-flight consultation immediately
const inboxHandler = handlers.get('agent/inbox/inserted')[0]
const slowAgent = {
  id: 'session-slow',
  session: {
    header: { id: 'session-slow' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'slow task' }] }],
  },
}
ctx.llm.prepareCall = async (config) => ({
  config,
  context: { contextWindow: 32000 },
  stream: async function* (options) {
    await new Promise((resolve) => {
      options.signal.addEventListener('abort', resolve, { once: true })
    })
  },
})
const pendingConsult = toolCalls.get('consult_advisor').execute({}, { agent: slowAgent, callId: 'call-slow', signal: new AbortController().signal })
await new Promise(r => setTimeout(r, 20))
// A plugin notice must NOT interrupt, whereas a real user message MUST interrupt
inboxHandler({ agent: slowAgent, message: { role: 'user', source: { kind: 'plugin:advisor-mode' } } })
inboxHandler({ agent: slowAgent, message: { role: 'user', source: { kind: 'user' } } })
const interrupted = await pendingConsult
assert.equal(interrupted.interrupted, true)
assert.match(interrupted.advice, /interrupted/)

// Restore a normal advisor route for the regression tests below.
nextAdvisorText = 'Looks fine.'
ctx.llm.prepareCall = async (config) => ({
  config,
  context: { contextWindow: 32000 },
  stream: async function* (options) {
    ctx.lastStreamBody = options.messages[0].content[0].text
    yield { type: 'text-delta', index: 0, text: nextAdvisorText }
    yield { type: 'finish', reason: { kind: 'stop' } }
  },
})

// 12. The advisor's own tools must not re-arm the change gate. Consulting used
// to dirty the workspace a second time by way of the tools/execute fallback, so
// the same turn then demanded the review it had just completed.
const cleanAgent = {
  id: 'session-clean',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-clean', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'clean task' }] }],
  },
}
const cleanExec = { agent: cleanAgent, callId: 'call-clean', signal: new AbortController().signal }
await toolExec({ agent: cleanAgent, name: 'consult_advisor' }, () => toolCalls.get('consult_advisor').execute({ question: 'Check' }, cleanExec))
await turnStopping({ agent: cleanAgent, turn: 1, signal: cleanExec.signal })
assert.equal(cleanAgent.steered.length, 0, 'a consultation must not trigger the finish nudge')
// `todo_write` and friends are session state, not workspace changes, either.
await toolExec({ agent: cleanAgent, name: 'todo_write' }, async () => ({ isError: false }))
await turnStopping({ agent: cleanAgent, turn: 1, signal: cleanExec.signal })
assert.equal(cleanAgent.steered.length, 0, 'session-only tools must not dirty the workspace')
// Memory plugins store outside the tree; a saved memory is not a repo change.
await toolExec({ agent: cleanAgent, name: 'memory_save' }, async () => ({ isError: false }))
await turnStopping({ agent: cleanAgent, turn: 1, signal: cleanExec.signal })
assert.equal(cleanAgent.steered.length, 0, 'memory tools must not dirty the workspace')

// The per-task usage ledger is published for the Host UI (numbers only).
const cleanUsage = getTaskUsage('session-clean')
assert.ok(cleanUsage !== undefined)
assert.ok(cleanUsage.calls >= 1)
assert.ok(cleanUsage.input > 0 || cleanUsage.output > 0 || cleanUsage.calls > 0)

// 13. A failure streak that fired a review must be cleared, otherwise every
// following failing call re-fires the review and burns the budget.
await toolExec({ agent: stuckAgent, name: 'bash' }, async () => ({ isError: true }))
const afterStuck = await preStep({ agent: stuckAgent, step: 4, signal: stuckExec.signal }, async () => baseDecision)
assert.equal(afterStuck.messages.length, 0, 'one failing call after a stuck review must not re-fire it')

// 14. The on-demand nudge budget is per turn: a long session must not exhaust it
// in its first task and then never remind again.
const nudgeAgent = {
  id: 'session-nudge',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-nudge', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'nudge task' }] }],
  },
}
const nudgeExec = { agent: nudgeAgent, callId: 'call-nudge', signal: new AbortController().signal }
for (let index = 0; index < 2; index += 1) {
  await toolExec({ agent: nudgeAgent, name: 'write' }, async () => ({ isError: false }))
  await turnStopping({ agent: nudgeAgent, turn: 1, signal: nudgeExec.signal })
}
assert.equal(nudgeAgent.steered.length, 2)
await toolExec({ agent: nudgeAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: nudgeAgent, turn: 1, signal: nudgeExec.signal })
assert.equal(nudgeAgent.steered.length, 2, 'the per-turn nudge cap still holds')
await toolExec({ agent: nudgeAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: nudgeAgent, turn: 2, signal: nudgeExec.signal })
assert.equal(nudgeAgent.steered.length, 3, 'a new turn gets a fresh nudge budget')

// 15. A consultation of already-changed work carries repository evidence.
let evidenceRepo
try {
  evidenceRepo = mkdtempSync(join(tmpdir(), 'advisor-repo-'))
  execFileSync('git', ['init', '-q'], { cwd: evidenceRepo, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'], { cwd: evidenceRepo, stdio: 'ignore' })
  writeFileSync(join(evidenceRepo, 'app.js'), 'export const answer = 42\n')
  // A stray credential file must never be forwarded to the model provider.
  writeFileSync(join(evidenceRepo, '.env'), 'ADVISOR_TEST_SECRET=please-do-not-forward\n')
} catch {
  evidenceRepo = undefined
}
if (evidenceRepo !== undefined) {
  const evidenceAgent = {
    id: 'session-evidence',
    session: {
      header: { id: 'session-evidence', cwd: evidenceRepo },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'edit app.js' }] }],
    },
  }
  const evidenceExec = { agent: evidenceAgent, callId: 'call-evidence', signal: new AbortController().signal }
  // A write marks the workspace dirty; the next consultation must add the diff.
  await toolExec({ agent: evidenceAgent, name: 'write' }, async () => ({ isError: false }))
  await toolCalls.get('consult_advisor').execute({ question: 'Did the change land?' }, evidenceExec)
  assert.match(ctx.lastStreamBody, /repository evidence collected by the runtime/)
  assert.match(ctx.lastStreamBody, /app\.js/)
  // A new file has no diff: its content must travel as an excerpt, otherwise
  // greenfield work is invisible to the review.
  assert.match(ctx.lastStreamBody, /--- new file: app\.js/)
  assert.match(ctx.lastStreamBody, /export const answer = 42/)
  assert.doesNotMatch(ctx.lastStreamBody, /please-do-not-forward/)
}

// 16. The on-demand finish reminder must leave the change unreviewed: the
// consultation it asks for still has to carry the repository evidence.
if (evidenceRepo !== undefined) {
  const nudgeEvidenceAgent = {
    id: 'session-nudge-evidence',
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id: 'session-nudge-evidence', cwd: evidenceRepo },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'deliver the change' }] }],
    },
  }
  const nudgeEvidenceExec = { agent: nudgeEvidenceAgent, callId: 'call-ne', signal: new AbortController().signal }
  await toolExec({ agent: nudgeEvidenceAgent, name: 'write' }, async () => ({ isError: false }))
  await turnStopping({ agent: nudgeEvidenceAgent, turn: 1, signal: nudgeEvidenceExec.signal })
  assert.equal(nudgeEvidenceAgent.steered.length, 1, 'an unreviewed change earns one reminder')
  // The same change must not nag again on the next stopping check.
  await turnStopping({ agent: nudgeEvidenceAgent, turn: 1, signal: nudgeEvidenceExec.signal })
  assert.equal(nudgeEvidenceAgent.steered.length, 1, 'the reminder is per change, not per stopping check')
  await toolCalls.get('consult_advisor').execute({ question: 'Ready to deliver?' }, nudgeEvidenceExec)
  assert.match(ctx.lastStreamBody, /repository evidence collected by the runtime/)
  assert.match(ctx.lastStreamBody, /--- new file: app\.js/)
}

// 17. A failed review must not clear the unreviewed change: the pre-delivery
// check retries while the route is failing, then gives up for the turn and
// recovers on the next one.
const retryAgent = {
  id: 'session-retry',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-retry', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'retry task' }] }],
  },
}
const retryExec = { agent: retryAgent, callId: 'call-retry', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({ intervention: 'proactive', reviewEverySteps: 99, scope: 'session' }, retryExec)
let failedReviews = 0
ctx.llm.prepareCall = async () => ({
  context: { contextWindow: 32000 },
  stream: async function* () {
    failedReviews += 1
    yield { type: 'finish', reason: { kind: 'error', failure: { message: 'gateway down' } } }
  },
})
await toolExec({ agent: retryAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: retryAgent, turn: 1, signal: retryExec.signal })
assert.equal(failedReviews, 1)
assert.equal(retryAgent.steered.length, 0)
await turnStopping({ agent: retryAgent, turn: 1, signal: retryExec.signal })
assert.equal(failedReviews, 2, 'a failed review leaves the change unreviewed, so the check retries')
await turnStopping({ agent: retryAgent, turn: 1, signal: retryExec.signal })
assert.equal(failedReviews, 2, 'two failures stop retrying for this turn')
await turnStopping({ agent: retryAgent, turn: 2, signal: retryExec.signal })
assert.equal(failedReviews, 3, 'a new turn may try the advisor again')

// Restore the normal route for the remaining checks.
ctx.llm.prepareCall = async (config) => ({
  config,
  context: { contextWindow: 32000 },
  stream: async function* (options) {
    ctx.lastStreamBody = options.messages[0].content[0].text
    ctx.lastStreamSystem = options.system
    yield { type: 'text-delta', index: 0, text: nextAdvisorText }
    yield { type: 'finish', reason: { kind: 'stop' } }
  },
})

// 18. A repository with no first commit yet still reports the staged change.
let stagedRepo
try {
  stagedRepo = mkdtempSync(join(tmpdir(), 'advisor-staged-'))
  execFileSync('git', ['init', '-q'], { cwd: stagedRepo, stdio: 'ignore' })
  writeFileSync(join(stagedRepo, 'staged.js'), 'export const staged = true\n')
  execFileSync('git', ['add', 'staged.js'], { cwd: stagedRepo, stdio: 'ignore' })
} catch {
  stagedRepo = undefined
}
if (stagedRepo !== undefined) {
  const stagedAgent = {
    id: 'session-staged',
    session: {
      header: { id: 'session-staged', cwd: stagedRepo },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'review the staged change' }] }],
    },
  }
  const stagedExec = { agent: stagedAgent, callId: 'call-staged', signal: new AbortController().signal }
  await toolExec({ agent: stagedAgent, name: 'write' }, async () => ({ isError: false }))
  await toolCalls.get('consult_advisor').execute({ question: 'Is the staged change complete?' }, stagedExec)
  assert.match(ctx.lastStreamBody, /repository evidence collected by the runtime/)
  assert.match(ctx.lastStreamBody, /staged\.js/)
  assert.match(ctx.lastStreamBody, /export const staged = true/)
}

// 19. Mid-task and pre-delivery reviews share one system prompt: switching it
// would invalidate the provider's prompt cache for the whole conversation.
const cacheAgent = {
  id: 'session-cache',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-cache', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'cache task' }] }],
  },
}
const cacheExec = { agent: cacheAgent, callId: 'call-cache', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({ intervention: 'proactive', reviewEverySteps: 1, scope: 'session' }, cacheExec)
nextAdvisorText = 'NO_CONCERNS'
await toolExec({ agent: cacheAgent, name: 'write' }, async () => ({ isError: false }))
const midCheck = await preStep({ agent: cacheAgent, step: 1, signal: cacheExec.signal }, async () => baseDecision)
assert.equal(midCheck.messages.length, 0)
await settleBackground()
const midSystem = ctx.lastStreamSystem
assert.match(ctx.lastStreamBody, /mid-task checkpoint/)
await toolExec({ agent: cacheAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: cacheAgent, turn: 1, signal: cacheExec.signal })
assert.equal(ctx.lastStreamSystem, midSystem, 'both review kinds must send the same system prompt')
assert.match(ctx.lastStreamBody, /pre-delivery check/)

// 20. The streaming workspace fingerprint treats a no-op shell call as no
// change, and a real edit as a change.
let fingerprintRepo
try {
  fingerprintRepo = mkdtempSync(join(tmpdir(), 'advisor-fp-'))
  execFileSync('git', ['init', '-q'], { cwd: fingerprintRepo, stdio: 'ignore' })
  writeFileSync(join(fingerprintRepo, 'a.txt'), 'one\n')
  execFileSync('git', ['add', 'a.txt'], { cwd: fingerprintRepo, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-m', 'init'], { cwd: fingerprintRepo, stdio: 'ignore' })
} catch {
  fingerprintRepo = undefined
}
if (fingerprintRepo !== undefined) {
  const fpAgent = {
    id: 'session-fingerprint',
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id: 'session-fingerprint', cwd: fingerprintRepo },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'run a command' }] }],
    },
  }
  const fpExec = { agent: fpAgent, callId: 'call-fp', signal: new AbortController().signal }
  await toolExec({ agent: fpAgent, name: 'bash' }, async () => ({ isError: false }))
  await turnStopping({ agent: fpAgent, turn: 1, signal: fpExec.signal })
  assert.equal(fpAgent.steered.length, 0, 'a read-only shell call must not dirty the workspace')
  // The shell call itself is what writes, which is exactly what the
  // before/after fingerprint compares.
  await toolExec({ agent: fpAgent, name: 'bash' }, async () => {
    writeFileSync(join(fingerprintRepo, 'a.txt'), 'two\n')
    return { isError: false }
  })
  await turnStopping({ agent: fpAgent, turn: 1, signal: fpExec.signal })
  assert.equal(fpAgent.steered.length, 1, 'a changed tree still earns the reminder')
}

// 21. A reasoning model reports a thinking phase before it writes an answer.
const thinkAgent = {
  id: 'session-think',
  session: {
    header: { id: 'session-think' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'think task' }] }],
  },
}
const thinkExec = { agent: thinkAgent, callId: 'call-think', signal: new AbortController().signal }
ctx.llm.prepareCall = async (config) => ({
  config,
  context: { contextWindow: 32000 },
  stream: async function* (options) {
    ctx.lastStreamBody = options.messages[0].content[0].text
    yield { type: 'reasoning-delta', text: 'weighing the options' }
    await new Promise(resolve => setTimeout(resolve, 15))
    yield { type: 'text-delta', text: 'Answer after thinking' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  },
})
const thinking = toolCalls.get('consult_advisor').execute({ question: 'Check' }, thinkExec)
await new Promise(resolve => setTimeout(resolve, 5))
const liveThinking = getLiveStatus('session-think')
assert.equal(liveThinking.phase, 'thinking')
assert.ok(liveThinking.reasoning > 0)
assert.match((await thinking).advice, /Answer after thinking/)

// 22. includeDiff overrides the evidence decision in both directions.
if (evidenceRepo !== undefined) {
  const diffAgent = {
    id: 'session-diff-override',
    session: {
      header: { id: 'session-diff-override', cwd: evidenceRepo },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'review the diff' }] }],
    },
  }
  const diffExec = { agent: diffAgent, callId: 'call-diff', signal: new AbortController().signal }
  await toolExec({ agent: diffAgent, name: 'write' }, async () => ({ isError: false }))
  await toolCalls.get('consult_advisor').execute({ question: 'No diff please', includeDiff: false }, diffExec)
  assert.doesNotMatch(ctx.lastStreamBody, /repository evidence collected by the runtime/)
  // The tree is clean after that review, yet the caller can force the evidence.
  await toolCalls.get('consult_advisor').execute({ question: 'Diff please', includeDiff: true }, diffExec)
  assert.match(ctx.lastStreamBody, /repository evidence collected by the runtime/)
}

// 23. The selector receives review counts and one-line recent advice.
const thinkReviews = getTaskReviews('session-think')
assert.ok(thinkReviews.reviews >= 1)
assert.equal(thinkReviews.advised, 1)
// The wire contract the selector reads: `noConcerns`, never `concerns`.
assert.equal(thinkReviews.noConcerns, 0)
assert.equal(thinkReviews.concerns, undefined)
assert.equal(thinkReviews.recent.length, 1)
assert.equal(thinkReviews.recent[0].kind, 'consult')

// 24. Plan mode suppresses step-count reviews, but a failure streak still fires
// and leaving plan mode restores the normal cadence.
const planAgent = {
  id: 'session-plan',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-plan', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'plan a refactor' }] }],
  },
}
const planExec = { agent: planAgent, callId: 'call-plan', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({ intervention: 'proactive', reviewEverySteps: 1, scope: 'session' }, planExec)
planModeValue = { get: () => ({ active: true }) }
await toolExec({ agent: planAgent, name: 'write' }, async () => ({ isError: false }))
await toolExec({ agent: planAgent, name: 'write' }, async () => ({ isError: false }))
nextAdvisorText = 'Leave plan mode before acting.'
const duringPlan = await preStep({ agent: planAgent, step: 5, signal: planExec.signal }, async () => baseDecision)
assert.equal(duringPlan.messages.length, 0, 'plan-mode exploration must not be interrupted')
assert.equal(getLiveStatus('session-plan'), undefined)
planModeValue = undefined
const afterPlan = await preStep({ agent: planAgent, step: 6, signal: planExec.signal }, async () => baseDecision)
assert.equal(afterPlan.messages.length, 0)
await settleBackground()
const planDelivery = await preStep({ agent: planAgent, step: 7, signal: planExec.signal }, async () => baseDecision)
assert.equal(planDelivery.messages.length, 1, 'leaving plan mode restores the step cadence')

// 25. Runtime notice summaries follow the user's language.
const englishAgent = {
  id: 'session-english',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-english', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'please fix the failing test' }] }],
  },
}
const englishExec = { agent: englishAgent, callId: 'call-english', signal: new AbortController().signal }
await toolExec({ agent: englishAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: englishAgent, turn: 1, signal: englishExec.signal })
assert.equal(englishAgent.steered.length, 1)
assert.match(englishAgent.steered[0].source.summary, /^Reminder:/)

// 26. Preset review guidelines are appended to every review request.
const guidelineTools = new Map()
const guidelineCtx = {
  tools: { register: definition => guidelineTools.set(definition.name, definition) },
  get(name) {
    if (name === 'systemPrompt') return { section: () => () => {} }
    if (name === 'llm') return ctx.llm
    return undefined
  },
  effect(fn) { fn(); return () => {} },
  inject(deps, fn) {
    if (deps.includes('tools')) fn(guidelineCtx)
  },
  on() { return () => {} },
}
apply(guidelineCtx, { reviewGuidelines: ['Prefer backward compatibility.', 'Check concurrency safety.'] })
const guidelineAgent = {
  id: 'session-guidelines',
  session: {
    header: { id: 'session-guidelines' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'review this' }] }],
  },
}
await guidelineTools.get('consult_advisor').execute(
  { question: 'Check' },
  { agent: guidelineAgent, callId: 'call-guideline', signal: new AbortController().signal },
)
assert.match(ctx.lastStreamBody, /Additional review focus set by the user/)
assert.match(ctx.lastStreamBody, /Prefer backward compatibility\./)
assert.match(ctx.lastStreamBody, /Check concurrency safety\./)

// v0.7.1 regression tests -----------------------------------------------------

function installHealthyAdvisor(answer) {
  nextAdvisorText = answer
  ctx.llm.prepareCall = async (config) => ({
    config,
    context: { contextWindow: 32000 },
    stream: async function* (options) {
      ctx.lastStreamBody = options.messages[0].content[0].text
      yield { type: 'text-delta', index: 0, text: nextAdvisorText }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
}

// 27. FIX-4: a subagent must not consult the advisor itself — its call would
// settle the ROOT task's gate and live status from its own history.
const subAgent = {
  id: 'session-subagent',
  session: {
    header: { id: 'session-subagent', parentSession: 'session-1' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'subtask' }] }],
  },
}
assert.equal(consultationOffered(true, 'hybrid'), false)
assert.equal(consultationOffered(false, 'hybrid'), true)

// 28. FIX-3: a skipped/disabled advisor is re-armed by a real route change,
// including one made through the Host UI (the preference file) mid-task.
installHealthyAdvisor('Looks fine.')
const reArmAgent = {
  id: 'session-rearm',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-rearm', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 're-arm task' }] }],
  },
}
const reArmExec = { agent: reArmAgent, callId: 'call-rearm', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'fast', scope: 'session' }, reArmExec)
await toolCalls.get('advisor_select').execute({ clear: true, scope: 'session' }, reArmExec)
await toolExec({ agent: reArmAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: reArmAgent, turn: 1, signal: reArmExec.signal })
assert.equal(reArmAgent.steered.length, 0, 'a declined task stays silent')
// The Web UI writes the same preference document directly.
writeAdvisorPreference({
  scope: 'session',
  sessionId: 'session-rearm',
  hasSelection: true,
  selection: { provider: 'mock', model: 'fast' },
})
await turnStopping({ agent: reArmAgent, turn: 1, signal: reArmExec.signal })
assert.equal(reArmAgent.steered.length, 1, 're-enabling via the Web UI clears the skip state')

// 28b. FIX-3: skipping the picker while a route is ALREADY configured must keep
// the task declined — an unchanged route is not a re-enable.
const skipAgent = {
  id: 'session-skip',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-skip', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'skip the picker' }] }],
  },
}
const skipExec = { agent: skipAgent, callId: 'call-skip', signal: new AbortController().signal }
nextQuestionResult = { answers: [{ id: 'advisor-model', selected: [], custom: undefined }] }
const skipped = await toolCalls.get('advisor_select').execute({}, skipExec)
assert.match(skipped.message, /skipped choosing/)
nextQuestionResult = { answers: [{ id: 'advisor-model', selected: ['Reviewer · mock'], custom: undefined }] }
await toolExec({ agent: skipAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: skipAgent, turn: 1, signal: skipExec.signal })
assert.equal(skipAgent.steered.length, 0, 'an unchanged route does not un-decline the task')

// 28c. FIX-3: clear + re-enable the same model with no effectiveFor call in
// between still counts as a real transition (the clear records `none`).
const sameRouteAgent = {
  id: 'session-same-route',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-same-route', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'same route task' }] }],
  },
}
const sameRouteExec = { agent: sameRouteAgent, callId: 'call-sr', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'fast', scope: 'session' }, sameRouteExec)
await toolCalls.get('advisor_select').execute({ clear: true, scope: 'session' }, sameRouteExec)
writeAdvisorPreference({
  scope: 'session',
  sessionId: 'session-same-route',
  hasSelection: true,
  selection: { provider: 'mock', model: 'fast' },
})
await toolExec({ agent: sameRouteAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: sameRouteAgent, turn: 1, signal: sameRouteExec.signal })
assert.equal(sameRouteAgent.steered.length, 1, 're-enabling the same route after a clear re-arms the task')

// 29. FIX-3: switching to a healthy route within the same turn clears the
// failure breaker, so the rest of the turn is not left without an advisor.
const breakerAgent = {
  id: 'session-breaker',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-breaker', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'breaker task' }] }],
  },
}
const breakerExec = { agent: breakerAgent, callId: 'call-breaker', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({
  provider: 'mock',
  model: 'reviewer',
  intervention: 'proactive',
  reviewEverySteps: 99,
  scope: 'session',
}, breakerExec)
let breakerAttempts = 0
ctx.llm.prepareCall = async () => ({
  context: { contextWindow: 32000 },
  stream: async function* () {
    breakerAttempts += 1
    yield { type: 'finish', reason: { kind: 'error', failure: { message: 'gateway down' } } }
  },
})
await toolExec({ agent: breakerAgent, name: 'write' }, async () => ({ isError: false }))
await turnStopping({ agent: breakerAgent, turn: 1, signal: breakerExec.signal })
await turnStopping({ agent: breakerAgent, turn: 1, signal: breakerExec.signal })
assert.equal(breakerAttempts, 2)
await turnStopping({ agent: breakerAgent, turn: 1, signal: breakerExec.signal })
assert.equal(breakerAttempts, 2, 'the open breaker stops retrying inside one turn')
installHealthyAdvisor('Recovered route advice.')
await toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'fast', scope: 'session' }, breakerExec)
await turnStopping({ agent: breakerAgent, turn: 1, signal: breakerExec.signal })
assert.equal(breakerAttempts, 2, 'the model switch itself is not a review call')
assert.equal(breakerAgent.steered.length, 1, 'a switched route gets a fresh attempt in the same turn')

// 30. FIX-5: a review that could not reach the advisor leaves the step counter
// intact, so the check is retried instead of being silently dropped.
const retryStepAgent = {
  id: 'session-retry-step',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-retry-step', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'retry step task' }] }],
  },
}
const retryStepExec = { agent: retryStepAgent, callId: 'call-rs', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({
  provider: 'mock',
  model: 'fast',
  intervention: 'hybrid',
  reviewEverySteps: 1,
  scope: 'session',
}, retryStepExec)
await toolExec({ agent: retryStepAgent, name: 'write' }, async () => ({ isError: false }))
let retryStepCalls = 0
ctx.llm.prepareCall = async () => ({
  context: { contextWindow: 32000 },
  stream: async function* () {
    retryStepCalls += 1
    yield { type: 'finish', reason: { kind: 'error', failure: { message: 'gateway down' } } }
  },
})
const failedStep = await preStep({ agent: retryStepAgent, step: 1, signal: retryStepExec.signal }, async () => baseDecision)
await settleBackground()
assert.equal(retryStepCalls, 1)
assert.equal(failedStep.messages.length, 0)
installHealthyAdvisor('Retried periodic advice.')
const retriedStep = await preStep({ agent: retryStepAgent, step: 2, signal: retryStepExec.signal }, async () => baseDecision)
assert.equal(retriedStep.messages.length, 0)
await settleBackground()
const retriedDelivery = await preStep({ agent: retryStepAgent, step: 3, signal: retryStepExec.signal }, async () => baseDecision)
assert.equal(retriedDelivery.messages.length, 1, 'an unavailable review keeps the drift un-reviewed, so it retries')
assert.match(retriedDelivery.messages[0].content[0].text, /Retried periodic advice/)

// 31. FIX-5: an interrupted pre-delivery review must not consume the per-turn
// review budget (maxProactiveEndReviews = 3), which the old code did.
const interruptedEndAgent = {
  id: 'session-interrupted-end',
  steered: [],
  steer(msg) { this.steered.push(msg) },
  session: {
    header: { id: 'session-interrupted-end', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'end review task' }] }],
  },
}
const interruptedEndExec = { agent: interruptedEndAgent, callId: 'call-ie', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({
  provider: 'mock',
  model: 'fast',
  intervention: 'proactive',
  reviewEverySteps: 99,
  scope: 'session',
}, interruptedEndExec)
await toolExec({ agent: interruptedEndAgent, name: 'write' }, async () => ({ isError: false }))
ctx.llm.prepareCall = async (config) => ({
  config,
  context: { contextWindow: 32000 },
  stream: async function* (options) {
    await new Promise((resolve) => {
      options.signal.addEventListener('abort', resolve, { once: true })
    })
  },
})
const pendingEndReview = turnStopping({ agent: interruptedEndAgent, turn: 1, signal: interruptedEndExec.signal })
await new Promise(resolve => setTimeout(resolve, 20))
inboxHandler({ agent: interruptedEndAgent, message: { role: 'user', source: { kind: 'user' } } })
await pendingEndReview
assert.equal(interruptedEndAgent.steered.length, 0, 'an interrupted review produced no verdict')
installHealthyAdvisor('Real end review advice.')
for (let index = 0; index < 3; index += 1) {
  await toolExec({ agent: interruptedEndAgent, name: 'write' }, async () => ({ isError: false }))
  await turnStopping({ agent: interruptedEndAgent, turn: 1, signal: interruptedEndExec.signal })
}
assert.equal(interruptedEndAgent.steered.length, 3, 'the interrupted call did not use up the per-turn budget')

// 32. FIX-5: the usage ledger that `advisor_models` already returned is now
// rendered for the main model too.
installHealthyAdvisor('Looks fine.')
const modelsValue = await toolCalls.get('advisor_models').execute({}, cleanExec)
assert.match(modelsValue.spend, /advisor so far:/)
const modelsRendered = toolCalls.get('advisor_models').output.render({}, modelsValue)
assert.match(modelsRendered[0].text, /advisor so far:/)

// 33. FIX-6: a new file whose name contains spaces/CJK is excerpted, a symlink
// is never read, and a tracked credential file keeps its path but not its body.
let hardenedRepo
try {
  hardenedRepo = mkdtempSync(join(tmpdir(), 'advisor-hardened-'))
  execFileSync('git', ['init', '-q'], { cwd: hardenedRepo, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'], { cwd: hardenedRepo, stdio: 'ignore' })
  writeFileSync(join(hardenedRepo, '.npmrc'), 'registry=https://registry.example/\n')
  execFileSync('git', ['add', '.npmrc'], { cwd: hardenedRepo, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-m', 'config'], { cwd: hardenedRepo, stdio: 'ignore' })
  writeFileSync(join(hardenedRepo, '.npmrc'), 'registry=https://registry.example/\n//registry.example/:_authToken=SUPER-SECRET-TOKEN\n')
  // A credential file under a non-ASCII directory: `core.quotepath=false` must
  // keep the basename visible to the filter.
  mkdirSync(join(hardenedRepo, '配置'), { recursive: true })
  writeFileSync(join(hardenedRepo, '配置', '.env'), 'A=1\n')
  execFileSync('git', ['add', '配置/.env'], { cwd: hardenedRepo, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-m', 'cjk config'], { cwd: hardenedRepo, stdio: 'ignore' })
  writeFileSync(join(hardenedRepo, '配置', '.env'), 'A=1\nCJK_TOKEN=CJK-SECRET-TOKEN\n')
  // A credential file renamed to a harmless-looking name: the old side of the
  // rename still names the secret, so both sides must be inspected.
  const baseEnv = Array.from({ length: 10 }, (_, index) => `KEY_${index}=safe\n`).join('')
  writeFileSync(join(hardenedRepo, '.env'), baseEnv)
  execFileSync('git', ['add', '.env'], { cwd: hardenedRepo, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-m', 'env'], { cwd: hardenedRepo, stdio: 'ignore' })
  execFileSync('git', ['mv', '.env', 'notes.txt'], { cwd: hardenedRepo, stdio: 'ignore' })
  writeFileSync(join(hardenedRepo, 'notes.txt'), baseEnv.replace('KEY_5=safe', 'KEY_5=RENAMED-SECRET'))
  writeFileSync(join(hardenedRepo, '中文 文件.txt'), 'export const 中文 = 1\n')
  try {
    symlinkSync('/etc/hosts', join(hardenedRepo, 'outside-link.txt'))
  } catch {
    // Some CI filesystems disallow symlinks; the assertion below is conditional.
  }
} catch {
  hardenedRepo = undefined
}
if (hardenedRepo !== undefined) {
  const hardenedAgent = {
    id: 'session-hardened',
    session: {
      header: { id: 'session-hardened', cwd: hardenedRepo },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'review the hardened repo' }] }],
    },
  }
  const hardenedExec = { agent: hardenedAgent, callId: 'call-hardened', signal: new AbortController().signal }
  await toolExec({ agent: hardenedAgent, name: 'write' }, async () => ({ isError: false }))
  await toolCalls.get('consult_advisor').execute({ question: 'Check the evidence', includeDiff: true }, hardenedExec)
  assert.match(ctx.lastStreamBody, /--- new file: 中文 文件\.txt/)
  assert.match(ctx.lastStreamBody, /export const 中文 = 1/)
  assert.match(ctx.lastStreamBody, /content withheld: the path looks like a credential file/)
  assert.match(ctx.lastStreamBody, /b\/\.npmrc/)
  assert.doesNotMatch(ctx.lastStreamBody, /SUPER-SECRET-TOKEN/)
  assert.match(ctx.lastStreamBody, /配置\/\.env/)
  assert.doesNotMatch(ctx.lastStreamBody, /CJK-SECRET-TOKEN/, 'a quoted non-ASCII credential path is still filtered')
  assert.ok((ctx.lastStreamBody.match(/content withheld/g) ?? []).length >= 3, 'both secret files and the rename source are masked')
  assert.doesNotMatch(ctx.lastStreamBody, /RENAMED-SECRET/, 'a renamed credential file is filtered by its source path')
  assert.doesNotMatch(ctx.lastStreamBody, /--- new file: outside-link\.txt/)
}

// 34. FIX-6: when the first changed file alone exceeds the diff budget it is
// reported as truncated, not as "not shown" (it IS partially shown).
let bigDiffRepo
try {
  bigDiffRepo = mkdtempSync(join(tmpdir(), 'advisor-bigdiff-'))
  execFileSync('git', ['init', '-q'], { cwd: bigDiffRepo, stdio: 'ignore' })
  writeFileSync(join(bigDiffRepo, 'big.txt'), `${'a'.repeat(30_000)}\n`)
  execFileSync('git', ['add', 'big.txt'], { cwd: bigDiffRepo, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-m', 'big'], { cwd: bigDiffRepo, stdio: 'ignore' })
  writeFileSync(join(bigDiffRepo, 'big.txt'), `${'b'.repeat(30_000)}\n`)
} catch {
  bigDiffRepo = undefined
}
if (bigDiffRepo !== undefined) {
  const bigDiffAgent = {
    id: 'session-bigdiff',
    session: {
      header: { id: 'session-bigdiff', cwd: bigDiffRepo },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'review the big diff' }] }],
    },
  }
  const bigDiffExec = { agent: bigDiffAgent, callId: 'call-bigdiff', signal: new AbortController().signal }
  await toolExec({ agent: bigDiffAgent, name: 'write' }, async () => ({ isError: false }))
  await toolCalls.get('consult_advisor').execute({ question: 'Check the big diff', includeDiff: true }, bigDiffExec)
  assert.match(ctx.lastStreamBody, /first file clipped: a\/big\.txt b\/big\.txt/)
  assert.doesNotMatch(ctx.lastStreamBody, /not shown: a\/big\.txt/)
}

// 35. FIX-7: an injected runtime notice is labelled as such, so the advisor
// does not read the plugin's own reminder as a user requirement.
const noticeAgent = {
  id: 'session-notice',
  session: {
    header: { id: 'session-notice', cwd: '/tmp/proj' },
    deriveMessages: () => [
      { role: 'user', content: [{ type: 'text', text: 'the real user task' }] },
      {
        role: 'user',
        source: { kind: 'plugin:advisor-mode', form: 'notice', summary: 'Reminder' },
        content: [{ type: 'text', text: 'Before this turn closes: call consult_advisor.' }],
      },
    ],
  },
}
installHealthyAdvisor('Noted.')
await toolCalls.get('consult_advisor').execute({ question: 'Check' }, { agent: noticeAgent, callId: 'call-notice', signal: new AbortController().signal })
assert.match(ctx.lastStreamBody, /\[runtime notice\]\nBefore this turn closes/)
assert.equal((ctx.lastStreamBody.match(/\[user\]/g) ?? []).length, 1, 'only the real user message is labelled [user]')

// 36. FIX-2: advisor_select exposes the review rules and can explicitly disable
// them for the session, which the UI reads back as a disabled marker.
const rulesToolAgent = {
  id: 'session-rule-tool',
  session: {
    header: { id: 'session-rule-tool' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'rule tool task' }] }],
  },
}
const rulesToolExec = { agent: rulesToolAgent, callId: 'call-rules', signal: new AbortController().signal }
installHealthyAdvisor('Looks fine.')
const rulesOn = await toolCalls.get('advisor_select').execute({
  provider: 'mock',
  model: 'fast',
  reviewGuidelines: 'Check concurrency safety.',
  scope: 'session',
}, rulesToolExec)
assert.equal(rulesOn.selection.model, 'fast')
assert.equal(rulesOn.reviewGuidelines, 'Check concurrency safety.')
let rulesToolDoc = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
assert.equal(rulesToolDoc.sessions['session-rule-tool'].reviewGuidelines, 'Check concurrency safety.')
const rulesOff = await toolCalls.get('advisor_select').execute({ reviewGuidelines: '', scope: 'session' }, rulesToolExec)
assert.equal(rulesOff.reviewGuidelines, '', 'an empty value marks the rules disabled here')
rulesToolDoc = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
assert.equal(rulesToolDoc.sessions['session-rule-tool'].reviewGuidelines, '')
const rulesOffText = toolCalls.get('advisor_select').output.render({}, rulesOff)
assert.match(rulesOffText[0].text, /review rules disabled here/)

// 37. NEXT-19: credentials anywhere in what the advisor receives — a tool
// result, a diff, an ordinary config file — are redacted before they leave the
// Host. The filename filter alone never covered this.
ctx.llm.resolveModelInfo = async (provider, model) => ({
  provider,
  id: model,
  name: model,
  context: { contextWindow: 32000 },
  inputModalities: ['text'],
  reasoning: { efforts: [{ id: 'low' }], defaultEffort: 'low' },
})
const redactAgent = {
  id: 'session-redact',
  session: {
    header: { id: 'session-redact', cwd: '/tmp/proj' },
    deriveMessages: () => [
      { role: 'user', content: [{ type: 'text', text: 'review the deployment configuration' }] },
      {
        role: 'tool',
        source: { kind: 'tool', callId: 'redact-1' },
        content: [{
          type: 'text',
          text: [
            'AWS_ACCESS_KEY_ID=AKIAABCDEFGHIJKLMNOP',
            'OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz012345',
            'GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789',
            'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123',
            'DB_PASSWORD=supersecretvalue',
            'registry_url=https://user:hunter2@registry.example.com/simple',
            '{"password": "supersecretvalue"}',
            '{"api_key": "my_custom_secret_key_123"}',
            '{"client_secret": "abcdef1234567890"}',
            '-----BEGIN RSA PRIVATE KEY-----',
            'MIIEowIBAAKCAQEAsecretbody',
            '-----END RSA PRIVATE KEY-----',
          ].join('\n'),
        }],
      },
    ],
  },
}
const redactExec = { agent: redactAgent, callId: 'call-redact', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'fast', scope: 'session' }, redactExec)
installHealthyAdvisor('Looks fine.')
await toolCalls.get('consult_advisor').execute({ question: 'Check the config' }, redactExec)
for (const secret of [
  'AKIAABCDEFGHIJKLMNOP',
  'sk-abcdefghijklmnop',
  'ghp_abcdefghij',
  'abcdefghijklmnopqrstuvwxyz0123',
  'supersecretvalue',
  'hunter2',
  'MIIEowIBAAKCAQEAsecretbody',
]) {
  assert.doesNotMatch(ctx.lastStreamBody, new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `leaked ${secret}`)
}
assert.match(ctx.lastStreamBody, /\[REDACTED:aws-access-key-id\]/)
assert.match(ctx.lastStreamBody, /\[REDACTED:github-token\]/)
assert.match(ctx.lastStreamBody, /\[REDACTED:private-key\]/)
assert.match(ctx.lastStreamBody, /\[REDACTED:credentials\]@registry\.example\.com/)
assert.match(ctx.lastStreamBody, /DB_PASSWORD=\[REDACTED:secret\]/)
// Ordinary prose is untouched: redaction must not mangle a normal transcript.
installHealthyAdvisor('Looks fine.')
await toolCalls.get('consult_advisor').execute({ question: 'Check the retry path' }, redactExec)
assert.match(ctx.lastStreamBody, /review the deployment configuration/)
// JSON-shaped credentials are quoted keys, not bare `key=value` pairs.
assert.doesNotMatch(ctx.lastStreamBody, /"my_custom_secret_key_123"/)
assert.doesNotMatch(ctx.lastStreamBody, /"abcdef1234567890"/)
assert.equal((ctx.lastStreamBody.match(/\[REDACTED:secret\]/g) ?? []).length >= 3, true)

// 37b. NEXT-19 precision: the redaction rule has to leave ordinary source and
// diffs byte-identical while still catching the shapes above. These lines are
// taken from this repository's own sources.
const untouchedSource = [
  'const tokens = splitQuotedTokens(header.replace(/^diff --git /, \'\'))',
  'const SECRET_FILE_RE = /(?:^|\\/)(?:\\.env)$/i',
  'inputTokens = usage.inputTokens',
  'tokenBudget = 128000',
  'const maxTokens = 100000',
  'const key = "session-1234"',
  'const passwordHash = "abcdef"',
  'maxTokens: 16384,',
  'tokens.length > 0',
  'the token budget is a review setting',
  'const token = getToken(req)',
  'const accessToken = splitQuotedTokens(header)',
  'x = foo(bar)',
]
for (const line of untouchedSource) {
  assert.equal(redactSecrets(line), line, `ordinary source must survive: ${line}`)
}
const crossChecking = [
  ['DB_PASSWORD=supersecretvalue', 'DB_PASSWORD=[REDACTED:secret]'],
  ['{\"password\": \"supersecretvalue\"}', '{"password": "[REDACTED:secret]"}'],
  ['{\"api_key\": \"my_custom_secret_key_123\"}', '{"api_key": "[REDACTED:secret]"}'],
  ['apiKey: abcdefghijklmnop1234', 'apiKey: [REDACTED:secret]'],
  // Hyphenated header / YAML keys are credentials too.
  ['X-Api-Key: abcdefghijklmnop1234', 'X-Api-Key: [REDACTED:secret]'],
  ['api-key: abcdefghijklmnop1234', 'api-key: [REDACTED:secret]'],
]
for (const [input, expected] of crossChecking) {
  assert.equal(redactSecrets(input), expected, `credential must be redacted: ${input}`)
}
// A PEM block cut before its footer by a clip budget must not leak its body.
const truncatedKey = ['-----BEGIN RSA PRIVATE KEY-----', 'MIIEowIBAAKCAQEAsecretbody', 'morebase64=='].join('\n')
assert.equal(redactSecrets(truncatedKey).includes('MIIEowIBAAKCAQEAsecretbody'), false)
assert.match(redactSecrets(truncatedKey), /\[REDACTED:private-key\]/)
// Redaction must stay linear: an adversarial 64 KB run of `a-` used to cost
// seconds of Host event loop in the generic key=value rule.
const hostile = `${'a-'.repeat(32_000)}token`
const startedRedaction = Date.now()
assert.equal(redactSecrets(hostile), hostile, 'a hostile run of non-secrets must survive')
assert.ok(Date.now() - startedRedaction < 1_000, `redaction of 64 KB took ${Date.now() - startedRedaction}ms`)

// 38. OPT-8: a trim releases headroom under the budget instead of landing on
// it, so the next review does not fold yet another tool result.
ctx.llm.resolveModelInfo = async (provider, model) => ({
  provider, id: model, name: model, context: { contextWindow: 4000 }, reasoning: { efforts: [] },
})
const trimAgent = {
  id: 'session-trim',
  session: {
    header: { id: 'session-trim', cwd: '/tmp/proj' },
    deriveMessages: () => [
      { role: 'user', content: [{ type: 'text', text: 'the trim task' }] },
      ...Array.from({ length: 60 }, (_, index) => ({
        role: 'tool',
        source: { kind: 'tool', callId: `trim-${index}` },
        content: [{ type: 'text', text: `${`${index}:`.padEnd(1200, 'q')}\ntail line ${index}` }],
      })),
    ],
  },
}
const trimExec = { agent: trimAgent, callId: 'call-trim', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({
  provider: 'mock',
  model: 'fast',
  intervention: 'on_demand',
  reviewEverySteps: 99,
  scope: 'session',
}, trimExec)
installHealthyAdvisor('Trim advice.')
const trimmed = await toolCalls.get('consult_advisor').execute({ question: 'Review' }, trimExec)
assert.equal(trimmed.omitted, 0, 'folding alone was enough')
// Each folded result ends with the ellipsis marker. Landing exactly on the
// budget folds about 43 of the 60 results; releasing a fifth of it folds about
// 49, which is the difference this test pins down.
const foldedMarkers = (ctx.lastStreamBody.match(/ …/g) ?? []).length
assert.ok(foldedMarkers >= 46, `a trimming review must release headroom (folded ${foldedMarkers})`)
assert.match(ctx.lastStreamBody, /the trim task/)

// 39. OPT-7: repeated reviews of the same task reuse one resolved route.
let modelInfoCalls = 0
ctx.llm.resolveModelInfo = async (provider, model) => {
  modelInfoCalls += 1
  return { provider, id: model, name: model, context: { contextWindow: 32000 }, reasoning: { efforts: [] } }
}
const cacheRouteAgent = {
  id: 'session-route-cache',
  session: {
    header: { id: 'session-route-cache', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'cache the route' }] }],
  },
}
const cacheRouteExec = { agent: cacheRouteAgent, callId: 'call-route', signal: new AbortController().signal }
await toolCalls.get('advisor_select').execute({ provider: 'mock', model: 'fast', scope: 'session' }, cacheRouteExec)
modelInfoCalls = 0
installHealthyAdvisor('Route advice.')
await toolCalls.get('consult_advisor').execute({ question: 'First' }, cacheRouteExec)
await toolCalls.get('consult_advisor').execute({ question: 'Second' }, cacheRouteExec)
assert.equal(modelInfoCalls, 1, 'the second review must reuse the cached route metadata')

// A route the Host cannot describe (and the 2s bound expiring) must degrade to a
// conservative context window, not fail the review. Both cases need a task whose
// route is not already cached, otherwise the cache answers instead of the Host.
let offlineCalls = 0
ctx.llm.resolveModelInfo = async () => {
  offlineCalls += 1
  throw new Error('llm offline')
}
const offlineAgent = {
  id: 'session-route-offline',
  session: {
    header: { id: 'session-route-offline', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'offline route' }] }],
  },
}
const offlineExec = { agent: offlineAgent, callId: 'call-route-offline', signal: new AbortController().signal }
// Written directly: the selector itself asks the Host to describe the route, so
// it cannot be used to set up a route the Host refuses to describe.
writeAdvisorPreference({
  scope: 'session',
  sessionId: 'session-route-offline',
  hasSelection: true,
  selection: { provider: 'mock', model: 'fast' },
})
installHealthyAdvisor('Offline route advice.')
const offlineRoute = await toolCalls.get('consult_advisor').execute({ question: 'Offline' }, offlineExec)
assert.equal(offlineCalls >= 1, true, 'the failing Host was actually asked')
assert.match(offlineRoute.advice, /Offline route advice/, 'a Host that cannot describe the route still reviews')

let slowCalls = 0
ctx.llm.resolveModelInfo = () => {
  slowCalls += 1
  // A Host that never answers within the bound: the review must stop waiting.
  return new Promise(() => {})
}
const slowRouteAgent = {
  id: 'session-route-slow',
  session: {
    header: { id: 'session-route-slow', cwd: '/tmp/proj' },
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'slow route' }] }],
  },
}
const slowRouteExec = { agent: slowRouteAgent, callId: 'call-route-slow', signal: new AbortController().signal }
writeAdvisorPreference({
  scope: 'session',
  sessionId: 'session-route-slow',
  hasSelection: true,
  selection: { provider: 'mock', model: 'reviewer' },
})
installHealthyAdvisor('Slow route advice.')
const slowStarted = Date.now()
const slowRoute = await toolCalls.get('consult_advisor').execute({ question: 'Slow' }, slowRouteExec)
assert.equal(slowCalls >= 1, true, 'the slow Host was actually asked')
assert.match(slowRoute.advice, /Slow route advice/, 'a Host that cannot describe the route in time still reviews')
assert.ok(Date.now() - slowStarted < 10_000, 'the 2s bound keeps the review moving')

// 40. P3-1: evidence covers every working tree the task changed, not only the
// session's own cwd (a subagent can run in its own worktree).
let multiRepoA
let multiRepoB
try {
  multiRepoA = mkdtempSync(join(tmpdir(), 'advisor-tree-a-'))
  multiRepoB = mkdtempSync(join(tmpdir(), 'advisor-tree-b-'))
  for (const dir of [multiRepoA, multiRepoB]) {
    execFileSync('git', ['init', '-q'], { cwd: dir, stdio: 'ignore' })
    execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'], { cwd: dir, stdio: 'ignore' })
  }
  writeFileSync(join(multiRepoA, 'root-tree.js'), 'export const root = 1\n')
  writeFileSync(join(multiRepoB, 'sub-worktree.js'), 'export const sub = 1\n')
} catch {
  multiRepoA = undefined
  multiRepoB = undefined
}
if (multiRepoA !== undefined && multiRepoB !== undefined) {
  ctx.llm.resolveModelInfo = async (provider, model) => ({
    provider, id: model, name: model, context: { contextWindow: 32000 }, reasoning: { efforts: [] },
  })
  const multiAgent = {
    id: 'session-multi-tree',
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id: 'session-multi-tree', cwd: multiRepoA },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'change two trees' }] }],
    },
  }
  const multiExec = { agent: multiAgent, callId: 'call-multi', signal: new AbortController().signal }
  await toolCalls.get('advisor_select').execute({
    provider: 'mock',
    model: 'fast',
    intervention: 'proactive',
    reviewEverySteps: 99,
    scope: 'session',
  }, multiExec)
  installHealthyAdvisor('Two trees changed.')
  await toolExec({ agent: multiAgent, name: 'write' }, async () => ({ isError: false }))
  // The same task state now sees a write in the subagent's own worktree.
  multiAgent.session.header.cwd = multiRepoB
  await toolExec({ agent: multiAgent, name: 'write' }, async () => ({ isError: false }))
  await turnStopping({ agent: multiAgent, turn: 1, signal: multiExec.signal })
  assert.match(ctx.lastStreamBody, /root-tree\.js/, 'the first changed tree is reviewed')
  assert.match(ctx.lastStreamBody, /sub-worktree\.js/, 'the second changed tree is reviewed too')
  assert.equal((ctx.lastStreamBody.match(/Working tree: /g) ?? []).length, 2, 'each tree is announced')
}

// 41. OPT-4 follow-through: DSH 0.3 does not forward `model/selection` to the
// browser, so the Host half turns a session's selection event into a config
// stream event the selector already listens to.
const sessionEventHandlers = handlers.get('session/event') ?? []
assert.equal(sessionEventHandlers.length, 1, 'the runtime watches session events once')
const published = []
const unsubscribe = subscribeSessionEvents(event => published.push(event))
sessionEventHandlers[0]({ header: { id: 'session-model-switch' } }, { type: 'model/selection', data: { provider: 'mock', model: 'm9' } })
sessionEventHandlers[0]({ header: { id: 'session-model-switch' } }, { type: 'assistant/message', data: {} })
unsubscribe()
assert.deepEqual(published, [{ sessionId: 'session-model-switch', config: true }], 'a main-model switch refreshes the selector')

// hostUi mode registers webServer routes even when Host has no `tools` service
const hostRoutes = new Map()
const hostCtx = {
  effect(fn) { return fn() ?? (() => {}) },
  inject(deps, fn) {
    if (deps.includes('webServer')) fn(hostCtx)
  },
  get(name) {
    if (name === 'webServer') return { register: (r) => { hostRoutes.set(r.path, r); return () => {} } }
    return undefined
  },
}
apply(hostCtx, { hostUi: true })
assert.ok(hostRoutes.has('/api/advisor-mode/state'))
assert.ok(hostRoutes.has('/api/advisor-mode/select'))

console.log('advisor-mode tests passed')
