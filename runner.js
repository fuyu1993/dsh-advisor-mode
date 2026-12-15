/*
 * Advisor mode — the review runner.
 *
 * Owns the per-task in-flight call registry (so a user message or a Dock click
 * can interrupt the current review), the route metadata cache, the model call
 * with streaming progress, and `executeReview` which turns the live session
 * into one redacted, budgeted advisor request and settles the task's counters
 * only on a real verdict.
 *
 * @module dsh-advisor-mode/runner
 */

import {
  recordAdvisorUsage,
  routeLabel,
  setLiveStatus,
  setTaskBudget,
  setTaskReviews,
  setTaskUsage,
} from './state.js'
import {
  MAX_CONSECUTIVE_FAILURES,
  clip,
  routeIdentity,
  selectionForKind,
} from './shared.js'
import { collectRepositoryEvidence } from './git.js'
import { fitTranscript, transcriptEntries } from './transcript.js'
import {
  VERDICT_FORMAT_REQUEST,
  formatRepoRulesBlock,
  isNoConcerns,
  readRepoRules,
  redactSecrets,
} from './prompts.js'
import {
  adoptionSummary,
  observeToolCall,
  parseAdvisorReply,
  pendingBlockerChecks,
  recordSuggestedChecks,
} from './verdict.js'
import {
  detectChangeFocus,
  extractVerificationCard,
  formatChangeFocusBlock,
  formatVerificationCard,
} from './signals.js'
import {
  REQUIREMENTS_EXTRACT_REQUEST,
  formatRequirementsBlock,
  mergeAdvisorRequirements,
  parseRequirementsPayload,
  requirementsSnapshot,
} from './requirements.js'

/** How long one resolved route's metadata stays reusable. */
const ROUTE_INFO_TTL_MS = 60_000
/** A Host that cannot describe a route quickly must not delay the review. */
const ROUTE_INFO_TIMEOUT_MS = 2_000
const ROUTE_INFO_CACHE_LIMIT = 32
/** Working trees whose last-reviewed snapshot one task may remember. */
const MAX_TRACKED_REVIEW_SNAPSHOTS = 16

/**
 * Build the review runner for one preset instance.
 *
 * @param deps - `{ ctx, stateOf, rootIdOf, effectiveFor, timeoutSeconds, adviceMaxChars, toolResultMaxChars }`.
 * @returns `{ describeRoute, runAdvisor, executeReview, trackActiveCall, interruptActiveCalls, hasActiveCall }`.
 */
