/*
 * Advisor mode — transcript rendering, token estimation and budgeted fitting.
 *
 * Turns the main model's message log into labelled entries, keeps optional
 * images, and fits everything into the advisor's context window without losing
 * user requirements. Pure functions; no Cordis or filesystem access.
 *
 * @module dsh-advisor-mode/transcript
 */

import { clip, deepFreeze } from './shared.js'

/** At most this many recent images are forwarded to a vision-capable advisor. */
export const MAX_FORWARDED_IMAGES = 4
/**
 * Fraction of the transcript budget a trimming review aims for.
 *
 * Folding exactly down to the budget means the very next review — one message
 * longer — folds another entry and moves the message prefix again, so the
 * provider cache misses round after round. Releasing a fifth of the budget on
 * each trim keeps several consecutive reviews on the same prefix.
 */
export const TRANSCRIPT_TRIM_HEADROOM = 0.8

export function renderContent(content, calls, imageCounter) {
  const parts = []
  const images = []
  for (const block of content ?? []) {
    if (block === undefined || block === null) continue
    switch (block.type) {
      case 'text':
        parts.push(block.text)
        break
      case 'image':
        if (block.offloaded !== true && block.attachment !== undefined) {
          const idx = ++imageCounter.count
          images.push({ index: idx, attachment: block.attachment })
          parts.push(`[image #${idx} attached]`)
        } else {
          parts.push('[image attached]')
        }
        break
      case 'file':
        parts.push(`[file: ${block.attachment?.name ?? 'attachment'}]`)
        break
      case 'tool-call':
        if (block.name !== undefined) calls?.set(block.id, block.name)
        parts.push(`→ calls ${block.name ?? 'tool'}(${clip(block.arguments ?? '', 1500)})`)
        break
      case 'tool-addition':
      case 'tool-removal':
      case 'reasoning':
        break
      default:
        break
    }
  }
  return { text: parts.join('\n').trim(), images }
}

export function transcriptEntries(messages, options = {}) {
  const toolResultMaxChars = options.toolResultMaxChars ?? 6000
  const calls = new Map()
  const imageCounter = { count: 0 }
  let system
  const entries = []
  for (const message of messages) {
    const { text: body, images } = renderContent(message.content, calls, imageCounter)
    if (message.role === 'system') {
      if (body.length > 0) system = body
      continue
    }
    if (message.role === 'tool') {
      if (body.length > 0) {
        entries.push({
          label: `tool result${calls.has(message.source?.callId) ? ` (${calls.get(message.source.callId)})` : ''}`,
          text: clip(body, toolResultMaxChars),
          images,
          role: 'tool',
          callName: calls.get(message.source?.callId),
        })
      }
      continue
    }
    if (body.length === 0 && images.length === 0) continue
    const isNotice = message.source?.form === 'notice'
    // A runtime notice is not a user requirement: label it as injected runtime
    // output so the advisor never treats the plugin's own nudges as a request.
    const label = isNotice
      ? 'runtime notice'
      : message.role === 'assistant' ? 'main model' : message.role === 'user' ? 'user' : 'developer'
    entries.push({
      label,
      text: clip(body, message.role === 'user' ? 12000 : 8000),
      images,
      role: message.role === 'user' ? 'user' : message.role === 'assistant' ? 'assistant' : 'developer',
      notice: isNotice,
    })
  }
  return { system, entries }
}

/**
 * Estimate the token cost of one string.
 *
 * Two ratios, not one: CJK text is close to one token per character while
 * latin source is near four characters per token, and a single factor over
 * mixed content either overflows the window or throws away half a transcript.
 */
export function estimateTokens(value) {
  const string = typeof value === 'string' ? value : String(value ?? '')
  let wide = 0
  for (let index = 0; index < string.length; index += 1) {
    const code = string.charCodeAt(index)
    if (code > 0x2e7f) wide += 1
  }
  const narrow = string.length - wide
  return Math.ceil(wide / 1.2 + narrow / 3.8)
}

/** Collapse one tool result to a single line: its first non-empty line. */
export function foldEntry(entry) {
  const first = entry.text.split('\n').find(line => line.trim().length > 0) ?? ''
  const text = `${clip(first.trim(), 200)}${entry.text.length > first.length ? ' …' : ''}`
  return {
    ...entry,
    text,
    images: [],
    folded: true,
    // Cached at fold time: the budget loop used to drop it and re-estimate
    // every folded entry on every candidate, which made trimming quadratic in
    // the size of the transcript.
    cost: estimateTokens(`[${entry.label}]\n${text}`),
  }
}

/**
 * Fit the transcript into a token budget without losing what the review is for.
 *
 * Order of sacrifice, cheapest loss first:
 *   1. fold older tool results to one line (they are evidence, not requirements);
 *   2. drop older assistant prose (its conclusions are re-stated in the request);
 *   3. only then elide from the middle, keeping every user message.
 * A user message is never dropped: a mid-task correction is exactly the thing
 * an advisor exists to catch, and it is also the smallest thing in the log.
 */
