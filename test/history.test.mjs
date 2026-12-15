import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-history-test-'))

const { apply } = await import('../index.js')
const { getLiveStatus, getTaskReviews, getTaskRequirements, getTaskUsage } = await import('../state.js')
const {
  historyFilePath,
  loadHistoryDocument,
  loadSessionHistory,
  saveSessionHistory,
  persistedEntry,
  clearHistoryCache,
  MAX_SESSIONS,
  MAX_PERSISTED_RECENT,
  historyStamp,
} = await import('../history.js')

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------
{
  assert.equal(historyFilePath(), join(process.env.DSH_HOME, 'advisor-history.json'))
  // The full reply body never reaches the disk.
  const entry = persistedEntry({
    round: 2,
    kind: 'final',
    trigger: 'step 10',
    severity: 'blocker',
    noConcerns: false,
    summary: 'Missing retry test — api_key = "sk-abcdefghijklmnopqrstuv"',
    body: 'FULL BODY that must not be persisted',
    checks: [{ type: 'command', target: 'npm test' }],
    provider: 'mock',
    model: 'm4',
    inputTokens: 120,
    outputTokens: 30,
    durationMs: 4200,
    at: 123,
  })
  assert.equal(entry.round, 2)
  assert.equal(entry.kind, 'final')
  assert.equal(entry.trigger, 'step 10')
  assert.equal(entry.severity, 'blocker')
  assert.equal(entry.body, undefined, 'the full reply body is never persisted')
  assert.equal(entry.checks, undefined)
  assert.match(entry.summary, /Missing retry test/)
  assert.match(entry.summary, /REDACTED/, 'secrets are redacted before they reach the disk')
  assert.equal(entry.durationMs, 4200)
  assert.equal(entry.inputTokens, 120)
  assert.equal(entry.outputTokens, 30)
  assert.equal(entry.usedFallback, undefined)

  // No file yet: empty document and no session history.
  assert.equal(loadSessionHistory('nope'), undefined)
  assert.deepEqual(loadHistoryDocument(), { version: 1, sessions: {} })
}

// ---------------------------------------------------------------------------
// Persistence: write, stamp cache, LRU cap, corruption tolerance
// ---------------------------------------------------------------------------
{
  for (let i = 0; i < MAX_SESSIONS + 5; i += 1) {
    saveSessionHistory(`s-${i}`, {
      usage: { calls: 1, input: 10, output: 5, cached: 0, thinking: 0, durationMs: 100, unavailable: 0, truncated: 0 },
      reviewStats: { reviews: 1, noConcerns: 0, advised: 1, blockers: 0, majors: 1, minors: 0 },
      recent: [{ round: 1, kind: 'consult', summary: `entry ${i}`, body: 'secret full body', at: i }],
      requirements: { items: [{ id: 'R1', text: 'Do the thing', status: 'open', source: 'advisor', updatedAt: 1 }], stale: false, version: 1, updatedAt: 1 },
    })
  }
  const doc = loadHistoryDocument()
  assert.equal(Object.keys(doc.sessions).length, MAX_SESSIONS, 'the number of tasks is bounded')
  assert.equal(doc.sessions['s-0'], undefined, 'the oldest task was evicted')
  assert.ok(doc.sessions[`s-${MAX_SESSIONS + 4}`] !== undefined, 'the newest task survives')
  const newest = loadSessionHistory(`s-${MAX_SESSIONS + 4}`)
  assert.equal(newest.recent[0].body, undefined, 'no persisted entry carries a full body')
  assert.equal(newest.requirements.items[0].text, 'Do the thing')
  assert.equal(newest.usage.calls, 1)

  // At most MAX_PERSISTED_RECENT entries per task.
  saveSessionHistory('s-many', {
    recent: Array.from({ length: 30 }, (_, i) => ({ round: i, kind: 'consult', summary: `e${i}`, at: i })),
  })
  assert.equal(loadSessionHistory('s-many').recent.length, MAX_PERSISTED_RECENT)
  assert.equal(loadSessionHistory('s-many').recent[0].round, 20, 'the newest entries are kept')

  // The read cache follows the file stamp.
  const stamp = historyStamp()
  assert.ok(stamp.length > 0)
  const before = loadSessionHistory('s-many')
  const external = loadHistoryDocument()
  external.sessions['s-many'].usage = { calls: 42, input: 1, output: 1 }
  external.sessions['s-many'].recent[0].summary = 'external edit'
  writeFileSync(historyFilePath(), JSON.stringify(external))
  clearHistoryCache()
  const reread = loadSessionHistory('s-many')
  assert.equal(reread.usage.calls, 42, 'an external write is observed')
  assert.equal(reread.recent[0].summary, 'external edit')
  assert.notEqual(before, reread)
  assert.equal(loadSessionHistory('s-many').recent.length, MAX_PERSISTED_RECENT, 'the persisted history stays bounded')

  // Corrupt JSON degrades to an empty document instead of throwing.
  writeFileSync(historyFilePath(), '{not json')
  clearHistoryCache()
  assert.deepEqual(loadHistoryDocument(), { version: 1, sessions: {} })
  assert.equal(loadSessionHistory('s-many'), undefined)
  // Restore a clean file for the runtime tests below.
  writeFileSync(historyFilePath(), JSON.stringify({ version: 1, sessions: {} }))
  clearHistoryCache()
}

