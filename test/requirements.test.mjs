import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-requirements-test-'))

const { apply } = await import('../index.js')
const { getRuntimeControls, getTaskReviews, getTaskRequirements } = await import('../state.js')
const {
  parseRequirementsPayload,
  normalizeUserRequirements,
  mergeAdvisorRequirements,
  replaceUserRequirements,
  markRequirementsStale,
  formatRequirementsBlock,
  buildCompactionRequest,
  findCompactionSummary,
  findCheckpointSummary,
  createRequirementsState,
  nextId,
  requirementsSnapshot,
} = await import('../requirements.js')

// ---------------------------------------------------------------------------
// Pure requirements helpers
// ---------------------------------------------------------------------------
{
  const state = createRequirementsState()
  assert.deepEqual(state, { items: [], stale: false, version: 0, updatedAt: 0 })
  assert.equal(formatRequirementsBlock(state), '', 'an empty list adds no block')

  const initial = parseRequirementsPayload(JSON.stringify([
    { id: 'R1', text: 'Add a retry to the upload call', quote: 'Add a retry', status: 'open' },
    { id: 'R2', text: ' Keep the API backwards compatible ', status: 'satisfied' },
  ]))
  assert.equal(initial.length, 2)
  assert.equal(initial[0].source, 'advisor')
  assert.equal(initial[1].text, 'Keep the API backwards compatible')
  // Malformed payloads are ignored, never thrown.
  assert.equal(parseRequirementsPayload('{not json'), undefined)
  assert.equal(parseRequirementsPayload('{"foo":"bar"}'), undefined)
  assert.equal(parseRequirementsPayload(''), undefined)

  // Merge adds advisor items and clears stale.
  assert.equal(mergeAdvisorRequirements(state, initial, 1000), true)
  assert.equal(state.items.length, 2)
  assert.equal(state.version, 1)
  state.stale = true

  // The user pins a correction; a later advisor merge must preserve it verbatim
  // while updating an advisor-owned item and adding a new one.
  replaceUserRequirements(state, [
    { id: 'R1', text: 'Add a retry with exponential backoff', quote: 'Add a retry' },
    { id: 'R2', text: 'Keep the API backwards compatible', status: 'satisfied' },
  ], 2000)
  assert.equal(state.items[0].source, 'user')
  assert.equal(state.stale, false, 'a user edit clears the stale flag')
  state.stale = true
  const merged = mergeAdvisorRequirements(state, [
    { id: 'R1', text: 'ADVISOR TRYING TO OVERWRITE', status: 'open', source: 'advisor' },
    { id: 'R3', text: 'Add tests for the retry path', status: 'open', source: 'advisor' },
  ], 3000)
  assert.equal(merged, true)
  assert.equal(state.items[0].text, 'Add a retry with exponential backoff', 'a user-pinned item is never overwritten')
  assert.equal(state.items[0].source, 'user')
  assert.equal(state.items.some(item => item.text === 'ADVISOR TRYING TO OVERWRITE'), false)
  assert.equal(state.items.find(item => item.id === 'R3').text, 'Add tests for the retry path')

  // An advisor item may not take an id that a user-pinned item already uses:
  // the incoming overwrite is ignored and the user's wording wins.
  const pinned = createRequirementsState()
  pinned.items = [{ id: 'R1', text: 'User item', source: 'user', status: 'open', updatedAt: 1 }]
  mergeAdvisorRequirements(pinned, [
    { id: 'R1', text: 'Advisor overwrite attempt', status: 'open', source: 'advisor' },
    { id: 'R2', text: 'Advisor new item', status: 'open', source: 'advisor' },
  ], 5)
  assert.equal(pinned.items.length, 2)
  assert.equal(pinned.items[0].text, 'User item')
  assert.equal(pinned.items[1].text, 'Advisor new item')
  assert.equal(pinned.items[1].id, 'R2')

  // The cap of 25 is enforced.
  const many = createRequirementsState()
  mergeAdvisorRequirements(many, Array.from({ length: 40 }, (_, i) => ({ id: `X${i}`, text: `requirement ${i}`, status: 'open' })), 5)
  assert.equal(many.items.length, 25)

  // Stale marking: only when a list exists, and idempotently.
  const stale = createRequirementsState()
  stale.items = [{ id: 'R1', text: 'x', status: 'open', source: 'advisor', updatedAt: 1 }]
  assert.equal(markRequirementsStale(stale, 10), true)
  assert.equal(stale.stale, true)
  assert.equal(markRequirementsStale(stale, 20), false)
  assert.equal(markRequirementsStale(createRequirementsState(), 30), false, 'nothing to be stale about')

  // User-edited items are normalized and pinned.
  const userItems = normalizeUserRequirements(['Do A', { text: 'Do B', status: 'conflicting' }, { text: '  ' }, {}])
  assert.equal(userItems.length, 2)
  assert.equal(userItems[0].source, 'user')
  assert.equal(userItems[1].status, 'conflicting')
  assert.equal(nextId([{ id: 'R1' }, { id: 'R2' }]), 'R3')

  // Snapshot is plain data.
  const snap = requirementsSnapshot(state)
  assert.equal(snap.items.length, 3)
  snap.items[0].text = 'mutated'
  assert.notEqual(state.items[0].text, 'mutated', 'the snapshot does not alias the state')

  // Formatting includes status, pinned marker and the stale flag.
  const block = formatRequirementsBlock(state)
  assert.match(block, /anchored user requirements — check each item/)
  assert.match(block, /- R1 \[open, user-pinned\]: Add a retry with exponential backoff/)
  assert.match(block, /- R2 \[satisfied, user-pinned ✓\]/)
  assert.match(block, /✓/)
  assert.match(block, /- R3 \[open\]: Add tests for the retry path/)
  assert.match(block, /STALE/, 'the stale state is announced')
}

