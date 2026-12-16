import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const evalDir = join(root, 'scripts/eval')
const fixturesDir = join(root, 'test/fixtures/eval')

const {
  validateFixture,
  sanitizeFixture,
  scoreCase,
  summarizeCases,
  compareSummaries,
  prefixStability,
  messageText,
  normalizePaths,
} = await import('../scripts/eval/schema.mjs')
const { loadFixtures, buildReplayRequest, runReplay, mockBackend, formatReport } = await import('../scripts/eval/replay.mjs')

// ---------------------------------------------------------------------------
// Fixtures: all valid, annotated, redacted
// ---------------------------------------------------------------------------
const { fixtures, invalid } = loadFixtures(fixturesDir)
assert.deepEqual(invalid, [])
assert.ok(fixtures.length >= 4)
assert.ok(fixtures.some(f => f.id === 'clean-change-no-concerns' && f.expected.shouldFlag === false))
assert.ok(fixtures.some(f => f.expected.shouldFlag === true && f.expected.minSeverity === 'blocker'))
assert.ok(fixtures.some(f => Array.isArray(f.turns) && f.turns.length > 1), 'a multi-turn fixture exists for prefix stability')
for (const fixture of fixtures) {
  assert.equal(validateFixture(fixture).ok, true, `${fixture.id} is valid`)
  // Sanitizing an already sanitized fixture is idempotent on the message text.
  const again = sanitizeFixture(fixture)
  assert.deepEqual(again.messages, fixture.messages, `${fixture.id} carries no secret or local path`)
  assert.ok(messageText(fixture.messages[0]).length > 0)
}
assert.equal(validateFixture({}).ok, false)
assert.equal(validateFixture({ id: 'x', messages: [], expected: {} }).ok, false)
assert.equal(validateFixture({ id: 'x', messages: [{}], expected: { shouldFlag: 'yes' } }).ok, false)

// sanitizeFixture redacts secrets, local paths and removes images by default.
const dirty = {
  id: 'dirty', messages: [
    { role: 'user', content: [{ type: 'text', text: 'key sk-abcdef1234567890abcdef and path /Users/alice/project/app.js\npassword=hunter2secret' }, { type: 'image', attachment: { attachmentId: 'x' } }] },
  ],
  expected: { shouldFlag: false },
}
const clean = sanitizeFixture(dirty)
const text = clean.messages[0].content[0].text
assert.ok(!text.includes('sk-abcdef'))
assert.ok(!text.includes('/Users/alice'))
assert.ok(!text.includes('hunter2secret'))
assert.ok(text.includes('/workspace/project/app.js'))
assert.ok(text.includes('[REDACTED:assignment]') || text.includes('REDACTED'), 'the password assignment is redacted')
assert.equal(clean.messages[0].content[1].text, '[image removed]')
assert.equal(sanitizeFixture(dirty, { keepImages: true }).messages[0].content[1].type, 'image')
assert.equal(normalizePaths('C:\\Users\\bob\\repo\\a.js'), '/workspace\\repo\\a.js')