// ---------------------------------------------------------------------------
// Runtime: reviews persist, restart hydrates, persistHistory: false writes nothing
// ---------------------------------------------------------------------------
function createHarness(config = {}, home = process.env.DSH_HOME) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers, bodies: [], calls: 0, answer: 'Looks fine.' }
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
  h.emit = (event, payload) => { for (const listener of handlers.get(event) ?? []) listener(payload) }
  return h
}

function makeAgent(id) {
  return {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    session: {
      header: { id, cwd: '/tmp/advisor-history' },
      deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'Add a retry to the upload call.' }] }],
    },
  }
}
const execFor = (agent) => ({ agent, callId: 'c', signal: new AbortController().signal })

{
  const h = createHarness({}, process.env.DSH_HOME)
  const agent = makeAgent('s-history')
  h.emit('agent/created', { agent })
  h.answer = '**Requirement check** — the retry path is missing.\nDETAILED SECOND LINE THAT MUST NOT BE PERSISTED\n<requirements>[{"id":"R1","text":"Add a retry to the upload call","quote":"Add a retry","status":"open"}]</requirements>\n<verdict>{"severity":"blocker","checks":[{"type":"command","target":"npm test"}]}</verdict>'
  const result = await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(result.severity, 'blocker')
  const inMemory = getTaskReviews('s-history')
  assert.equal(inMemory.recent.length, 1)
  assert.equal(inMemory.recent[0].body.length > 0, true, 'the in-memory history keeps the full body')
  assert.equal(inMemory.recent[0].severity, 'blocker')
  assert.equal(inMemory.recent[0].checks.length, 1)
  assert.equal(inMemory.adoption.total, 1)
  assert.equal(inMemory.blockers, 1)
  const onDisk = loadHistoryDocument().sessions['s-history']
  assert.ok(onDisk !== undefined, 'the review was persisted')
  assert.equal(onDisk.recent[0].body, undefined, 'the persisted entry carries no full body')
  assert.equal(onDisk.recent[0].severity, 'blocker')
  assert.equal(onDisk.recent[0].durationMs >= 0, true)
  assert.equal(onDisk.usage.input, 80)
  assert.equal(onDisk.usage.output, 20)
  assert.equal(onDisk.reviewStats.blockers, 1)
  assert.equal(onDisk.requirements.items[0].text, 'Add a retry to the upload call')
  const raw = readFileSync(historyFilePath(), 'utf8')
  assert.doesNotMatch(raw, /DETAILED SECOND LINE THAT MUST NOT BE PERSISTED/, 'the reply body is not on disk')
  assert.match(raw, /the retry path is missing/, 'the one-line redacted summary is persisted')
  assert.ok(existsSync(historyFilePath()))

  // Simulate a Host restart: clear the in-memory registries (a fresh process
  // starts with empty Maps), then a brand-new preset instance with the same
  // DSH_HOME hydrates usage, review stats, history and requirements on first touch.
  for (const key of ['task-usage', 'task-reviews', 'task-requirements', 'task-budget']) {
    delete globalThis[Symbol.for(`dsh-advisor-mode.${key}`)]
  }
  const restarted = createHarness({ maxTaskTokens: 50 }, process.env.DSH_HOME)
  const restartedAgent = makeAgent('s-history')
  // Any lifecycle event that touches the task state triggers the hydration.
  restarted.emit('agent/inbox/inserted', { agent: restartedAgent, message: { role: 'user', source: { kind: 'user' } } })
  const usage = getTaskUsage('s-history')
  assert.equal(usage?.input, 80, 'the usage ledger survived the restart')
  assert.equal(usage?.calls, 1)
  const reviews = getTaskReviews('s-history')
  assert.equal(reviews.reviews, 1)
  assert.equal(reviews.blockers, 1)
  assert.equal(reviews.recent.length, 1)
  assert.equal(reviews.recent[0].kind, 'consult')
  assert.equal(reviews.recent[0].body, undefined, 'persisted entries carry no body until reviewed again')
  assert.equal(reviews.adoption?.total, 1, 'the persisted adoption totals survive hydration')
  assert.equal(reviews.adoption?.executed, 0)
  assert.equal(reviews.adoption?.pendingBlockers, 1)
  assert.equal(reviews.adoption?.rate, 0)
  const requirements = getTaskRequirements('s-history')
  assert.equal(requirements.items.length, 1)
  assert.equal(requirements.items[0].text, 'Add a retry to the upload call')
  // The hydrated ledger also enforces a smaller task budget configured after
  // the restart: 100 tokens already exceed the 50-token cap.
  const budget = (await import('../state.js')).getTaskBudget('s-history')
  assert.equal(budget?.paused, true, 'the budget pause is re-derived from the hydrated ledger')
  // Persisted adoption totals have no check bodies to match against, so they
  // stay visible until the next review rebuilds the checks list.
  assert.equal(getTaskReviews('s-history').adoption.total, 1)
}