// ---------------------------------------------------------------------------
// Compaction helpers
// ---------------------------------------------------------------------------
{
  const request = buildCompactionRequest({ items: [] }, 'The summary text')
  assert.match(request, /\[post-compaction requirement audit\]/)
  assert.match(request, /<compaction-summary>\nThe summary text\n<\/compaction-summary>/)
  assert.match(request, /ONLY the exact token NO_CONCERNS/)
  assert.ok(buildCompactionRequest({ items: [] }, 'x'.repeat(50_000)).length < 20_000, 'the summary is clipped')

  const session = {
    snapshotEvents: () => [
      { type: 'compaction/summary', data: { summary: 'first summary' } },
      { type: 'compaction/end', data: {} },
      { type: 'compaction/summary', data: { summary: 'latest summary' } },
    ],
  }
  assert.equal(findCompactionSummary(session), 'latest summary')
  assert.equal(findCompactionSummary({ snapshotEvents: () => [{ type: 'compaction/summary', data: { text: 'from text' } }] }), 'from text')
  assert.equal(findCompactionSummary({ snapshotEvents: () => [] }), undefined)
  assert.equal(findCompactionSummary(undefined), undefined)

  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'original request' }] },
    { role: 'user', source: { kind: 'compact-checkpoint' }, content: [{ type: 'text', text: 'checkpoint summary' }] },
  ]
  assert.equal(findCheckpointSummary(messages), 'checkpoint summary')
  assert.equal(findCheckpointSummary([{ role: 'user', content: [{ type: 'text', text: 'not a checkpoint' }] }]), undefined)
}