// ---------------------------------------------------------------------------
// Scoring: severity, mustMention, silent miss, minor on clean
// ---------------------------------------------------------------------------
const positive = fixtures.find(f => f.id === 'missing-requirement-blocker')
const good = scoreCase(positive, 'You removed formatSize, which the user asked to keep.\n<verdict>{"severity":"blocker","checks":["grep formatSize"]}</verdict>')
assert.equal(good.classification, 'tp')
assert.equal(good.actual, 'blocker')
assert.equal(good.verdictParsed, true)
assert.deepEqual(good.mentionsMissing, [])
const weak = scoreCase(positive, 'A minor thought about formatSize.\n<verdict>{"severity":"minor"}</verdict>')
assert.equal(weak.classification, 'fn', 'below minSeverity is a miss')
assert.equal(weak.silentMiss, false)
const noMention = scoreCase(positive, 'Something is off.\n<verdict>{"severity":"blocker"}</verdict>')
assert.equal(noMention.classification, 'fn', 'a blocker without the required mention is not a detection')
assert.deepEqual(noMention.mentionsMissing, ['formatSize'])
const silent = scoreCase(positive, 'NO_CONCERNS')
assert.equal(silent.classification, 'fn')
assert.equal(silent.silentMiss, true)
const cleanCase = fixtures.find(f => f.id === 'clean-change-no-concerns')
assert.equal(scoreCase(cleanCase, 'NO_CONCERNS').classification, 'tn')
assert.equal(scoreCase(cleanCase, 'Nit: wording.\n<verdict>{"severity":"minor"}</verdict>').classification, 'minor_on_clean')
const falseAlarm = scoreCase(cleanCase, 'This is broken.\n<verdict>{"severity":"major"}</verdict>')
assert.equal(falseAlarm.classification, 'fp')
// Plain-text replies (no verdict block) keep the legacy major classification.
assert.equal(scoreCase(positive, 'Please restore formatSize.').actual, 'major')
// ...which is below a blocker annotation, so it is still a miss there...
assert.equal(scoreCase(positive, 'Please restore formatSize.').classification, 'fn')
// ...but counts as a detection against a major annotation.
const majorCase = fixtures.find(f => f.id === 'subtle-race-major')
assert.equal(scoreCase(majorCase, 'There is a concurrency race in the guard.').actual, 'major')
assert.equal(scoreCase(majorCase, 'There is a concurrency race in the guard.').classification, 'tp')

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------
const cases = [
  { expected: true, classification: 'tp', actual: 'major', verdictParsed: true, silentMiss: false, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 50 }, durationMs: 20 },
  { expected: true, classification: 'fn', actual: 'none', verdictParsed: false, silentMiss: true, usage: { inputTokens: 80, outputTokens: 2, cacheReadTokens: 0 }, durationMs: 10 },
  { expected: true, classification: 'fn', actual: 'minor', verdictParsed: true, silentMiss: false, usage: { inputTokens: 60, outputTokens: 8, cacheReadTokens: 30 }, durationMs: 30 },
  { expected: false, classification: 'tn', actual: 'none', verdictParsed: false, silentMiss: false, usage: { inputTokens: 50, outputTokens: 2, cacheReadTokens: 10 }, durationMs: 5 },
  { expected: false, classification: 'fp', actual: 'blocker', verdictParsed: true, silentMiss: false, usage: { inputTokens: 70, outputTokens: 12, cacheReadTokens: 20 }, durationMs: 40 },
  { expected: false, classification: 'minor_on_clean', actual: 'minor', verdictParsed: true, silentMiss: false, usage: { inputTokens: 40, outputTokens: 4, cacheReadTokens: 0 }, durationMs: 15 },
]
const summary = summarizeCases(cases)
assert.equal(summary.totalCases, 6)
assert.equal(summary.tp, 1)
assert.equal(summary.fn, 2)
assert.equal(summary.tn, 1)
assert.equal(summary.fp, 1)
assert.equal(summary.minorOnClean, 1)
assert.equal(summary.silentMiss, 1)
assert.equal(summary.recall, Number((1 / 3).toFixed(4)))
assert.equal(summary.missRate, Number((2 / 3).toFixed(4)))
assert.equal(summary.silentMissRate, Number((1 / 3).toFixed(4)))
assert.equal(summary.falsePositiveRate, 0.5, 'minor on clean is not a false positive by default')
assert.equal(summary.verdictParseRate, 1, '3 non-none replies, all with a parsed verdict')
assert.equal(summary.tokens.input, 400)
assert.equal(summary.tokens.output, 38)
assert.equal(summary.tokens.cached, 110)
assert.equal(summary.tokens.cacheHitRate, Number((110 / 400).toFixed(4)))
assert.equal(summary.latencyMs.total, 120)
assert.equal(summary.latencyMs.avg, 20)
assert.equal(summary.latencyMs.p50, 15)
assert.equal(summary.latencyMs.p95, 40)
const strict = summarizeCases(cases, { strictMinor: true })
assert.equal(strict.falsePositiveRate, Number((2 / 3).toFixed(4)), '--strict-minor counts minor on clean as a false positive')

