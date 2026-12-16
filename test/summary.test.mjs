import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-summary-test-'))

const { apply } = await import('../core.js')
const { getLiveStatus, getTaskReviews, getTaskUsage } = await import('../state.js')
const {
  createRollingSummaryState,
  desiredCoveredCount,
  entriesFingerprint,
  formatSummaryEntry,
  isSummaryValid,
  planSummaryAdvance,
  renderSummaryDelta,
  SUMMARY_MIN_ADVANCE,
  SUMMARY_TAIL_FRACTION,
  totalEntriesCost,
} = await import('../summary.js')
const { fitTranscript, fitTranscriptWithSummary, transcriptBudgetOf, transcriptEntries } = await import('../transcript.js')

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------
const longEntries = [
  { label: 'user', text: 'Keep the formatSize export working for callers.', role: 'user', images: [] },
  ...Array.from({ length: 40 }, (_, index) => ({
    label: 'tool result (read)', role: 'tool', images: [],
    text: `${index}: ` + 'z'.repeat(1600),
  })),
  { label: 'main model', text: 'I renamed formatSize to formatBytes.', role: 'assistant', images: [] },
]

assert.deepEqual(createRollingSummaryState(), { coveredCount: 0, coveredHash: '', text: '', updatedAt: 0, consecutiveFailures: 0, nextAttemptAt: 0 })
assert.ok(SUMMARY_TAIL_FRACTION > 0 && SUMMARY_TAIL_FRACTION < 1)
assert.ok(SUMMARY_MIN_ADVANCE >= 1)

// Fingerprint changes when a covered entry changes, and is stable otherwise.
const fp1 = entriesFingerprint(longEntries, 10)
const fp2 = entriesFingerprint(longEntries, 10)
assert.equal(fp1, fp2)
const mutated = longEntries.map((entry, index) => index === 3 ? { ...entry, text: 'rewritten by compaction' } : entry)
assert.notEqual(entriesFingerprint(mutated, 10), fp1, 'rewriting a covered entry invalidates the fingerprint')
assert.equal(entriesFingerprint(longEntries, 10), entriesFingerprint([...longEntries], 10))

// Validity checks.
const validSummary = { text: 'summary of the opening', coveredCount: 10, coveredHash: fp1 }
assert.equal(isSummaryValid(validSummary, longEntries), true)
assert.equal(isSummaryValid(undefined, longEntries), false)
assert.equal(isSummaryValid({ ...validSummary, coveredCount: 0 }, longEntries), false)
assert.equal(isSummaryValid({ ...validSummary, text: '   ' }, longEntries), false)
assert.equal(isSummaryValid({ ...validSummary, coveredCount: 999 }, longEntries), false, 'a summary cannot cover more entries than exist')
assert.equal(isSummaryValid({ ...validSummary, coveredHash: 'deadbeef' }, longEntries), false)
assert.equal(isSummaryValid(validSummary, mutated), false)

// desiredCoveredCount: nothing for short transcripts, a growing boundary for long ones.
assert.equal(desiredCoveredCount([], 5000), 0)
assert.equal(desiredCoveredCount(longEntries, 0), 0)
assert.equal(desiredCoveredCount(longEntries.slice(0, 1), 5000), 0)
const smallBudgetTarget = desiredCoveredCount(longEntries, 2000)
const bigBudgetTarget = desiredCoveredCount(longEntries, 12000)
assert.ok(smallBudgetTarget > 0 && smallBudgetTarget < longEntries.length, 'never summarizes everything')
assert.ok(smallBudgetTarget >= bigBudgetTarget, 'a smaller budget covers more entries')
assert.ok(desiredCoveredCount(longEntries, 10_000_000) <= 1, 'a huge budget needs no summary')