/**
 * NEXT-13: fit the transcript with a rolling summary replacing the oldest
 * entries.
 *
 * `summary` is `{ text, coveredCount, coveredHash }` produced by `summary.js`
 * for the leading `coveredCount` entries of `entries`. Those entries are
 * replaced by one synthetic `rolling summary` entry; the remaining tail is
 * fitted with the normal fold/elide rules against the reduced budget. When no
 * valid summary is supplied this is exactly `fitTranscript`.
 *
 * @param {string | undefined} system
 * @param {any[]} entries
 * @param {number} tokenBudget
 * @param {string} request
 * @param {{ text: string, coveredCount: number, coveredHash: string } | undefined} summary
 */
export function fitTranscriptWithSummary(system, entries, tokenBudget, request, summary) {
  if (summary === undefined || summary === null || typeof summary.text !== 'string' || summary.text.trim().length === 0) {
    return fitTranscript(system, entries, tokenBudget, request)
  }
  const covered = Math.min(entries.length, Math.max(1, Math.floor(summary.coveredCount)))
  const summaryEntry = {
    label: 'rolling summary',
    text: `[summary of the earlier conversation — entries 1-${covered} were condensed]\n${summary.text}`,
    // Images stay attached to the synthetic entry so a vision-capable trusted
    // advisor still sees the most recent screenshots (within the existing
    // MAX_FORWARDED_IMAGES cap, applied later by the fitter). Restricted
    // routes drop images at the runner boundary as usual.
    images: entries.slice(0, covered).flatMap(entry => entry.images ?? []),
    summaryEntry: true,
  }
  summaryEntry.cost = estimateTokens(`[${summaryEntry.label}]\n${summaryEntry.text}`)
  const tail = entries.slice(covered)
  // Force the fitter to treat the tail as over budget if needed: pass the same
  // budget, the synthetic entry is included in the cost of the list.
  const result = fitTranscript(system, [summaryEntry, ...tail], tokenBudget, request)
  return { ...result, summarized: covered }
}

/**
 * Compute the transcript token budget for one request, exactly as
 * `fitTranscript` does. Exposed so the rolling-summary planner (NEXT-13) and
 * the fitter agree on the number.
 *
 * @param {string | undefined} system
 * @param {number} tokenBudget
 * @param {string} request
 * @returns {number}
 */
export function transcriptBudgetOf(system, tokenBudget, request) {
  const header = 'The conversation between the user and the main coding agent follows.\n\n'
  const systemText = system === undefined ? '' : `[system prompt]\n${clip(system, 12000)}\n\n`
  const footer = `\n\n${request}`
  return Math.max(0, tokenBudget - estimateTokens(header) - estimateTokens(systemText) - estimateTokens(footer))
}