export function createAdvisorRunner(deps) {
  const {
    ctx, stateOf, rootIdOf, effectiveFor,
    timeoutSeconds, adviceMaxChars, toolResultMaxChars,
    diffBudgetChars, ignoreGlobs, reasoningEffortByKind, maxInputTokensPerCall, maxTaskTokens,
    repoRules, structuredVerdict, autoVerificationCard, autoFocusByChangeType,
    anchorRequirements, setTaskRequirements, persistHistory, saveSessionHistory,
  } = deps

  /** Active in-flight advisor calls per root task, so a new user message can interrupt them. */
  const activeCalls = new Map()

  function trackActiveCall(rootId, entry) {
    let set = activeCalls.get(rootId)
    if (set === undefined) {
      set = new Set()
      activeCalls.set(rootId, set)
    }
    set.add(entry)
    return () => {
      set.delete(entry)
      if (set.size === 0) activeCalls.delete(rootId)
    }
  }

  /**
   * Abort every in-flight review of one task.
   *
   * `reason` distinguishes a new user message (the normal turn interruption)
   * from an explicit Dock cancel, so the live banner and the model-facing text
   * can tell them apart.
   * @returns whether anything was actually aborted.
   */
  function interruptActiveCalls(rootId, reason = 'user_message') {
    const set = activeCalls.get(rootId)
    if (set === undefined) return false
    let aborted = false
    for (const entry of set) {
      try {
        entry.interruptByUser(reason)
        aborted = true
      } catch {
        // Ignore individual abort errors.
      }
    }
    return aborted
  }

  function hasActiveCall(rootId) {
    return (activeCalls.get(rootId)?.size ?? 0) > 0
  }

/**
 * Resolve one route's metadata, cached and time-bounded.
 *
 * Every review asks the same question about the same route, and the answer
 * (context window, input modalities, efforts) does not change mid-task. The
 * cache keeps the Host round-trip off the review's critical path; the timeout
 * keeps a slow Host from delaying an otherwise ready review, because the only
 * consumer needs the context window and has a conservative fallback.
 */
const routeInfoCache = new Map()

async function describeRoute(selection, signal, options = {}) {
  const llm = ctx.get('llm')
  if (llm === undefined) throw new Error('The llm service is not available in this Host.')
  // Cache per task, not globally: a different conversation may run under a
  // changed provider configuration, and only a repeat within the same task is
  // guaranteed to ask the same question. Without a key the Host is asked
  // directly — the selector just changed the route on purpose.
  const key = options.cacheKey === undefined
    ? undefined
    : `${options.cacheKey}\u0000${selection.provider}\u0000${selection.model}`
  const cached = key === undefined ? undefined : routeInfoCache.get(key)
  if (cached !== undefined && Date.now() - cached.at < ROUTE_INFO_TTL_MS) return cached.info
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  let timer
  let info
  try {
    const resolve = () => llm.resolveModelInfo(selection.provider, selection.model, controller.signal)
    if (options.timeoutMs === undefined) {
      // A caller that needs the answer to act (the selector validating an
      // effort) waits for the Host rather than giving up on a slow one.
      info = await resolve()
    } else {
      info = await Promise.race([
        resolve(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            // Stop the Host work too: a timed-out resolve has no reader left.
            // The timer is deliberately ref'd: an unref'd one would never fire
            // in a quiet Host, and the review would wait forever.
            controller.abort()
            reject(new Error(`describing ${routeLabel(selection.provider, selection.model)} timed out`))
          }, options.timeoutMs)
        }),
      ])
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
  if (info !== undefined && info !== null && key !== undefined) {
    routeInfoCache.delete(key)
    routeInfoCache.set(key, { info, at: Date.now() })
    while (routeInfoCache.size > ROUTE_INFO_CACHE_LIMIT) {
      const oldest = routeInfoCache.keys().next().value
      if (oldest === undefined) break
      routeInfoCache.delete(oldest)
    }
  }
  return info
}

// ---------------------------------------------------------------------------
// Model call + live status tracking
// ---------------------------------------------------------------------------