// planSummaryAdvance: none / update / reuse / incremental update / invalidation.
assert.equal(planSummaryAdvance({ entries: longEntries.slice(0, 1), transcriptBudget: 5000 }).action, 'none')
// Review fix: a transcript that already fits inside the budget must NOT be
// summarized even when it exceeds SUMMARY_TAIL_FRACTION of it.
{
  const fits = [{ label: 'user', text: 'x'.repeat(100), role: 'user', images: [] }, { label: 'main model', text: 'done', role: 'assistant', images: [] }]
  const fullCost = totalEntriesCost(fits)
  assert.equal(planSummaryAdvance({ entries: fits, transcriptBudget: fullCost + 10 }).action, 'none')
  // Even an existing valid summary is bypassed when the verbatim transcript fits.
  const prev = { text: 'old summary', coveredCount: 1, coveredHash: entriesFingerprint(fits, 1) }
  assert.equal(planSummaryAdvance({ entries: fits, transcriptBudget: fullCost + 10, previous: prev }).action, 'none')
  // When it does not fit, the planner asks for coverage.
  assert.notEqual(planSummaryAdvance({ entries: fits, transcriptBudget: Math.max(1, Math.floor(fullCost * 0.4)) }).action, 'none')
}
const fresh = planSummaryAdvance({ entries: longEntries, transcriptBudget: 2000 })
assert.equal(fresh.action, 'update')
assert.equal(fresh.from, 0)
assert.equal(fresh.to, smallBudgetTarget)
// Target not beyond the covered count → reuse without any new call.
const reuse = planSummaryAdvance({ entries: longEntries, transcriptBudget: 12000, previous: { ...validSummary, coveredCount: smallBudgetTarget, coveredHash: entriesFingerprint(longEntries, smallBudgetTarget) } })
assert.equal(reuse.action, 'reuse')
assert.equal(reuse.coveredCount, smallBudgetTarget)
// A tiny advance under the threshold keeps the old boundary (prefix stable).
const tinyPrevious = { ...validSummary, coveredCount: smallBudgetTarget - 2, coveredHash: entriesFingerprint(longEntries, smallBudgetTarget - 2) }
const tiny = planSummaryAdvance({ entries: longEntries, transcriptBudget: 2000, previous: tinyPrevious })
assert.equal(tiny.action, 'reuse')
assert.equal(tiny.coveredCount, smallBudgetTarget - 2)
// A big advance is incremental: from the old covered count to the new target.
const oldPrevious = { ...validSummary, coveredCount: 4, coveredHash: entriesFingerprint(longEntries, 4) }
const advance = planSummaryAdvance({ entries: longEntries, transcriptBudget: 2000, previous: oldPrevious })
assert.equal(advance.action, 'update')
assert.equal(advance.from, 4)
assert.equal(advance.to, smallBudgetTarget)
// An invalidated summary is rebuilt from the start.
const invalidated = planSummaryAdvance({ entries: mutated, transcriptBudget: 2000, previous: validSummary })
assert.equal(invalidated.action, 'update')
assert.equal(invalidated.from, 0)

// renderSummaryDelta: bounded, redacted-ready text starting at `from`.
const delta = renderSummaryDelta(longEntries, 1, 5)
assert.ok(delta.text.includes('[tool result (read)]'))
assert.ok(delta.end > 1 && delta.end <= 5)
assert.ok(delta.text.length <= 24000)
const bounded = renderSummaryDelta([{ label: 'user', text: 'a'.repeat(50_000) }, { label: 'user', text: 'second' }], 0, 2, 100)
assert.ok(bounded.text.length <= 6000 + 100)
assert.equal(bounded.end, 1, 'a single oversized entry is clipped alone')

// formatSummaryEntry carries the boundary and is a normal transcript entry.
const formatted = formatSummaryEntry({ text: 'short summary', coveredCount: 12 })
assert.equal(formatted.label, 'rolling summary')
assert.match(formatted.text, /entries 1-12/)
assert.equal(formatted.summaryEntry, true)
assert.deepEqual(formatted.images, [])