// ---------------------------------------------------------------------------
// Runtime wiring
// ---------------------------------------------------------------------------
function createHarness(config = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers, bodies: [], calls: 0, answers: [] }

  h.llm = {
    listProviders: () => [{ id: 'primary', name: 'Primary' }],
    listModels: async () => [{ id: 'model', name: 'Model' }],
    resolveModelInfo: async (provider, model) => ({
      provider, id: model,
      context: { contextWindow: 32000 },
      inputModalities: ['text'],
      reasoning: { efforts: [{ id: 'low' }] },
    }),
    prepareCall: async (cfg) => {
      h.calls += 1
      return {
        config: cfg,
        context: { contextWindow: 32000 },
        inputModalities: ['text'],
        stream: async function* (options) {
          h.bodies.push(options.messages[0].content[0].text)
          const text = h.answers.length > 0 ? h.answers.shift() : (h.answer ?? 'Looks fine.')
          yield { type: 'text-delta', index: 0, text }
          yield { type: 'usage', usage: { inputTokens: 80, outputTokens: 30 } }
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
  h.emit = (event, ...args) => { for (const listener of handlers.get(event) ?? []) listener(...args) }
  h.handlers = handlers
  return h
}

function makeAgent(id, messages) {
  return {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd: '/tmp/advisor-requirements' },
      snapshotEvents: () => [],
      deriveMessages: () => messages ?? [{ role: 'user', content: [{ type: 'text', text: 'Add a retry to the upload call.' }] }],
    },
  }
}

const execFor = (agent) => ({ agent, callId: 'c', signal: new AbortController().signal })

{
  // Round 1: the advisor derives a requirement list; it is stored and published.
  const h = createHarness()
  const agent = makeAgent('s-req-flow')
  h.emit('agent/created', { agent })
  h.answer = '**Requirement check** — looks on track.\n<requirements>[{"id":"R1","text":"Add a retry to the upload call","quote":"Add a retry","status":"open"}]</requirements>\n<verdict>{"severity":"minor"}</verdict>'
  const first = await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.doesNotMatch(first.advice, /<requirements>/)
  assert.doesNotMatch(first.advice, /<verdict>/)
  assert.match(h.bodies[0], /Anchored requirements \(append immediately BEFORE <verdict>/, 'round 1 asks for the list')
  assert.doesNotMatch(h.bodies[0], /anchored user requirements — check each item/, 'an empty list adds no anchored block')
  const stored = getTaskRequirements('s-req-flow')
  assert.equal(stored.items.length, 1)
  assert.equal(stored.items[0].text, 'Add a retry to the upload call')
  assert.equal(stored.items[0].quote, 'Add a retry')
  assert.equal(stored.stale, false)

  // Round 2: the list travels with the request, the extract prompt is gone.
  h.answer = 'Still fine.'
  await h.tool('consult_advisor').execute({ question: 'Recheck' }, execFor(agent))
  assert.match(h.bodies[1], /anchored user requirements — check each item \(status: current\)/)
  assert.match(h.bodies[1], /- R1 \[open\]: Add a retry to the upload call \(quote: "Add a retry"\)/)
  assert.doesNotMatch(h.bodies[1], /Anchored requirements \(append immediately BEFORE <verdict>/, 'no re-extract while the list is current')

  // A new user message marks the list stale; the next review asks to update it.
  h.emit('agent/inbox/inserted', { agent, message: { role: 'user', source: { kind: 'user' } } })
  assert.equal(getTaskRequirements('s-req-flow').stale, true)
  h.answer = 'Updated.\n<requirements>[{"id":"R1","text":"Add a retry to the upload call","quote":"Add a retry","status":"satisfied"},{"id":"R2","text":"Also cap the backoff at 30s","quote":"cap the backoff","status":"open"}]</requirements>'
  await h.tool('consult_advisor').execute({ question: 'Recheck' }, execFor(agent))
  assert.match(h.bodies[2], /STALE — the user sent a new message/)
  assert.match(h.bodies[2], /Anchored requirements \(append immediately BEFORE <verdict>/, 'a stale list is updated incrementally')
  const updated = getTaskRequirements('s-req-flow')
  assert.equal(updated.items.length, 2)
  assert.equal(updated.items[0].status, 'satisfied')
  assert.equal(updated.items[1].text, 'Also cap the backoff at 30s')
  assert.equal(updated.stale, false)
}

{
  // A user edit pins items; an advisor merge later keeps them verbatim.
  const h = createHarness()
  const agent = makeAgent('s-req-user-edit')
  h.emit('agent/created', { agent })
  h.answer = 'Requirement noted.\n<requirements>[{"id":"R1","text":"Advisor wording","status":"open"}]</requirements>'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  const controls = getRuntimeControls()
  assert.equal(typeof controls.updateRequirements, 'function')
  const edited = controls.updateRequirements('s-req-user-edit', [{ id: 'R1', text: 'User wording wins', quote: 'User wording' }])
  assert.equal(edited.ok, true)
  const afterEdit = getTaskRequirements('s-req-user-edit')
  assert.equal(afterEdit.items[0].text, 'User wording wins')
  assert.equal(afterEdit.items[0].source, 'user')

  h.answer = 'Re-derived.\n<requirements>[{"id":"R1","text":"Advisor tries again","status":"open"},{"id":"R2","text":"Advisor addition","status":"open"}]</requirements>'
  await h.tool('consult_advisor').execute({ question: 'Recheck' }, execFor(agent))
  const afterMerge = getTaskRequirements('s-req-user-edit')
  assert.equal(afterMerge.items[0].text, 'User wording wins', 'a pinned item is never overwritten by the advisor')
  assert.equal(afterMerge.items[0].source, 'user')
  assert.equal(afterMerge.items[1].text, 'Advisor addition')
}

{
  // anchorRequirements: false: no list block, no extract prompt, no storage.
  const h = createHarness({ anchorRequirements: false })
  const agent = makeAgent('s-req-off')
  h.answer = 'Fine.\n<requirements>[{"id":"R1","text":"Should not be stored","status":"open"}]</requirements>'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.doesNotMatch(h.bodies[0], /anchored user requirements/)
  assert.doesNotMatch(h.bodies[0], /Anchored requirements \(append immediately BEFORE <verdict>/)
  assert.equal(getTaskRequirements('s-req-off'), undefined)
}

// ---------------------------------------------------------------------------
// NEXT-9: post-compaction audit
// ---------------------------------------------------------------------------
{
  const h = createHarness()
  const agent = makeAgent('s-compaction')
  h.emit('agent/created', { agent })
  h.answer = 'Noted.\n<requirements>[{"id":"R1","text":"Add a retry to the upload call","quote":"Add a retry","status":"open"}]</requirements>'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))

  // Compaction completes: summary cached at compaction/summary, audit fires at end.
  h.answer = 'R1 (Add a retry to the upload call) is missing from the summary.\n<verdict>{"severity":"major"}</verdict>'
  h.emit('session/event', { header: { id: 's-compaction' } }, { type: 'compaction/summary', data: { summary: 'The user asked to tidy the repository.' } })
  h.emit('session/event', { header: { id: 's-compaction' } }, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.calls, 2, 'one compaction audit ran')
  assert.match(h.bodies[1], /\[post-compaction requirement audit\]/)
  assert.match(h.bodies[1], /<compaction-summary>\nThe user asked to tidy the repository\.\n<\/compaction-summary>/)
  assert.match(h.bodies[1], /- R1 \[open\]: Add a retry to the upload call/, 'the anchored list travels with the audit')
  assert.equal(agent.steered.length, 1, 'an omission is pushed back to the main model')
  assert.match(agent.steered[0].content[0].text, /post-compaction check/i)
  assert.match(agent.steered[0].content[0].text, /R1 \(Add a retry to the upload call\) is missing/)
  const history = getTaskReviews('s-compaction').recent.at(-1)
  assert.equal(history.kind, 'compaction')
  assert.equal(history.severity, 'major')

  // A clean audit stays silent.
  h.answer = 'NO_CONCERNS'
  h.emit('session/event', { header: { id: 's-compaction' } }, { type: 'compaction/summary', data: { summary: 'Faithful summary.' } })
  h.emit('session/event', { header: { id: 's-compaction' } }, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.calls, 3)
  assert.equal(agent.steered.length, 1, 'a faithful compaction adds no notice')
  assert.equal(getTaskReviews('s-compaction').recent.at(-1).severity, 'none')
}

{
  // Skipped: disabled config, failed compaction, no requirements, exhausted quota.
  const h = createHarness({ checkAfterCompaction: false })
  const agent = makeAgent('s-compaction-off')
  h.emit('agent/created', { agent })
  h.answer = 'Noted.\n<requirements>[{"id":"R1","text":"A requirement","status":"open"}]</requirements>'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  h.emit('session/event', { header: { id: 's-compaction-off' } }, { type: 'compaction/summary', data: { summary: 's' } })
  h.emit('session/event', { header: { id: 's-compaction-off' } }, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.calls, 1, 'checkAfterCompaction: false skips the audit')

  const h2 = createHarness()
  const agent2 = makeAgent('s-compaction-fail')
  h2.emit('agent/created', { agent: agent2 })
  h2.answer = 'Noted.\n<requirements>[{"id":"R1","text":"A requirement","status":"open"}]</requirements>'
  await h2.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent2))
  // Failed compaction: error reported on the end marker.
  h2.emit('session/event', { header: { id: 's-compaction-fail' } }, { type: 'compaction/summary', data: { summary: 's' } })
  h2.emit('session/event', { header: { id: 's-compaction-fail' } }, { type: 'compaction/end', data: { error: 'summarizer failed' } })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h2.calls, 1, 'a failed compaction is not audited')

  // No requirements list: nothing to compare against.
  const h3 = createHarness()
  const agent3 = makeAgent('s-compaction-empty')
  h3.emit('agent/created', { agent: agent3 })
  h3.emit('session/event', { header: { id: 's-compaction-empty' } }, { type: 'compaction/summary', data: { summary: 's' } })
  h3.emit('session/event', { header: { id: 's-compaction-empty' } }, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h3.calls, 0, 'no anchored list, no audit')

  // Exhausted quota.
  const h4 = createHarness({ maxConsultations: 1 })
  const agent4 = makeAgent('s-compaction-quota')
  h4.emit('agent/created', { agent: agent4 })
  h4.answer = 'Noted.\n<requirements>[{"id":"R1","text":"A requirement","status":"open"}]</requirements>'
  await h4.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent4))
  h4.answer = 'Missing something.'
  h4.emit('session/event', { header: { id: 's-compaction-quota' } }, { type: 'compaction/summary', data: { summary: 's' } })
  h4.emit('session/event', { header: { id: 's-compaction-quota' } }, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h4.calls, 1, 'the audit respects maxConsultations')
}

{
  // A subagent's compaction is never audited, and the summary falls back to the
  // session's durable event log when the live summary event was missed.
  const h = createHarness()
  const parent = makeAgent('s-compaction-log')
  h.emit('agent/created', { agent: parent })
  h.answer = 'Noted.\n<requirements>[{"id":"R1","text":"A requirement","status":"open"}]</requirements>'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(parent))
  parent.session.snapshotEvents = () => [{ type: 'compaction/summary', data: { summary: 'From the durable log.' } }]
  h.answer = 'Gap found.'
  h.emit('session/event', parent.session, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.calls, 2)
  assert.match(h.bodies[1], /From the durable log\./, 'the summary is recovered from the event log')

  const sub = makeAgent('s-compaction-sub')
  sub.session.header.parentSession = 's-compaction-log'
  h.emit('session/event', sub.session, { type: 'compaction/summary', data: { summary: 'sub summary' } })
  h.emit('session/event', sub.session, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(h.calls, 2, 'a subagent compaction is not audited')
}

console.log('advisor-mode requirements tests passed')
