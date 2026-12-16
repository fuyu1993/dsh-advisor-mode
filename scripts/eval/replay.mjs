#!/usr/bin/env node
/*
 * Offline evaluation — replay recorded sessions against a backend (NEXT-23).
 *
 * Usage:
 *   node scripts/eval/replay.mjs [--fixtures test/fixtures/eval] [--out report.json]
 *     [--compare baseline.json] [--fail-on-regression] [--prompt-mode advisor|plain]
 *     [--rolling-summary] [--strict-minor] [--context-window 16000]
 *
 * The default replay window is 16k (DEFAULT_REPLAY_CONTEXT_WINDOW) so that the
 * bundled long-context fixture actually requires trimming; use
 * `--context-window` to evaluate a larger advisor window.
 *
 * The replay uses the REAL request assembly (transcriptEntries → redactSecrets →
 * fitTranscript / fitTranscriptWithSummary) and the REAL reply parser
 * (parseAdvisorReply), so recall, silent-miss rate, false-positive rate, token
 * usage, latency and prefix stability reflect what a configured model would
 * actually have been asked and answered. The backend is injected:
 *   - `mock` (default): deterministic offline backend for CI smoke runs; it
 *     replies `NO_CONCERNS` to every case, so its metrics only prove the
 *     pipeline works — use a scripted backend (see test/eval.test.mjs) or a
 *     real adapter for meaningful numbers.
 *   - `openai-compat`: only with explicit `--live` plus EVAL_API_BASE and
 *     EVAL_API_KEY environment variables (never used by `npm test`).
 *
 * The command exits 0 normally; with `--fail-on-regression` it exits 1 when
 * recall drops, false-positive rate rises, or token use rises beyond the
 * thresholds compared with `--compare` (or `baseline.json` in the fixture dir).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ADVISOR_SYSTEM_PROMPT, MIDTASK_CHECK_REQUEST, FINAL_CHECK_REQUEST, VERDICT_FORMAT_REQUEST, redactSecrets } from '../../prompts.js'
import { transcriptEntries, fitTranscript, fitTranscriptWithSummary, transcriptBudgetOf } from '../../transcript.js'
import { entriesFingerprint, isSummaryValid, planSummaryAdvance } from '../../summary.js'
import { isNoConcerns } from '../../prompts.js'
import {
  REPORT_SCHEMA_VERSION,
  validateFixture,
  scoreCase,
  summarizeCases,
  compareSummaries,
  prefixStability,
} from './schema.mjs'

/** The reviewer instruction appended to the request (mirrors a real final review). */
export const REPLAY_REQUEST_TAIL = `${FINAL_CHECK_REQUEST}\n\n${VERDICT_FORMAT_REQUEST}`

/**
 * Default context window used for offline replays. Deliberately compact
 * (16k): the bundled long-context fixture fits verbatim in a 128k window, so
 * trimming — and therefore rolling-summary behaviour and prefix stability —
 * would never be exercised with the default window. Override with
 * `--context-window <n>`.
 */
export const DEFAULT_REPLAY_CONTEXT_WINDOW = 16_000

/** Load and validate every fixture in a directory (sorted by file name). */
export function loadFixtures(directory) {
  const dir = resolve(directory)
  const files = readdirSync(dir).filter(name => name.endsWith('.json') && !name.endsWith('.report.json') && name !== 'baseline.json').sort()
  const fixtures = []
  const invalid = []
  for (const file of files) {
    let parsed
    try {
      parsed = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    } catch (error) {
      invalid.push({ file, errors: [`invalid JSON: ${error instanceof Error ? error.message : String(error)}`] })
      continue
    }
    const check = validateFixture(parsed)
    if (!check.ok) invalid.push({ file, errors: check.errors })
    else fixtures.push(parsed)
  }
  return { fixtures, invalid }
}

/**
 * Build the request for one fixture, exactly like a pre-delivery review.
 *
 * @param {any} fixture
 * @param {{ promptMode?: 'advisor' | 'plain', rollingSummary?: boolean, summary?: any, contextWindow?: number }} [options]
 * @returns {{ system: string, body: string, images: any[], omitted: number, summarized?: number }}
 */