// ---------------------------------------------------------------------------
// fitTranscriptWithSummary
// ---------------------------------------------------------------------------
const system = 'You are the advisor.'
const request = 'Review the work.'
{
  const plain = fitTranscript(system, longEntries, 4000, request)
  // No summary → identical to the existing fitter.
  assert.deepEqual(fitTranscriptWithSummary(system, longEntries, 4000, request, undefined), plain)
  assert.deepEqual(fitTranscriptWithSummary(system, longEntries, 4000, request, null), plain)
  // A summary replaces the covered prefix with one synthetic entry.
  const summary = { text: 'The user requires formatSize to keep working; 12 reads followed.', coveredCount: 12, coveredHash: entriesFingerprint(longEntries, 12) }
  const fitted = fitTranscriptWithSummary(system, longEntries, 4000, request, summary)
  assert.equal(fitted.summarized, 12)
  assert.match(fitted.body, /\[rolling summary\]/)
  assert.match(fitted.body, /entries 1-12 were condensed/)
  assert.match(fitted.body, /formatSize to keep working/)
  assert.match(fitted.body, /Review the work\./)
  assert.match(fitted.body, /I renamed formatSize to formatBytes\./)
  // Entries 0..11 are covered: the original opening wording must not appear raw.
  assert.ok(!fitted.body.includes('Keep the formatSize export working for callers.'))
  // The budget still holds.
  const budget = transcriptBudgetOf(system, 4000, request)
  assert.ok(budget > 0)
  assert.ok(fitted.body.length < plain.body.length + summary.text.length + 200)
  // Images: none in this fixture; the synthetic entry contributes no images.
  assert.deepEqual(fitted.images, [])
}