export function fitTranscript(system, entries, tokenBudget, request) {
  const header = 'The conversation between the user and the main coding agent follows.\n\n'
  const renderText = list => list.map(entry => `[${entry.label}]\n${entry.text}`).join('\n\n')
  const collectImages = list => list.flatMap(entry => entry.images ?? []).slice(-MAX_FORWARDED_IMAGES)
  const systemText = system === undefined ? '' : `[system prompt]\n${clip(system, 12000)}\n\n`
  const footer = `\n\n${request}`

  const assemble = list => `${header}${systemText}${renderText(list)}${footer}`

  // Header, system prompt and request are charged exactly once. Only the
  // transcript is folded and elided to fit what is left, so a large diff in
  // `request` cannot silently eat the conversation a second time.
  const transcriptBudget = transcriptBudgetOf(system, tokenBudget, request)
  const separatorCost = estimateTokens('\n\n')
  const costOf = entry => (typeof entry.cost === 'number' ? entry.cost : estimateTokens(`[${entry.label}]\n${entry.text}`))
  const totalCost = list => list.reduce(
    (sum, entry, index) => sum + costOf(entry) + (index === 0 ? 0 : separatorCost),
    0,
  )

  // Measure each entry once: folding and eliding then stay linear instead of
  // re-scanning the whole transcript on every candidate.
  const costed = entries.map(entry => (typeof entry.cost === 'number'
    ? entry
    : { ...entry, cost: estimateTokens(`[${entry.label}]\n${entry.text}`) }))

  if (totalCost(costed) <= transcriptBudget) {
    return { body: assemble(costed), omitted: 0, folded: 0, images: collectImages(costed) }
  }

  // Once trimming is unavoidable, aim below the budget instead of at it: the
  // next review only has to stay under the budget to keep the prefix stable,
  // and that is several messages of headroom at 80%.
  const trimTarget = Math.floor(transcriptBudget * TRANSCRIPT_TRIM_HEADROOM)

  // Pass 1: fold tool results, oldest first, until it fits. The running total
  // is maintained incrementally; re-summing the whole list per candidate made
  // this loop quadratic on a long transcript.
  const working = [...costed]
  let used = totalCost(working)
  let folded = 0
  for (let index = 0; index < working.length; index += 1) {
    if (working[index].role !== 'tool' || working[index].folded === true) continue
    const before = costOf(working[index])
    working[index] = foldEntry(working[index])
    used += costOf(working[index]) - before
    folded += 1
    if (used <= trimTarget) {
      return { body: assemble(working), omitted: 0, folded, images: collectImages(working) }
    }
  }

  // Pass 2: drop older assistant prose, keeping the newest one intact.
  const assistantIndexes = working
    .map((entry, index) => (entry.role === 'assistant' ? index : -1))
    .filter(index => index >= 0)
    .slice(0, -1)
  const dropped = new Set()
  for (const index of assistantIndexes) {
    dropped.add(index)
    // Dropping an entry removes its own cost and one separator: the list has
    // one entry and one separator fewer, wherever the entry sat.
    used -= costOf(working[index]) + separatorCost
    if (used <= trimTarget) break
  }
  const kept = working.filter((_, at) => !dropped.has(at))

  // Pass 3: keep every user message, the oldest turns and — always — the
  // newest ones; only the middle is elided. Anchoring the tail is what makes
  // the review cover the work in progress rather than its opening moves.
  const pinned = new Set()
  kept.forEach((entry, index) => {
    // The synthetic rolling-summary entry (NEXT-13) represents the opening
    // requirements as well as the covered history: like a user message it is
    // never dropped by the passage-3 fallback.
    if ((entry.role === 'user' && entry.notice !== true) || entry.summaryEntry === true) pinned.add(index)
  })

  const chosen = new Set(pinned)
  const overBudget = () => totalCost(kept.filter((_, at) => chosen.has(at))) > transcriptBudget

  // Newest first: the tail is what the review is about.
  const tailWanted = []
  for (let index = kept.length - 1; index >= 0; index -= 1) {
    if (chosen.has(index)) continue
    tailWanted.push(index)
  }
  for (const index of tailWanted) {
    chosen.add(index)
    if (overBudget()) {
      chosen.delete(index)
      break
    }
  }

  // Then the opening turns, as room allows.
  for (let index = 0; index < kept.length; index += 1) {
    if (chosen.has(index)) continue
    chosen.add(index)
    if (overBudget()) {
      chosen.delete(index)
      break
    }
  }

  const finalList = kept.filter((_, at) => chosen.has(at))
  const omitted = dropped.size + Math.max(0, kept.length - finalList.length)

  const bodyList = []
  let previousKept = -1
  for (let index = 0; index < kept.length; index += 1) {
    if (!chosen.has(index)) continue
    // Announce each elision where it happened, with that gap's own count, and
    // never between two kept turns.
    const gap = index - previousKept - 1
    if (gap > 0) {
      bodyList.push({ label: '…', text: `[${gap} message(s) omitted to fit the advisor context window]`, images: [] })
    }
    bodyList.push(kept[index])
    previousKept = index
  }
  const tailGap = previousKept >= 0 ? kept.length - 1 - previousKept : 0
  if (tailGap > 0) {
    bodyList.push({ label: '…', text: `[${tailGap} message(s) omitted to fit the advisor context window]`, images: [] })
  }
  // Assistant prose dropped wholesale in pass 2 is not part of a kept gap.
  if (dropped.size > 0) {
    bodyList.unshift({ label: '…', text: `[${dropped.size} earlier assistant message(s) dropped]`, images: [] })
  }
  if (bodyList.length === 0) bodyList.push(...kept)

  let body = assemble(bodyList)
  // The request is the one part the advisor must not lose, so clipping is
  // applied to the transcript only, never to the footer.
  while (totalCost(bodyList) > transcriptBudget && bodyList.length > 1) {
    // Drop the oldest non-pinned entry, never the newest one. Runtime notices
    // go first: they are the least useful evidence once a newer check landed.
    const noticeAt = bodyList.findIndex((entry, at) => at > 0 && entry.label !== '…' && entry.notice === true)
    const dropAt = noticeAt >= 0
      ? noticeAt
      : bodyList.findIndex((entry, at) => at > 0 && entry.label !== '…' && entry.role !== 'user')
    if (dropAt < 0) break
    bodyList.splice(dropAt, 1)
    body = assemble(bodyList)
  }
  if (totalCost(bodyList) > transcriptBudget) {
    // Last resort: entry granularity is exhausted, so clip the rendered text.
    body = `${header}${systemText}${clip(renderText(bodyList), Math.max(1_200, transcriptBudget * 3))}${footer}`
  }

  return { body, omitted, folded, images: collectImages(bodyList) }
}