export function buildReplayRequest(fixture, options = {}) {
  const contextWindow = options.contextWindow ?? DEFAULT_REPLAY_CONTEXT_WINDOW
  const system = options.promptMode === 'plain' ? 'You are a careful code reviewer.' : ADVISOR_SYSTEM_PROMPT
  const { system: transcriptSystem, entries } = transcriptEntries(fixture.messages, {})
  const requestText = `[offline evaluation replay of recorded session "${fixture.id}"]\n\n${REPLAY_REQUEST_TAIL}`
  const inputBudget = Math.max(8_000, Math.floor((contextWindow - 8_000) * 0.72))
  // --rolling-summary without an explicit --summary-covered derives the
  // boundary with the same planner the runtime uses (NEXT-13 review fix):
  // a transcript that already fits verbatim is never summarized, and a
  // previously summarized turn is reused while it still covers the boundary
  // (so multi-turn prefix stability reflects real boundary reuse).
  let summary = options.summary ?? null
  if ((summary === null || summary === undefined) && options.rollingSummary === true) {
    if (typeof options.summaryCovered === 'number' && Number.isFinite(options.summaryCovered) && options.summaryCovered > 0) {
      // Explicit experiment override: fix the boundary at N entries (clamped).
      const covered = Math.max(0, Math.min(entries.length - 1, Math.floor(options.summaryCovered)))
      if (covered > 0) {
        const base = deterministicSummary(entries, covered)
        summary = { ...base, coveredHash: entriesFingerprint(entries, covered) }
      }
    } else {
      const budget = transcriptBudgetOf(transcriptSystem, inputBudget, requestText)
      const previous = isSummaryValid(options.previousSummary, entries) ? options.previousSummary : undefined
      const plan = planSummaryAdvance({ entries, transcriptBudget: budget, previous })
      if (plan.action === 'reuse' && previous !== undefined) {
        // Reuse the exact earlier summary (including a caller-supplied one).
        summary = previous
      } else if (plan.action !== 'none') {
        const covered = Math.max(0, Math.min(entries.length - 1, plan.coveredCount))
        if (covered > 0) {
          const base = deterministicSummary(entries, covered)
          summary = { ...base, coveredHash: entriesFingerprint(entries, covered) }
        }
      }
    }
  }
  const fitted = summary !== null && summary !== undefined
    ? fitTranscriptWithSummary(transcriptSystem, entries, inputBudget, requestText, summary)
    : fitTranscript(transcriptSystem, entries, inputBudget, requestText)
  return {
    system,
    body: redactSecrets(fitted.body),
    images: fitted.images,
    omitted: fitted.omitted,
    ...(fitted.summarized === undefined ? {} : { summarized: fitted.summarized }),
    summary: summary ?? undefined,
    transcriptBudget: transcriptBudgetOf(transcriptSystem, inputBudget, requestText),
    entries,
    requestText,
  }
}

/** Deterministic offline backend used for CI smoke runs. */
export function mockBackend() {
  return {
    name: 'mock',
    async invoke() {
      return { text: 'NO_CONCERNS', usage: { inputTokens: 100, outputTokens: 5 }, durationMs: 1 }
    },
  }
}