async function runAdvisor(selection, system, body, images, signal, rootId, onProgress) {
  const llm = ctx.get('llm')
  if (llm === undefined) throw new Error('The llm service is not available in this Host.')

  const controller = new AbortController()
  let timedOut = false
  let interruptedByUser = false
  let interruptReason
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutSeconds * 1000)
  const abort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  const untrack = rootId === undefined ? () => {} : trackActiveCall(rootId, {
    interruptByUser: (reason) => {
      interruptedByUser = true
      if (reason === 'user_cancel' && interruptReason === undefined) interruptReason = 'user_cancel'
      controller.abort()
    },
  })

  // A review that was cancelled before dispatch must not reach the provider.
  if (controller.signal.aborted) {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    untrack()
    return {
      text: '',
      usage: undefined,
      contextWindow: undefined,
      interrupted: true,
      cancelled: interruptReason === 'user_cancel',
      truncated: false,
    }
  }

  let prepared
  try {
    prepared = await llm.prepareCall({
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
    }, controller.signal)
  } catch (error) {
    if (selection.reasoningEffort !== undefined && !controller.signal.aborted) {
      try {
        prepared = await llm.prepareCall({ provider: selection.provider, model: selection.model }, controller.signal)
      } catch (retryError) {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        untrack()
        return { text: '', usage: undefined, contextWindow: undefined, interrupted: interruptedByUser, truncated: false, failure: retryError instanceof Error ? retryError.message : String(retryError) }
      }
    } else {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      untrack()
      return { text: '', usage: undefined, contextWindow: undefined, interrupted: interruptedByUser, truncated: false, failure: error instanceof Error ? error.message : String(error) }
    }
  }

  const acceptsImages = Array.isArray(prepared.inputModalities) && prepared.inputModalities.includes('image')
  const content = [{ type: 'text', text: body }]
  if (acceptsImages && Array.isArray(images) && images.length > 0) {
    for (const item of images) {
      if (item?.attachment !== undefined) {
        content.push({ type: 'image', attachment: item.attachment })
      }
    }
  }

  let answer = ''
  let reasoning = ''
  let usage
  let failure
  let truncated = false
  let lastProgressAt = 0
  let lastPhase
  // A reasoning model can be silent for a minute: report which phase it is in
  // and how much it has produced, at most every 1.5s (or immediately on phase
  // transitions so thinking -> writing shows up right away).
  const reportProgress = (phase) => {
    if (onProgress === undefined) return
    const now = Date.now()
    if (phase === lastPhase && now - lastProgressAt < 1_500) return
    lastPhase = phase
    lastProgressAt = now
    try {
      onProgress({ phase, written: answer.length, reasoning: reasoning.length })
    } catch {
      // Progress is decoration; never fail a call over it.
    }
  }
  try {
    const callConfig = prepared.config ?? {
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
    }
    const stream = prepared.stream({
      ...callConfig,
      system,
      messages: [{ role: 'user', content }],
      signal: controller.signal,
      purpose: 'advisor',
    })
    for await (const chunk of stream) {
      if (chunk.type === 'text-delta') {
        answer += chunk.text
        reportProgress('writing')
      } else if (chunk.type === 'reasoning-delta') {
        reasoning += chunk.text
        reportProgress('thinking')
      } else if (chunk.type === 'usage') {
        usage = chunk.usage
      } else if (chunk.type === 'finish') {
        if (chunk.reason.kind === 'max-tokens') truncated = true
        if (chunk.reason.kind === 'error') failure = chunk.reason.failure?.message ?? 'the advisor model returned an error'
        if (chunk.reason.kind === 'aborted' && timedOut) failure = `the consultation exceeded ${timeoutSeconds}s`
      }
    }
  } catch (error) {
    if (!interruptedByUser) {
      failure = error instanceof Error ? error.message : String(error)
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    untrack()
  }

  return {
    text: answer.trim(),
    usage,
    failure,
    interrupted: interruptedByUser,
    cancelled: interruptReason === 'user_cancel',
    truncated,
    contextWindow: prepared.context?.contextWindow,
  }
}

  /**
   * Record an interruption that happened before the model was called.
   *
   * The review produced no verdict, so nothing is charged and nothing is
   * settled; only the live banner changes, with the reason it changed.
   */
  function finishInterrupted(rootId, baseStatus, selection, round, omitted, reason) {
    const cancelled = reason === 'user_cancel'
    setLiveStatus(rootId, {
      status: cancelled ? 'cancelled' : 'interrupted',
      ...baseStatus,
    })
    return {
      unavailable: false,
      interrupted: true,
      cancelled,
      truncated: false,
      noConcerns: false,
      text: '',
      round,
      omitted,
      usage: undefined,
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
      usedFallback: false,
    }
  }

  /** Earlier blocker checks the main model has not acted on yet (NEXT-2). */
  function pendingBlockersText(state) {
    const pending = pendingBlockerChecks(state.adoption)
    if (pending.length === 0) return ''
    return `\n\n[unexecuted blocker checks from earlier advice — verify whether each was addressed, or explicitly follow up]\n${pending
      .map(check => `- [round ${check.round}] ${check.type}: ${check.target}${check.reason === undefined ? '' : ` (${check.reason})`}`)
      .join('\n')}`
  }

  /**
   * Build transcript + execute one advisor review while updating live Host status.
   *
   * Returns the route that actually answered (`provider` / `model` /
   * `reasoningEffort` / `usedFallback`), so callers report the truth even when
   * the primary route failed over to the backup.
   */
  async function executeReview({ agent, selection, systemPrompt, requestText, kind, step, signal, withEvidence, trigger }) {
    const rootId = rootIdOf(agent)
    const state = stateOf(rootId)
    const round = state.advice.length + 1
    const startedAt = Date.now()
    const effectiveSelection = effectiveFor(agent)
    const fallbackSelection = effectiveSelection.fallback

    // Register the whole review (route info + evidence + model call) before the
    // first await: a Dock cancel or a new user message can then interrupt it
    // even while git is still being probed, and "is a review running?" is true
    // from the moment a caller awaits us.
    const reviewController = new AbortController()
    let reviewInterrupt
    const reviewAbort = () => reviewController.abort()
    if (signal?.aborted) reviewController.abort()
    signal?.addEventListener('abort', reviewAbort, { once: true })
    const untrackReview = rootId === undefined ? () => {} : trackActiveCall(rootId, {
      interruptByUser: (reason) => {
        if (reviewInterrupt === undefined) reviewInterrupt = reason ?? 'user_message'
        reviewController.abort()
      },
    })
    const reviewSignal = reviewController.signal

    const baseStatus = {
      kind,
      provider: selection.provider,
      model: selection.model,
      startedAt,
      round,
      ...(step === undefined ? {} : { step }),
    }
    setLiveStatus(rootId, {
      status: 'running',
      ...baseStatus,
    })

    try {
      // Two independent reads: the route's context window and the ground truth
      // the advisor cannot obtain itself. Running them together keeps a cold
      // route from adding its own latency on top of the git probe; each one
      // degrades on its own (a fallback window, no evidence) instead of failing
      // the review.
      const evidenceCwds = state.dirtyCwds instanceof Set && state.dirtyCwds.size > 0
        ? [...state.dirtyCwds]
        : [agent.session.header.cwd]
      // The trees that actually changed come first; the session cwd is only a
      // fallback for a task whose writes were never observed.
      const evidenceBudget = Math.max(8_000, Math.round(diffBudgetChars / Math.max(1, evidenceCwds.length)))
      // FEAT-6: a tree the task already reviewed successfully sends an
      // incremental diff (only what changed since that snapshot, plus the full
      // diff --stat), so consecutive reviews do not re-pay for the same lines.
      const snapshots = state.reviewedSnapshots instanceof Map ? state.reviewedSnapshots : new Map()
      const [info, evidenceParts] = await Promise.all([
        describeRoute(selection, reviewSignal, { cacheKey: rootId, timeoutMs: ROUTE_INFO_TIMEOUT_MS }).catch(() => undefined),
        withEvidence === true
          ? Promise.all(evidenceCwds.map(cwd =>
              collectRepositoryEvidence(cwd, reviewSignal, {
                charBudget: evidenceBudget,
                ignoreGlobs,
                ...(snapshots.has(cwd) ? { previousSnapshot: snapshots.get(cwd) } : {}),
              }).catch(() => undefined)))
          : Promise.resolve([]),
      ])
      // One section per working tree: the review must be able to tell which
      // tree a change came from when a subagent worked in its own worktree.
      const evidence = evidenceParts
        .filter(part => typeof part === 'object' && part !== null)
        .map(part => part.text)
        .join('\n\n') || undefined

      // A cancellation or a new user message may have arrived while the route
      // metadata and the git probe were in flight. Stop here: calling the model
      // now would spend a call for a review nobody is waiting for, and could even
      // fail over to the backup route on behalf of a cancelled review.
      if (reviewInterrupt !== undefined || reviewSignal.aborted) {
        return finishInterrupted(rootId, baseStatus, selection, round, 0, reviewInterrupt)
      }

      const messages = agent.session.deriveMessages()
      const { system, entries } = transcriptEntries(messages, { toolResultMaxChars })
      // NEXT-4: a verification evidence card extracted from the transcript.
      const verificationCard = autoVerificationCard === false ? undefined : extractVerificationCard(messages)
      // NEXT-5: automatic review focus points from the changed paths of the
      // evidence collected for this review.
      const changeFocus = autoFocusByChangeType === false
        ? []
        : detectChangeFocus(evidenceParts.flatMap(part => (Array.isArray(part?.changedPaths) ? part.changedPaths : [])))

      // Long-lived review focus (from UI preferences or preset config): appended
      // to the request instead of rewriting the shared system prompt so provider
      // prefix caching keeps hitting.
      const activeGuidelines = effectiveSelection.reviewGuidelines
      const guidelineLines = typeof activeGuidelines === 'string' && activeGuidelines.length > 0
        ? activeGuidelines.split('\n').map(line => line.trim()).filter(Boolean).map(line => `- ${line}`).join('\n')
        : ''
      const guidelinesBlock = guidelineLines.length === 0
        ? ''
        : `\n\nAdditional review focus set by the user:\n${guidelineLines}`
      // FEAT-8: an opt-in repository rules file is appended as untrusted data,
      // last, so it can never rewrite the framed instructions above it.
      const repoRulesBlock = repoRules === undefined
        ? ''
        : formatRepoRulesBlock(repoRules.relPath, readRepoRules(agent.session?.header?.cwd, repoRules))
      // NEXT-1: the structured-output instructions live at the very end of the
      // request (never in the system prompt), so the cached prefix is untouched.
      const verdictBlock = structuredVerdict === false ? '' : `\n\n${VERDICT_FORMAT_REQUEST}`
      const blockersBlock = kind === 'final' || kind === 'consult' || kind === 'manual'
        ? pendingBlockersText(state)
        : ''
      // NEXT-3: the anchored requirement list travels with every review, and the
      // advisor is asked to derive/update it while the list is empty or stale.
      const wantsRequirements = anchorRequirements !== false && kind !== 'compaction' && kind !== 'risk'
        && (state.requirements === undefined || state.requirements.items.length === 0 || state.requirements.stale === true)
      // A compaction audit carries the anchored list (it compares the summary
      // against it) but never asks for a re-extraction.
      const requirementsBlock = (anchorRequirements === false ? '' : formatRequirementsBlock(state.requirements))
        + (wantsRequirements ? `\n\n${REQUIREMENTS_EXTRACT_REQUEST}` : '')
      const focusBlock = formatChangeFocusBlock(changeFocus)
      const verificationBlock = formatVerificationCard(verificationCard)
      const fullRequest = `${requestText}${guidelinesBlock}${requirementsBlock}${blockersBlock}${focusBlock}${repoRulesBlock}${evidence === undefined ? '' : `\n\n${evidence}`}${verificationBlock}${verdictBlock}`

      // The phase-specific effort (FEAT-5) is resolved against the route's own
      // effort list; an unsupported value degrades to the base selection.
      const routeSelection = selectionForKind(selection, kind, reasoningEffortByKind, info)

      /** Fit + redact one request for a given context window. */
      const buildRequest = (contextWindow) => {
        const windowBudget = Math.max(8_000, Math.floor((contextWindow - 8_000) * 0.72))
        const capBudget = typeof maxInputTokensPerCall === 'number' ? maxInputTokensPerCall : Infinity
        const inputBudget = Math.min(windowBudget, capBudget)
        const fitted = fitTranscript(system, entries, inputBudget, fullRequest)
        // Last line of defence, and the only one that has to be complete:
        // everything the advisor receives — transcript, tool output, diff,
        // excerpted files and the caller's own request — passes through here,
        // so one pass over the assembled body covers them all.
        return { body: redactSecrets(fitted.body), images: fitted.images, omitted: fitted.omitted }
      }

      let usedFallback = false
      let callSelection = routeSelection
      let callInfo = info
      let request = buildRequest(info?.context?.contextWindow ?? 128_000)

      /** Switch the in-flight call to the backup route (once per review). */
      const switchToFallback = async () => {
        const backupInfo = await describeRoute(fallbackSelection, reviewSignal, { cacheKey: rootId, timeoutMs: ROUTE_INFO_TIMEOUT_MS }).catch(() => undefined)
        const backupSelection = selectionForKind(fallbackSelection, kind, reasoningEffortByKind, backupInfo)
        const backupWindow = backupInfo?.context?.contextWindow ?? 128_000
        const primaryWindow = callInfo?.context?.contextWindow ?? 128_000
        // Re-fit only when the backup window is smaller: a larger one keeps the
        // primary's body so the cached prefix still matches.
        if (backupWindow < primaryWindow) request = buildRequest(backupWindow)
        usedFallback = true
        callSelection = backupSelection
        callInfo = backupInfo
      }

      if (fallbackSelection !== undefined && state.useFallbackForTurn === true
        && routeIdentity(selectionForKind(fallbackSelection, kind, reasoningEffortByKind, info))
          !== routeIdentity(routeSelection)) {
        await switchToFallback()
        setLiveStatus(rootId, {
          status: 'running',
          ...baseStatus,
          provider: callSelection.provider,
          model: callSelection.model,
          fallback: true,
        })
      }

      let startedCall = Date.now()
      const onProgress = (progress) => {
        setLiveStatus(rootId, {
          status: 'running',
          ...baseStatus,
          provider: callSelection.provider,
          model: callSelection.model,
          ...(usedFallback ? { fallback: true } : {}),
          phase: progress.phase,
          progress: progress.written,
          ...(progress.reasoning > 0 ? { reasoning: progress.reasoning } : {}),
        })
      }
      let result = await runAdvisor(callSelection, systemPrompt, request.body, request.images, reviewSignal, rootId, onProgress)

      // Fallback (FEAT-3): a transport failure or timeout with no text on the
      // primary route is retried once on the configured backup route. Never on
      // a user interruption, never when the backup is the same route.
      // Failover compares the effective routes (after the phase effort is
      // applied), so a backup that would resolve to the same call is skipped.
      const routesDiffer = fallbackSelection !== undefined
        && routeIdentity(selectionForKind(fallbackSelection, kind, reasoningEffortByKind, info))
          !== routeIdentity(routeSelection)
      if (result.failure !== undefined && result.text.length === 0 && !result.interrupted
        && !usedFallback && routesDiffer && reviewInterrupt === undefined && !reviewSignal.aborted) {
        state.primaryFailures = (state.primaryFailures ?? 0) + 1
        if (state.primaryFailures >= MAX_CONSECUTIVE_FAILURES) state.useFallbackForTurn = true
        recordAdvisorUsage(state.usage, {
          kind,
          usage: result.usage,
          durationMs: Date.now() - startedCall,
          truncated: result.truncated,
          unavailable: true,
        })
        setTaskUsage(rootId, state.usage)
        await switchToFallback()
        setLiveStatus(rootId, {
          status: 'running',
          ...baseStatus,
          provider: callSelection.provider,
          model: callSelection.model,
          fallback: true,
          summary: clip(String(result.failure), 120),
        })
        startedCall = Date.now()
        result = await runAdvisor(callSelection, systemPrompt, request.body, request.images, reviewSignal, rootId, onProgress)
      }
      const durationMs = Date.now() - startedCall

      const finalStatus = {
        ...baseStatus,
        provider: callSelection.provider,
        model: callSelection.model,
        ...(usedFallback ? { fallback: true } : {}),
      }
      const routeFields = {
        provider: callSelection.provider,
        model: callSelection.model,
        ...(callSelection.reasoningEffort === undefined ? {} : { reasoningEffort: callSelection.reasoningEffort }),
        usedFallback,
      }

      recordAdvisorUsage(state.usage, {
        kind,
        usage: result.usage,
        durationMs,
        truncated: result.truncated,
        unavailable: result.failure !== undefined && result.text.length === 0,
      })
      // Share the ledger with the Host UI: numbers only, never transcript text.
      setTaskUsage(rootId, state.usage)
      // Task-level token budget (FEAT-4): once the ledger crosses the cap,
      // automatic reviews pause and explicit consultations are refused; the
      // pause is published so the selector can say why.
      if (typeof maxTaskTokens === 'number') {
        const spent = (state.usage.input ?? 0) + (state.usage.output ?? 0)
        const paused = spent >= maxTaskTokens
        if (paused !== state.budgetPaused) {
          state.budgetPaused = paused
          setTaskBudget(rootId, { paused, spent, limit: maxTaskTokens })
        }
      }

      if (result.interrupted || reviewInterrupt !== undefined || reviewSignal.aborted) {
        // The user sent a message or cancelled the consultation: nothing was
        // reviewed, so the workspace stays unreviewed and no counter is
        // settled. A Dock cancel says so explicitly instead of pretending the
        // turn was interrupted.
        return {
          ...finishInterrupted(rootId, finalStatus, callSelection, round, request.omitted,
            reviewInterrupt ?? (result.cancelled === true ? 'user_cancel' : 'user_message')),
          usage: result.usage,
          ...routeFields,
        }
      }

      if (result.failure !== undefined && result.text.length === 0) {
        // A transport failure or timeout produced no verdict: it must not spend
        // the task's consultation quota nor make an unreviewed change look
        // reviewed. The streak stops the runtime from retrying every step.
        state.lastUnavailable = true
        state.consecutiveFailures += 1
        setLiveStatus(rootId, {
          status: 'unavailable',
          ...finalStatus,
          summary: result.failure,
        })
        return {
          unavailable: true,
          interrupted: false,
          truncated: false,
          failure: result.failure,
          text: '',
          round,
          omitted: request.omitted,
          usage: result.usage,
          ...routeFields,
        }
      }

      // FEAT-6: remember what this review actually saw, so the next review of
      // the same tree can send only the delta. Snapshots are committed only on a
      // real verdict: an interrupted or failed review saw nothing to remember.
      if (state.reviewedSnapshots instanceof Map) {
        evidenceCwds.forEach((cwd, index) => {
          const part = evidenceParts[index]
          if (part !== undefined && part !== null && part.snapshot !== undefined) {
            state.reviewedSnapshots.set(cwd, part.snapshot)
            while (state.reviewedSnapshots.size > MAX_TRACKED_REVIEW_SNAPSHOTS) {
              const oldest = state.reviewedSnapshots.keys().next().value
              if (oldest === undefined) break
              state.reviewedSnapshots.delete(oldest)
            }
          }
        })
      }

      state.lastUnavailable = false
      state.consecutiveFailures = 0
      state.consultations += 1
      state.dirty = false
      // The review looked at every tree that was dirty; a later write re-adds
      // its own cwd through `markChanged`.
      if (state.dirtyCwds instanceof Set) state.dirtyCwds.clear()
      state.nudgedDirty = false
      state.nudges = 0
      // The review has just looked at the accumulated drift: whatever triggered
      // it (weighted steps, a failure streak, or an explicit consult) is settled.
      state.errorStreak = 0
      state.stepsSinceReview = 0
      state.stepsSinceEndCheck = 0

      // NEXT-1: parse the trailing machine-readable blocks out of the reply.
      // `parsed.verdict` degrades to plain-text behaviour when absent/malformed.
      const parsed = result.truncated
        ? { cleanText: result.text, verdict: { parsed: false, severity: 'major', checks: [] }, requirements: undefined }
        : parseAdvisorReply(result.text, round)
      const verdict = parsed.verdict
      const cleanText = parsed.cleanText.length > 0 || result.text.length === 0 ? parsed.cleanText : result.text

      // NEXT-3: an advisor-derived requirements list is merged into the task's
      // anchored list (user-pinned items are preserved); the stale flag clears.
      if (anchorRequirements !== false && kind !== 'compaction' && parsed.requirements !== undefined) {
        const incoming = parseRequirementsPayload(parsed.requirements)
        if (incoming !== undefined && incoming.length > 0) {
          if (state.requirements === undefined) state.requirements = { items: [], stale: false, version: 0, updatedAt: 0 }
          mergeAdvisorRequirements(state.requirements, incoming)
          state.requirements.stale = false
          setTaskRequirements(rootId, requirementsSnapshot(state.requirements))
        }
      }
      const noConcerns = kind !== 'consult' && !result.truncated
        && (isNoConcerns(cleanText) || (verdict.parsed && verdict.severity === 'none' && cleanText.length === 0))

      // NEXT-2: remember the concrete checks so later tool calls can be matched
      // against them, and clear the ones this review already settled.
      if (state.adoption === undefined) state.adoption = { checks: [] }
      if (!noConcerns && verdict.checks.length > 0) {
        recordSuggestedChecks(state.adoption, verdict.checks, round, verdict.severity)
      }
      if (verdict.severity === 'blocker') state.unresolvedBlockerRound = round
      else if (!noConcerns && state.unresolvedBlockerRound === round) state.unresolvedBlockerRound = undefined
      else if (noConcerns || (verdict.parsed && verdict.severity !== 'blocker')) {
        // A later clean review clears the outstanding blocker flag.
        state.unresolvedBlockerRound = undefined
      }

      state.reviewStats.reviews += 1
      if (noConcerns) state.reviewStats.noConcerns += 1
      else state.reviewStats.advised += 1
      if (!noConcerns) {
        if (verdict.severity === 'blocker') state.reviewStats.blockers = (state.reviewStats.blockers ?? 0) + 1
        else if (verdict.severity === 'major') state.reviewStats.majors = (state.reviewStats.majors ?? 0) + 1
        else if (verdict.severity === 'minor') state.reviewStats.minors = (state.reviewStats.minors ?? 0) + 1
      }
      // FEAT-7: keep an expandable history entry per review (in memory, last 20).
      const summaryLine = cleanText.split('\n').find(line => line.trim().length > 0) ?? ''
      const historyEntry = {
        round,
        kind,
        ...(trigger === undefined ? {} : { trigger }),
        severity: noConcerns ? 'none' : verdict.severity,
        ...(verdict.parsed ? { parsed: true } : {}),
        noConcerns,
        summary: clip(noConcerns ? 'NO_CONCERNS' : (summaryLine.trim() || clip(cleanText, 160)), 160),
        body: noConcerns ? '' : clip(cleanText, 4000),
        ...(verdict.checks.length === 0 ? {} : { checks: verdict.checks }),
        provider: callSelection.provider,
        model: callSelection.model,
        ...(usedFallback ? { usedFallback: true } : {}),
        ...(result.usage?.inputTokens === undefined ? {} : { inputTokens: result.usage.inputTokens }),
        ...(result.usage?.outputTokens === undefined ? {} : { outputTokens: result.usage.outputTokens }),
        durationMs,
        ...(result.truncated ? { truncated: true } : {}),
        at: Date.now(),
      }
      state.reviewRecent.push(historyEntry)
      while (state.reviewRecent.length > 20) state.reviewRecent.shift()
      setTaskReviews(rootId, {
        ...state.reviewStats,
        adoption: adoptionSummary(state.adoption),
        recent: state.reviewRecent,
      })
      // FEAT-7: keep a lightweight durable copy of the task's history so a
      // Host restart does not clear the ledger, statistics or requirements.
      if (persistHistory !== false && typeof saveSessionHistory === 'function') {
        try {
          saveSessionHistory(rootId, {
            usage: state.usage,
            reviewStats: state.reviewStats,
            adoption: adoptionSummary(state.adoption),
            recent: state.reviewRecent,
            requirements: requirementsSnapshot(state.requirements),
          })
        } catch {
          // Persistence is best effort: a failed write must not fail a review.
        }
      }
      if (noConcerns) {
        setLiveStatus(rootId, {
          status: 'no_concerns',
          ...finalStatus,
        })
      } else {
        const clipped = clip(cleanText.length === 0 ? '(the advisor returned an empty answer)' : cleanText, adviceMaxChars)
        if (cleanText.length > 0) {
          state.advice.push({ round, text: clip(cleanText, 2000) })
        }
        setLiveStatus(rootId, {
          status: 'advice',
          ...finalStatus,
          ...(result.truncated ? { truncated: true } : {}),
          severity: verdict.severity,
          summary: clip(clipped.split('\n').find(l => l.trim().length > 0) ?? '', 120),
        })
      }

      return {
        unavailable: false,
        interrupted: false,
        truncated: result.truncated,
        noConcerns,
        text: cleanText,
        failure: result.failure,
        round,
        omitted: request.omitted,
        usage: result.usage,
        verdict,
        severity: noConcerns ? 'none' : verdict.severity,
        cleanText,
        durationMs,
        ...(changeFocus.length === 0 ? {} : { changeFocus }),
        ...(verificationCard === undefined || verificationCard.latest.length === 0 ? {} : { verification: verificationCard }),
        ...(kind === 'compaction' ? { compactionAudit: true } : {}),
        ...routeFields,
      }
    } finally {
      untrackReview()
      signal?.removeEventListener('abort', reviewAbort)
    }
  }
  return { describeRoute, runAdvisor, executeReview, trackActiveCall, interruptActiveCalls, hasActiveCall }
}