// Review fix: when the summarized list still exceeds the budget, Pass 3 must
// never drop the synthetic rolling-summary entry (it stands for the opening
// requirements and the covered history).
{
  const tinyBudget = 300 // far smaller than [summaryEntry, ...tail]
  const summary = { text: 'OPENING REQUIREMENT: keep formatSize.\n'.repeat(10), coveredCount: 5, coveredHash: entriesFingerprint(longEntries, 5) }
  const fitted = fitTranscriptWithSummary(system, longEntries, tinyBudget, request, summary)
  assert.match(fitted.body, /OPENING REQUIREMENT: keep formatSize/, 'the rolling summary survives the last-resort trimming and text clipping')
  assert.match(fitted.body, /\[rolling summary\]|\[summary of the earlier conversation/)
  assert.equal(fitted.summarized, 5)
  // It stays pinned even with a very large tail forcing the clipping fallback.
  const manyLong = [...longEntries, ...Array.from({ length: 20 }, (_, i) => ({ label: 'tool result', text: `tail-${i} ` + 'y'.repeat(3000), role: 'tool', images: [] }))]
  const fitted2 = fitTranscriptWithSummary(system, manyLong, 2000, request, summary)
  assert.match(fitted2.body, /\[summary of the earlier conversation — entries 1-5 were condensed\]/)
}

// Review fix: interrupted/superseded summary calls are not failures (no
// cooldown), superseded calls are not charged to the ledger.
{
  const { createRollingSummarizer } = await import('../summary.js')
  const entries = [{ label: 'user', text: 'one', role: 'user', images: [] }, ...Array.from({ length: 60 }, (_, i) => ({ label: 'tool result', text: `${i}: ` + 'z'.repeat(2000), role: 'tool', images: [] }))]
  const outcomes = [
    [{ text: '', interrupted: true, cancelled: false, usage: { inputTokens: 10, outputTokens: 0 } }, false],
    [{ text: '', interrupted: true, cancelled: false, usage: { inputTokens: 12, outputTokens: 0 } }, false],
    [{ text: '', interrupted: true, usage: { inputTokens: 14, outputTokens: 0 }, superseded: true }, true],
  ]
  let calls = 0
  const charged = []
  const summarizer = createRollingSummarizer({
    runAdvisor: async () => outcomes[calls++][0],
    onUsage: ({ result }) => { charged.push(result) },
  })
  const state = { rollingSummary: createRollingSummaryState() }
  for (let i = 0; i < 3; i += 1) {
    const out = await summarizer.update({ state, entries, transcriptBudget: 1500, selection: { provider: 'p', model: 'm' }, signal: undefined, rootId: 'r', maxChars: 1000 })
    assert.equal(out, undefined)
  }
  assert.equal(calls, 3, 'interruptions did not trigger the cooldown: every call was attempted')
  assert.equal(state.rollingSummary.consecutiveFailures, 0, 'interruption/superseded are not counted as summary-model failures')
  assert.equal(state.rollingSummary.nextAttemptAt, 0)
  assert.ok(charged.length >= 2, 'interrupted calls may still have usage recorded')
  assert.ok(charged.every(result => result.superseded !== true), 'a superseded summary is never charged')
}

// ---------------------------------------------------------------------------
// Harness: runtime with rollingSummary: true
// ---------------------------------------------------------------------------
function createHarness(config = {}) {
  const toolCalls = new Map()
  const handlers = new Map()
  const h = { toolCalls, handlers, calls: [], bodies: [], contents: [], prepared: [] }
  h.answer = 'Advice.'
  h.summaryAnswer = 'SUMMARY: the user asked to keep formatSize; one file was edited.'
  h.failSummary = false
  h.failPrimaryReview = false
  h.window = 4000
  /** Per-provider context windows (a narrower backup forces a rebuild). */
  h.windowOf = provider => (provider === 'backup' ? (h.backupWindow ?? 2000) : h.window)
  h.llm = {
    listProviders: () => [{ id: 'primary', name: 'Primary' }, { id: 'cheap', name: 'Cheap' }, { id: 'backup', name: 'Backup' }],
    listModels: async () => [{ id: 'model', name: 'Model' }],
    resolveModelInfo: async (provider, model) => ({
      provider, id: model, context: { contextWindow: h.windowOf(provider) }, inputModalities: ['text', 'image'],
      reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] },
    }),
    prepareCall: async (cfg) => ({
      config: { ...cfg, reasoningEffort: cfg.reasoningEffort ?? 'high' },
      context: { contextWindow: h.windowOf(cfg.provider) },
      inputModalities: ['text', 'image'],
      stream: async function* (options) {
        const body = options.messages[0].content[0].text
        const isSummary = body.includes('New conversation entries to fold into the summary') || body.includes('Output the updated rolling summary now')
        h.calls.push({ provider: cfg.provider, model: cfg.model, kind: isSummary ? 'summary' : 'review', maxTokens: cfg.maxTokens, options })
        h.bodies.push(body)
        h.contents.push(options.messages[0].content)
        if (isSummary) {
          if (h.failSummary) {
            yield { type: 'finish', reason: { kind: 'error', failure: { message: 'summary model exploded' } } }
            return
          }
          yield { type: 'text-delta', index: 0, text: cfg.provider === 'backup' ? 'BACKUP SUMMARY: opening requirement kept.' : h.summaryAnswer }
          yield { type: 'usage', usage: { inputTokens: 40, outputTokens: 12 } }
          yield { type: 'finish', reason: { kind: 'stop' } }
          return
        }
        if (h.failPrimaryReview && cfg.provider === 'primary') {
          yield { type: 'finish', reason: { kind: 'error', failure: { message: 'primary down' } } }
          return
        }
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
      if (name === 'userQuestions') return { askTimed: async () => ({ answers: [{ id: 'advisor-model', selected: ['Model · primary'], custom: undefined }] }) }
      return undefined
    },
    emit() {},
    effect(fn) { const d = fn(); return typeof d === 'function' ? d : () => {} },
    inject(deps, fn) { if (deps.includes('tools')) fn(h.ctx) },
    on(event, fn) { if (!handlers.has(event)) handlers.set(event, []); handlers.get(event).push(fn); return () => {} },
  }
  apply(h.ctx, config)
  h.tool = name => toolCalls.get(name)
  return h
}

/** A session whose transcript grows as new messages are appended. */
function createGrowingAgent(id) {
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'Keep the formatSize export working for callers.' }] }]
  const addToolResult = (index) => {
    messages.push(
      { role: 'assistant', content: [{ type: 'tool-call', id: `c${index}`, name: 'read', arguments: `{"path":"file${index}.js"}` }] },
      { role: 'tool', source: { kind: 'tool', callId: `c${index}` }, content: [{ type: 'text', text: `${index}: ` + 'z'.repeat(1600) }] },
    )
  }
  const agent = {
    id,
    steered: [],
    steer(msg) { this.steered.push(msg) },
    messages,
    addToolResult,
    session: { header: { id, cwd: '/nonexistent-summary-tree' }, deriveMessages: () => messages },
  }
  return agent
}
const execFor = agent => ({ agent, callId: 'call-1', signal: new AbortController().signal })