{
  // persistHistory: false writes nothing for a fresh task.
  const emptyHome = mkdtempSync(join(tmpdir(), 'advisor-history-nopersist-'))
  process.env.DSH_HOME = emptyHome
  clearHistoryCache()
  const h = createHarness({ persistHistory: false })
  const agent = makeAgent('s-nopersist')
  h.emit('agent/created', { agent })
  // No pre-existing history: the empty home yields no saved record.
  h.answer = 'Fine.'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  assert.equal(existsSync(historyFilePath()), false, 'persistHistory: false writes no history file')
  assert.equal(loadSessionHistory('s-nopersist'), undefined)
  process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-history-test-'))
  clearHistoryCache()
}

{
  // A second round appends to the history; the in-memory list is capped at 20.
  const h = createHarness({}, process.env.DSH_HOME)
  const agent = makeAgent('s-history-20')
  h.emit('agent/created', { agent })
  for (let i = 0; i < 23; i += 1) {
    h.answer = `Round ${i} finding.`
    await h.tool('consult_advisor').execute({ question: `Check ${i}` }, execFor(agent))
  }
  const reviews = getTaskReviews('s-history-20')
  assert.equal(reviews.reviews, 23)
  assert.equal(reviews.recent.length, 20, 'the in-memory history is capped at 20')
  assert.equal(reviews.recent.at(-1).round, reviews.recent.at(-1).round)
  assert.equal(reviews.recent.at(-1).summary, 'Round 22 finding.')
  assert.equal(loadHistoryDocument().sessions['s-history-20'].recent.length, MAX_PERSISTED_RECENT)
}

{
  // AnchorRequirements: false keeps requirements out of the persisted record.
  const h = createHarness({ anchorRequirements: false }, process.env.DSH_HOME)
  const agent = makeAgent('s-history-noanchor')
  h.emit('agent/created', { agent })
  h.answer = 'Fine.'
  await h.tool('consult_advisor').execute({ question: 'Check' }, execFor(agent))
  const record = loadHistoryDocument().sessions['s-history-noanchor']
  assert.equal(record.requirements === undefined || record.requirements.items.length === 0, true)
  void getLiveStatus
}

console.log('advisor-mode history tests passed')