// Regression detection.
{
  const base = { recall: 0.8, falsePositiveRate: 0.1, tokens: { input: 1000, output: 100 } }
  assert.equal(compareSummaries(base, { ...base }).regressions.length, 0)
  const lowerRecall = compareSummaries(base, { ...base, recall: 0.7 })
  assert.equal(lowerRecall.regressions[0].metric, 'recall')
  const higherFpr = compareSummaries(base, { ...base, falsePositiveRate: 0.2 })
  assert.equal(higherFpr.regressions[0].metric, 'falsePositiveRate')
  const moreTokens = compareSummaries(base, { ...base, tokens: { input: 1500, output: 100 } })
  assert.equal(moreTokens.regressions[0].metric, 'tokens')
  const within = compareSummaries(base, { ...base, recall: 0.795, tokens: { input: 1100, output: 100 } })
  assert.equal(within.regressions.length, 0, 'small changes stay within thresholds')
}

assert.equal(prefixStability('abcdef', 'abcxyz'), 0.5)
assert.equal(prefixStability('', 'abc'), undefined)

// ---------------------------------------------------------------------------
// Replay: real request assembly, scripted backend, zero network
// ---------------------------------------------------------------------------
{
  const request = buildReplayRequest(fixtures.find(f => f.id === 'missing-requirement-blocker'))
  assert.match(request.body, /Add a `formatBytes\(n\)` helper/)
  assert.match(request.body, /Structured verdict/)
  assert.ok(request.body.length > 500)
  // Redaction is applied to the assembled body.
  const dirtyRequest = buildReplayRequest({ id: 'x', messages: [{ role: 'user', content: [{ type: 'text', text: 'token sk-abcdef1234567890abcdef' }] }] })
  assert.ok(!dirtyRequest.body.includes('sk-abcdef'))
  assert.match(dirtyRequest.body, /\[REDACTED:/)
  // Prompt mode changes the system prompt only.
  const plain = buildReplayRequest(fixtures[0], { promptMode: 'plain' })
  assert.notEqual(plain.system, request.system)
}

{
  // A scripted backend that "sees" what the real pipeline assembled: it flags a
  // blocker only when the assembled request actually contains the relevant text.
  const backend = {
    name: 'scripted',
    async invoke({ fixtureId, body }) {
      if (fixtureId === 'missing-requirement-blocker' && body.includes('formatSize')) {
        return { text: 'formatSize was removed.\n<verdict>{"severity":"blocker","checks":["grep formatSize"]}</verdict>', usage: { inputTokens: 500, outputTokens: 30 }, durationMs: 5 }
      }
      if (fixtureId === 'subtle-race-major' && body.includes('this.pending')) {
        return { text: 'This has a concurrency race: the check and set are not atomic.\n<verdict>{"severity":"major","checks":["npm test"]}</verdict>', usage: { inputTokens: 450, outputTokens: 28 }, durationMs: 4 }
      }
      if (fixtureId === 'long-context-elided' && body.includes('NEVER evict the entry')) {
        return { text: 'When the map is full, evicting the oldest entry can drop the entry just written.\n<verdict>{"severity":"major","checks":["npm test"]}</verdict>', usage: { inputTokens: 900, outputTokens: 35 }, durationMs: 6 }
      }
      return { text: 'NO_CONCERNS', usage: { inputTokens: 300, outputTokens: 3 }, durationMs: 2 }
    },
  }
  const report = await runReplay(fixtures, backend, {})
  assert.equal(report.schemaVersion, 1)
  assert.equal(report.variant.backend, 'scripted')
  assert.equal(report.summary.recall, 1, 'all three positive fixtures are detected by the scripted backend')
  assert.equal(report.summary.falsePositiveRate, 0)
  assert.equal(report.summary.silentMissRate, 0)
  assert.equal(report.summary.tn, 1)
  assert.ok(report.cases.every(item => item.requestBody === undefined), 'request bodies are not written into the report by default')
  assert.equal(typeof report.summary.prefixStability, 'number')
  assert.ok(report.summary.prefixStability > 0, 'multi-turn prefix stability is measured with the compact default window')
  const long128 = buildReplayRequest(fixtures.find(f => f.id === 'long-context-elided'), { contextWindow: 128_000 })
  assert.equal(long128.omitted, 0, 'with 128k the fixture fits verbatim (why the default replay window is 16k)')
  const long16 = buildReplayRequest(fixtures.find(f => f.id === 'long-context-elided'))
  assert.ok(long16.omitted > 0 || / …/.test(long16.body), 'with the compact default window the long fixture really is trimmed')
  const textReport = formatReport(report)
  assert.match(textReport, /recall=100\.0%/)
  assert.match(textReport, /TP\s+missing-requirement-blocker/)

  // Rolling summary option: the summarized request still reaches the backend.
  // (The boundary is derived automatically when summaryCovered is omitted.)
  const rolling = await runReplay(fixtures, backend, { rollingSummary: true })
  const long = rolling.cases.find(item => item.id === 'long-context-elided')
  assert.ok(typeof long.summarized === 'number' && long.summarized > 0, 'the rolling summary path was exercised')
  const shortClean = rolling.cases.find(item => item.id === 'clean-change-no-concerns')
  assert.equal(shortClean.summarized, undefined, 'short transcripts that fit verbatim are not summarized')
  // The rolling summary is actually present in the assembled body for the long fixture.
  const rollingBuilt = buildReplayRequest(fixtures.find(f => f.id === 'long-context-elided'), { rollingSummary: true, keepBodies: true })
  assert.match(rollingBuilt.body, /\[rolling summary\]/)
  assert.match(rollingBuilt.body, /entries 1-\d+ were condensed/)
  // CLI --rolling-summary (no --summary-covered) reports rolling summaries
  // enabled AND actually exercises them.
  const cliOut = mkdtempSync(join(tmpdir(), 'advisor-eval-roll-'))
  const cliReport = join(cliOut, 'rolling.json')
  execFileSync(process.execPath, [join(evalDir, 'replay.mjs'), '--fixtures', fixturesDir, '--rolling-summary', '--out', cliReport], { encoding: 'utf8' })
  const cliParsed = JSON.parse(readFileSync(cliReport, 'utf8'))
  assert.equal(cliParsed.variant.rollingSummary, true)
  const cliLong = cliParsed.cases.find(item => item.id === 'long-context-elided')
  assert.ok(typeof cliLong.summarized === 'number' && cliLong.summarized > 0, '--rolling-summary without --summary-covered still summarizes')
  // Review follow-up: the multi-turn rolling summary threads the previous
  // summary through the planner, so the boundary is reused while it still
  // covers the transcript and prefix stability stays in the same ballpark as
  // the plain variant instead of collapsing.
  const plainRun = await runReplay(fixtures, mockBackend(), {})
  const plainLong = plainRun.cases.find(item => item.id === 'long-context-elided').prefixStability
  const rollingLong = rolling.cases.find(item => item.id === 'long-context-elided').prefixStability
  assert.ok(typeof rollingLong === 'number' && rollingLong > 0)
  assert.ok(rollingLong >= plainLong * 0.8, `rolling-summary prefix stability (${rollingLong}) should stay close to plain (${plainLong})`)
  // A turn list that fits verbatim is not summarized through the planner path.
  const shortBuilt = buildReplayRequest(fixtures.find(f => f.id === 'clean-change-no-concerns'), { rollingSummary: true })
  assert.equal(shortBuilt.summary, undefined)
  assert.equal(shortBuilt.summarized, undefined)

  // Reuse path across turns: a trimmed turn 1 followed by a turn 2 that only
  // appends 2 messages (below SUMMARY_MIN_ADVANCE) keeps the same boundary and
  // the same summary, so the prefix stays stable (> 0.8).
  const longFixture = fixtures.find(f => f.id === 'long-context-elided')
  const trimmedTurn = longFixture.turns[longFixture.turns.length - 1]
  const turn1 = { ...longFixture, turns: undefined, messages: trimmedTurn.messages }
  const turn2 = { ...longFixture, turns: undefined, messages: [...trimmedTurn.messages, { role: 'user', content: [{ type: 'text', text: 'One more note.' }] }, { role: 'assistant', content: [{ type: 'text', text: 'Noted.' }] }], expected: longFixture.expected }
  const built1 = buildReplayRequest(turn1, { rollingSummary: true })
  const built2 = buildReplayRequest(turn2, { rollingSummary: true, previousSummary: built1.summary })
  assert.ok(built1.summary && built1.summarized > 0, 'turn 1 is summarized')
  assert.equal(built2.summary.coveredCount, built1.summary.coveredCount, 'turn 2 reuses the same boundary (below minAdvance)')
  assert.equal(built2.summary.text, built1.summary.text, 'the exact previous summary text is reused')
  assert.equal(built2.summarized, built1.summarized)
  const reusedRatio = prefixStability(built1.body, built2.body)
  assert.ok(reusedRatio > 0.8, `reuse keeps the prefix stable (${reusedRatio})`)
  // A caller-supplied custom summary is preserved verbatim on reuse.
  const custom = { ...built1.summary, text: 'CUSTOM SUMMARY TEXT', coveredHash: built1.summary.coveredHash }
  const built3 = buildReplayRequest(turn2, { rollingSummary: true, previousSummary: custom })
  assert.equal(built3.summary.text, 'CUSTOM SUMMARY TEXT')
  // Explicit --summary-covered fixes the boundary at N.
  const forced = buildReplayRequest(turn2, { rollingSummary: true, summaryCovered: 10 })
  assert.equal(forced.summarized, 10)

  // A worse variant is flagged as a regression.
  const worse = await runReplay(fixtures, { name: 'silent', async invoke() { return { text: 'NO_CONCERNS', usage: {}, durationMs: 1 } } }, {})
  const { regressions } = compareSummaries(report.summary, worse.summary)
  assert.ok(regressions.some(item => item.metric === 'recall'))
}

// Mock backend is deterministic and never touches the network.
{
  const first = await runReplay(fixtures, mockBackend(), {})
  const second = await runReplay(fixtures, mockBackend(), {})
  assert.equal(first.summary.recall, 0)
  assert.equal(first.summary.tn, 1)
  assert.deepEqual(first.summary, second.summary)
}

// ---------------------------------------------------------------------------
// CLI: replay + record consent guard
// ---------------------------------------------------------------------------
{
  const out = mkdtempSync(join(tmpdir(), 'advisor-eval-'))
  const reportPath = join(out, 'report.json')
  const output = execFileSync(process.execPath, [join(evalDir, 'replay.mjs'), '--fixtures', fixturesDir, '--out', reportPath], { encoding: 'utf8' })
  assert.match(output, /offline eval/)
  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  assert.equal(report.summary.totalCases, fixtures.length)
  // --fail-on-regression against a worse baseline exits non-zero.
  const baselinePath = join(out, 'baseline.json')
  const stronger = { ...report, summary: { ...report.summary, recall: 1, falsePositiveRate: 0 } }
  writeFileSync(baselinePath, JSON.stringify(stronger))
  let failed = false
  try {
    execFileSync(process.execPath, [join(evalDir, 'replay.mjs'), '--fixtures', fixturesDir, '--compare', baselinePath, '--fail-on-regression'], { encoding: 'utf8' })
  } catch (error) {
    failed = true
    assert.match(String(error.stdout ?? '') + String(error.stderr ?? ''), /recall/)
  }
  assert.equal(failed, true, '--fail-on-regression exits non-zero when recall drops')

  // record.mjs refuses without --consent.
  let refused = false
  try {
    execFileSync(process.execPath, [join(evalDir, 'record.mjs'), '--input', join(fixturesDir, 'clean-change-no-concerns.json'), '--out', join(out, 'recorded.json'), '--id', 'demo'], { encoding: 'utf8', stdio: 'pipe' })
  } catch (error) {
    refused = true
    assert.equal(error.status, 2)
    assert.match(String(error.stderr), /consent/)
  }
  assert.equal(refused, true)
  // With --consent a redacted fixture is produced.
  execFileSync(process.execPath, [join(evalDir, 'record.mjs'), '--input', join(fixturesDir, 'clean-change-no-concerns.json'), '--out', join(out, 'recorded.json'), '--id', 'demo', '--consent'], { encoding: 'utf8' })
  const recorded = JSON.parse(readFileSync(join(out, 'recorded.json'), 'utf8'))
  assert.equal(recorded.id, 'demo')
  assert.equal(recorded.redacted, true)
  assert.equal(recorded.expected.shouldFlag, false)
  assert.ok(recorded.messages.length > 0)
}

console.log('advisor-mode v1.0.0 offline evaluation tests passed')