// No rolling summary unless enabled: a long transcript still uses omission and
// never makes a summary call.
{
  const h = createHarness({ provider: 'primary', model: 'model', intervention: 'on_demand' })
  const agent = createGrowingAgent('sum-off')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  const result = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(h.calls.length, 1, 'only one advisor call without rollingSummary')
  assert.equal(h.calls[0].kind, 'review')
  assert.ok(result.omitted !== undefined)
  assert.ok(!h.bodies[0].includes('[rolling summary]'))
  assert.ok(!h.bodies[0].includes('[summary of the earlier conversation'))
}

// Enabled: the first oversized review builds the summary incrementally, sends
// it in place of the covered prefix, and charges it as a `summary` call that is
// not a consultation.
{
  const h = createHarness({ provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true })
  const agent = createGrowingAgent('sum-on')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  const result = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(result.unavailable, undefined)
  assert.equal(h.calls.length, 2, 'summary call + review call')
  assert.equal(h.calls[0].kind, 'summary')
  assert.equal(h.calls[1].kind, 'review')
  // The summary request carries redacted conversation text only.
  const summaryBody = h.bodies[0]
  assert.match(summaryBody, /New conversation entries to fold into the summary/)
  assert.ok(summaryBody.includes('Keep the formatSize export working for callers.'))
  assert.ok(!summaryBody.includes('[system prompt]'), 'the summary request is not wrapped in the review envelope')
  assert.equal(h.calls[0].maxTokens, 800, 'summary calls carry the small output cap')
  // The review request contains the synthetic rolling summary instead of raw opening entries.
  const reviewBody = h.bodies[1]
  assert.match(reviewBody, /\[rolling summary\]/)
  assert.match(reviewBody, /SUMMARY: the user asked to keep formatSize/)
  assert.ok(!reviewBody.includes('Keep the formatSize export working for callers.'))
  // Usage ledger: two calls (summary + consult), only one review.
  const usage = getTaskUsage('sum-on')
  assert.equal(usage.calls, 2)
  assert.equal(usage.input, 140)
  assert.equal(usage.output, 32)
  assert.equal(getTaskReviews('sum-on').reviews, 1, 'the summary call is not counted as a review')
  assert.equal(getTaskReviews('sum-on').recent.length, 1)
  assert.equal(getTaskReviews('sum-on').recent[0].kind, 'consult')
}