/** Minimal OpenAI-compatible chat-completions backend (live use only). */
export function openAiCompatBackend({ baseUrl, apiKey, model, fetchImpl = globalThis.fetch }) {
  if (!baseUrl || !apiKey || !model) throw new Error('openai-compat backend needs EVAL_API_BASE, EVAL_API_KEY and --model')
  return {
    name: `openai-compat:${model}`,
    async invoke({ system, body }) {
      const startedAt = Date.now()
      const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: system }, { role: 'user', content: body }],
        }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`)
      const payload = await response.json()
      const text = payload?.choices?.[0]?.message?.content ?? ''
      const usage = {
        inputTokens: payload?.usage?.prompt_tokens,
        outputTokens: payload?.usage?.completion_tokens,
      }
      return { text: String(text), usage, durationMs: Date.now() - startedAt }
    },
  }
}

/** Summarize one fixture's transcript with a tiny deterministic stub (prefix-stability experiments). */
export function deterministicSummary(entries, count) {
  const parts = []
  for (let index = 0; index < Math.min(count, entries.length); index += 1) {
    const entry = entries[index]
    parts.push(`- ${entry.label}: ${String(entry.text ?? '').replace(/\s+/g, ' ').slice(0, 120)}`)
  }
  return { text: parts.join('\n'), coveredCount: Math.min(count, entries.length) }
}

/**
 * Replay one fixture against one backend.
 *
 * @param {any} fixture
 * @param {any} backend `{ name, invoke({ fixtureId, system, body, images, model? }) }`
 * @param {{ promptMode?: 'advisor' | 'plain', rollingSummary?: boolean, contextWindow?: number, summaryCovered?: number }} [options]
 */
export async function replayFixture(fixture, backend, options = {}) {
  // buildReplayRequest derives the rolling-summary boundary itself when
  // `rollingSummary` is enabled (see there), so every call path — single turn
  // and multi-turn prefix stability — uses the same summary mechanics.
  const request = buildReplayRequest(fixture, options)
  const startedAt = Date.now()
  let result
  try {
    result = await backend.invoke({ fixtureId: fixture.id, system: request.system, body: request.body, images: request.images, model: options.model })
  } catch (error) {
    result = { text: '', usage: {}, durationMs: Date.now() - startedAt, error: error instanceof Error ? error.message : String(error) }
  }
  const scored = scoreCase(fixture, result.text)
  return {
    ...scored,
    usage: result.usage ?? {},
    durationMs: typeof result.durationMs === 'number' ? result.durationMs : Date.now() - startedAt,
    ...(result.error === undefined ? {} : { error: result.error }),
    omitted: request.omitted,
    ...(request.summarized === undefined ? {} : { summarized: request.summarized }),
    requestBody: request.body,
  }
}

/**
 * Replay every fixture and aggregate the report.
 *
 * @returns the report object; `cases[i].requestBody` is dropped from the JSON
 *   report unless `keepBodies` is true (it can be large).
 */
export async function runReplay(fixtures, backend, options = {}) {
  const cases = []
  const previousBodies = new Map()
  for (const fixture of fixtures) {
    const replayed = await replayFixture(fixture, backend, options)
    // Prefix stability across the multi-turn fixture: if it carries
    // `turns: [{ messages }]`, replay each turn and compare adjacent bodies.
    if (Array.isArray(fixture.turns) && fixture.turns.length > 1) {
      const bodies = []
      // Thread the previous turn's summary through the planner so the boundary
      // is reused while it still covers the transcript (real incremental
      // behaviour), rather than regenerating a shifted summary every turn.
      let previousSummary
      for (const turn of fixture.turns) {
        const turnFixture = { ...fixture, messages: turn.messages ?? turn }
        // Prefix stability compares adjacent turn requests with the SAME
        // summary mechanics the variant under test uses (plain or rolling).
        const built = buildReplayRequest(turnFixture, { ...options, previousSummary })
        bodies.push(built.body)
        previousSummary = built.summary ?? undefined
      }
      const ratios = []
      for (let index = 1; index < bodies.length; index += 1) {
        const ratio = prefixStability(bodies[index - 1], bodies[index])
        if (ratio !== undefined) ratios.push(ratio)
      }
      replayed.prefixStability = ratios.length > 0 ? Number((ratios.reduce((sum, value) => sum + value, 0) / ratios.length).toFixed(4)) : undefined
    }
    previousBodies.set(fixture.id, replayed.requestBody)
    const { requestBody, ...rest } = replayed
    cases.push({ ...rest, ...(options.keepBodies === true ? { requestBody } : {}) })
  }
  const summary = summarizeCases(cases, { strictMinor: options.strictMinor === true })
  const stability = cases.map(item => item.prefixStability).filter(value => typeof value === 'number')
  summary.prefixStability = stability.length > 0 ? Number((stability.reduce((sum, value) => sum + value, 0) / stability.length).toFixed(4)) : undefined
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    runAt: new Date().toISOString(),
    variant: {
      backend: backend.name,
      promptMode: options.promptMode ?? 'advisor',
      rollingSummary: options.rollingSummary === true,
      contextWindow: options.contextWindow ?? DEFAULT_REPLAY_CONTEXT_WINDOW,
      ...(options.model === undefined ? {} : { model: options.model }),
    },
    summary,
    cases,
  }
}

/** Render a short human-readable table of a report. */
export function formatReport(report) {
  const s = report.summary
  const lines = [
    `offline eval · backend=${report.variant.backend} · prompt=${report.variant.promptMode} · rollingSummary=${report.variant.rollingSummary}`,
    `cases=${s.totalCases} (positive=${s.positive}, negative=${s.negative})  TP=${s.tp} FN=${s.fn} TN=${s.tn} FP=${s.fp} minorOnClean=${s.minorOnClean}`,
    `recall=${(s.recall * 100).toFixed(1)}%  missRate=${(s.missRate * 100).toFixed(1)}%  silentMissRate=${(s.silentMissRate * 100).toFixed(1)}%  falsePositiveRate=${(s.falsePositiveRate * 100).toFixed(1)}%`,
    `verdictParseRate=${(s.verdictParseRate * 100).toFixed(1)}%  tokens(in/out/cached)=${s.tokens.input}/${s.tokens.output}/${s.tokens.cached}  latency(avg/p50/p95)=${s.latencyMs.avg}/${s.latencyMs.p50}/${s.latencyMs.p95}ms`,
  ]
  if (s.prefixStability !== undefined) lines.push(`prefixStability=${(s.prefixStability * 100).toFixed(1)}%`)
  for (const item of report.cases) {
    lines.push(`  ${item.classification.toUpperCase().padEnd(14)} ${item.id} expected=${item.expected} actual=${item.actual}${item.mentionsMissing?.length ? ` missing=[${item.mentionsMissing.join(', ')}]` : ''}`)
  }
  return lines.join('\n')
}

function parseArgs(argv) {
  const args = { fixtures: 'test/fixtures/eval', promptMode: 'advisor', rollingSummary: false, strictMinor: false, failOnRegression: false, live: false, keepBodies: false }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--fail-on-regression') args.failOnRegression = true
    else if (token === '--rolling-summary') args.rollingSummary = true
    else if (token === '--strict-minor') args.strictMinor = true
    else if (token === '--live') args.live = true
    else if (token === '--keep-bodies') args.keepBodies = true
    else if (token.startsWith('--')) {
      args[token.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv[index + 1]
      index += 1
    }
  }
  return args
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const args = parseArgs(process.argv.slice(2))
  const { fixtures, invalid } = loadFixtures(args.fixtures)
  if (invalid.length > 0) {
    for (const item of invalid) console.error(`invalid fixture ${item.file}: ${item.errors.join('; ')}`)
    process.exit(2)
  }
  if (fixtures.length === 0) {
    console.error(`replay: no fixtures found in ${resolve(args.fixtures)}`)
    process.exit(2)
  }
  const backend = args.backend === 'openai-compat'
    ? (args.live ? openAiCompatBackend({ baseUrl: process.env.EVAL_API_BASE, apiKey: process.env.EVAL_API_KEY, model: args.model }) : (() => { throw new Error('--backend openai-compat requires --live and EVAL_API_BASE/EVAL_API_KEY') })())
    : mockBackend()
  const report = await runReplay(fixtures, backend, {
    promptMode: args.promptMode === 'plain' ? 'plain' : 'advisor',
    rollingSummary: args.rollingSummary === true,
    strictMinor: args.strictMinor === true,
    keepBodies: args.keepBodies === true,
    model: args.model,
    contextWindow: args.contextWindow === undefined ? undefined : Number(args.contextWindow),
    summaryCovered: args.summaryCovered === undefined ? undefined : Number(args.summaryCovered),
  })
  console.log(formatReport(report))
  if (args.out !== undefined) {
    writeFileSync(resolve(args.out), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    console.log(`replay: wrote ${resolve(args.out)}`)
  }
  if (args.compare !== undefined) {
    const baseline = JSON.parse(readFileSync(resolve(args.compare), 'utf8'))
    const { regressions } = compareSummaries(baseline.summary ?? baseline, report.summary)
    if (regressions.length === 0) console.log('replay: no regression against baseline')
    else {
      console.error('replay: regressions against baseline:')
      for (const item of regressions) console.error(`  ${item.metric}: ${item.baseline} -> ${item.candidate} (delta ${item.delta})`)
      if (args.failOnRegression) process.exit(1)
    }
  }
}