// Second review on the same transcript reuses the summary without another
// summary call; appending many entries advances it incrementally.
{
  const h = createHarness({ provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true })
  const agent = createGrowingAgent('sum-reuse')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  await h.tool('consult_advisor').execute({ question: 'First.' }, execFor(agent))
  assert.equal(h.calls.length, 2)
  const firstSummaryCalls = h.calls.filter(call => call.kind === 'summary').length
  assert.ok(firstSummaryCalls >= 1)
  // Each further review either advances the boundary incrementally or reuses
  // the summary; once the boundary has caught up with the target, a review
  // makes no summary call at all.
  let incrementalSeen = 0
  let reviewCount = 1
  for (let round = 0; round < 6; round += 1) {
    const before = h.calls.filter(call => call.kind === 'summary').length
    await h.tool('consult_advisor').execute({ question: `Repeat ${round}.` }, execFor(agent))
    reviewCount += 1
    const after = h.calls.filter(call => call.kind === 'summary').length
    if (after > before) {
      incrementalSeen += 1
      const incrementalBody = h.bodies[h.bodies.length - 2]
      assert.match(incrementalBody, /Earlier summary \(already covers the first part of the conversation\)/)
      assert.match(incrementalBody, /SUMMARY: the user asked to keep formatSize/)
      assert.doesNotMatch(incrementalBody, /Keep the formatSize export working for callers\./, 'only newly covered entries are sent, not the whole transcript again')
    } else if (round >= 1) break
  }
  assert.ok(incrementalSeen >= 1, 'advancing the boundary used incremental updates')
  // Now stabilized: one more review reuses the summary (exactly one call).
  const beforeStable = h.calls.length
  await h.tool('consult_advisor').execute({ question: 'Stable.' }, execFor(agent))
  reviewCount += 1
  assert.equal(h.calls.length - beforeStable, 1, 'reuse makes no extra summary call')
  assert.equal(h.calls.at(-1).kind, 'review')
  assert.match(h.bodies.at(-1), /\[rolling summary\]/)
  // Append many new entries: the boundary advances again with one incremental update.
  const summariesBefore = h.calls.filter(call => call.kind === 'summary').length
  for (let i = 36; i < 130; i += 1) agent.addToolResult(i)
  await h.tool('consult_advisor').execute({ question: 'Third.' }, execFor(agent))
  reviewCount += 1
  const summariesAfter = h.calls.filter(call => call.kind === 'summary').length
  assert.ok(summariesAfter > summariesBefore, 'appended entries trigger a summary update')
  const summaryCall = h.calls.findLast(call => call.kind === 'summary')
  assert.ok(summaryCall)
  assert.match(h.bodies[h.bodies.indexOf(h.bodies.at(-2))], /Earlier summary|New conversation entries/)
  const finalReview = h.bodies.at(-1)
  assert.match(finalReview, /\[rolling summary\]/)
  const usage = getTaskUsage('sum-reuse')
  assert.equal(usage.calls, reviewCount + summariesAfter)
  assert.equal(getTaskReviews('sum-reuse').reviews, reviewCount, 'summary calls are never counted as reviews')
}

// A failing summary model degrades to the existing omission/elision path and
// still lets the review reach the advisor.
{
  const h = createHarness({ provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true })
  const agent = createGrowingAgent('sum-fail')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  h.failSummary = true
  const result = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(result.unavailable, undefined)
  assert.match(result.advice, /Advice\./)
  const reviewBody = h.bodies.filter(body => !body.includes('Output the updated rolling summary now')).at(-1)
  assert.ok(!reviewBody.includes('[rolling summary]'), 'no summary block when the summary failed')
  assert.match(reviewBody, /\[Advisor|review request from the main model/)
  // The failed summary was still an advisor call on the ledger (numbers only).
  assert.equal(getTaskUsage('sum-fail').calls, 2)
  assert.equal(getTaskUsage('sum-fail').unavailable, 1)
  assert.equal(getTaskReviews('sum-fail').reviews, 1)
}

// An explicit cheaper summaryModel is used for summary calls while the review
// itself still goes to the selected advisor.
{
  const h = createHarness({
    provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true,
    summaryModel: { provider: 'cheap', model: 'small', reasoningEffort: 'low' },
  })
  const agent = createGrowingAgent('sum-model')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(h.calls[0].kind, 'summary')
  assert.equal(h.calls[0].provider, 'cheap')
  assert.equal(h.calls[0].model, 'small')
  assert.equal(h.calls[1].kind, 'review')
  assert.equal(h.calls[1].provider, 'primary')
  assert.equal(h.calls[1].model, 'model')
}

// Review fix: when a failover rebuilds the request with the rolling summary
// enabled, the summary request goes to the BACKUP route, not the failed primary.
{
  const h = createHarness({
    provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true,
    fallback: { provider: 'backup', model: 'backup-model' },
  })
  h.backupWindow = 2000 // narrower than the primary: failover rebuilds the request
  const agent = createGrowingAgent('sum-failover')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  h.failPrimaryReview = true
  const reviewed = await h.tool('consult_advisor').execute({ question: 'First.' }, execFor(agent))
  assert.equal(reviewed.provider, 'backup')
  assert.equal(reviewed.fallback, true)
  const summaryCalls = h.calls.filter(call => call.kind === 'summary')
  const reviewCalls = h.calls.filter(call => call.kind === 'review')
  assert.equal(reviewCalls.length, 2, 'primary review failed, backup review answered')
  assert.ok(summaryCalls.length >= 2, `a summary update ran before the primary call and again for the rebuilt backup request (got ${summaryCalls.length})`)
  const lastSummary = summaryCalls.at(-1)
  assert.equal(lastSummary.provider, 'backup', 'the failover summary update goes to the backup route')
  assert.equal(lastSummary.model, 'backup-model')
  assert.match(h.bodies.at(-1), /BACKUP SUMMARY: opening requirement kept\./, 'the review uses the summary produced by the backup route')
}

// A restricted route still gets the redacted-conversation summary: the summary
// call never includes repository evidence or images.
{
  const h = createHarness({ provider: 'openrouter', model: 'model', intervention: 'on_demand', rollingSummary: true, untrustedProviders: ['openrouter'] })
  const agent = createGrowingAgent('sum-restricted')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  const result = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(result.restricted, true)
  assert.equal(h.calls[0].kind, 'summary')
  assert.equal(h.calls[0].maxTokens, 800)
  assert.equal(h.contents[0].length, 1, 'the summary call sends text only, never images')
  assert.equal(h.contents[0][0].type, 'text')
  assert.ok(!h.bodies[0].includes('diff --git'))
}

// Budget pause stops summary updates; the review itself is already refused
// upstream, so verify the summarizer directly through plan/update guards.
{
  const { createRollingSummarizer } = await import('../summary.js')
  let invoked = 0
  const summarizer = createRollingSummarizer({
    runAdvisor: async () => { invoked += 1; return { text: 'should not be called', usage: undefined } },
  })
  const state = { budgetPaused: true }
  const entries = [{ label: 'user', text: 'one', role: 'user', images: [] }, ...Array.from({ length: 40 }, (_, i) => ({ label: 'tool result', text: 'z'.repeat(2000), role: 'tool', images: [] }))]
  const out = await summarizer.update({ state, entries, transcriptBudget: 1000, selection: { provider: 'p', model: 'm' }, signal: undefined, rootId: 'x', maxChars: 1000 })
  assert.equal(out, undefined)
  assert.equal(invoked, 0, 'a paused budget makes no summary call')
  assert.equal(state.rollingSummary, undefined)
}


// Compaction rewrote the history: the fingerprint no longer matches, so the old
// summary is discarded and rebuilt from the current transcript.
{
  const h = createHarness({ provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true })
  const agent = createGrowingAgent('sum-compaction')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  await h.tool('consult_advisor').execute({ question: 'First.' }, execFor(agent))
  const summaryCallsBefore = h.calls.filter(c => c.kind === 'summary').length
  // Simulate a compaction: the early part of the transcript is rewritten.
  agent.messages.splice(1, 3, { role: 'user', source: { form: 'notice' }, content: [{ type: 'text', text: '[compacted checkpoint] earlier reads were condensed by the runtime' }] })
  // Keep it oversized so a summary is still needed.
  for (let i = 0; i < 10; i += 1) agent.addToolResult(100 + i)
  await h.tool('consult_advisor').execute({ question: 'After compaction.' }, execFor(agent))
  const summaryCallsAfter = h.calls.filter(c => c.kind === 'summary').length
  assert.ok(summaryCallsAfter > summaryCallsBefore, 'an invalidated summary is rebuilt')
  const rebuildBody = h.bodies[h.bodies.length - 2]
  assert.doesNotMatch(rebuildBody, /Earlier summary \(already covers/, 'the stale summary is not merged into the rebuilt one')
  assert.match(rebuildBody, /compacted checkpoint|z{20}/)
}

// A transcript that fits verbatim is never summarized, even if its length
// exceeds SUMMARY_TAIL_FRACTION of the budget (review fix).
{
  const h = createHarness({ provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true })
  const agent = createGrowingAgent('sum-fits')
  // Add a moderate transcript that exceeds 55% of the budget but fits fully.
  for (let i = 0; i < 4; i += 1) agent.addToolResult(i)
  const result = await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  assert.equal(h.calls.length, 1, 'no summary call when the transcript fits verbatim')
  assert.equal(h.calls[0].kind, 'review')
  assert.equal(result.unavailable, undefined)
  assert.ok(!h.bodies[0].includes('[rolling summary]'))
  assert.ok(h.bodies[0].includes('Keep the formatSize export working for callers.'), 'opening user requirement remains verbatim')
  const usage = getTaskUsage('sum-fits')
  assert.equal(usage.calls, 1)
}

// A degraded/permanently failing summarizer: after two consecutive failures
// the cooldown prevents a summary call on the next review, and the review
// still succeeds through the legacy fitter.
{
  const h = createHarness({ provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true })
  const agent = createGrowingAgent('sum-cooldown')
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  h.failSummary = true
  await h.tool('consult_advisor').execute({ question: 'One.' }, execFor(agent))
  await h.tool('consult_advisor').execute({ question: 'Two.' }, execFor(agent))
  const summaryCallsAfterTwo = h.calls.filter(c => c.kind === 'summary').length
  assert.ok(summaryCallsAfterTwo >= 2)
  await h.tool('consult_advisor').execute({ question: 'Three.' }, execFor(agent))
  assert.equal(h.calls.filter(c => c.kind === 'summary').length, summaryCallsAfterTwo, 'the cooldown pauses summary attempts')
  assert.equal(getTaskReviews('sum-cooldown').reviews, 3, 'every review still settles through the fallback fitter')
}

// Rolling summaries together with a trusted route and images: the review call
// still forwards images; the summary call never does.
{
  const h = createHarness({ provider: 'primary', model: 'model', intervention: 'on_demand', rollingSummary: true })
  const agent = createGrowingAgent('sum-images')
  agent.messages[0].content.push({ type: 'image', attachment: { attachmentId: 'sha256:abcdef0123456789', mediaType: 'image/png', width: 10, height: 10, bytes: 10 } })
  for (let i = 0; i < 36; i += 1) agent.addToolResult(i)
  await h.tool('consult_advisor').execute({ question: 'Review.' }, execFor(agent))
  const summaryCall = h.calls.find(c => c.kind === 'summary')
  assert.ok(summaryCall)
  assert.equal(h.contents[0].length, 1, 'summary call content is text only')
  const reviewContent = h.contents.at(-1)
  assert.equal(reviewContent.filter(block => block.type === 'image').length, 1, 'the trusted review still forwards the image')
  assert.equal(h.contents[0].length, 1, 'unaffected')
}

console.log('advisor-mode v1.0.0 rolling summary tests passed')
