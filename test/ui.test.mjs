import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-ui-test-'))

const { apply } = await import('../ui.js')
const { setLiveStatus, setRuntimeDefaults, setTaskReviews, setTaskUsage } = await import('../state.js')

const routes = new Map()
const sessions = new Map()
sessions.set('session-blank', { header: { id: 'session-blank', agentPreset: 'advisor' }, snapshotEvents: () => [] })
sessions.set('session-active', {
  header: { id: 'session-active', agentPreset: 'advisor' },
  snapshotEvents: () => [
    { type: 'session/created', data: {} },
    { type: 'model/selection', data: { provider: 'mock', model: 'reviewer' } },
    { type: 'user/message', data: { id: 'u1' } },
  ],
})
sessions.set('session-b', { header: { id: 'session-b', agentPreset: 'standard' }, snapshotEvents: () => [] })
sessions.set('session-switched', {
  header: { id: 'session-switched', agentPreset: 'standard' },
  snapshotEvents: () => [
    { type: 'session/created', data: {} },
    { type: 'agent-preset/selected', data: { agentPreset: 'advisor' } },
  ],
})
sessions.set('session-sub', {
  header: { id: 'session-sub', agentPreset: 'advisor', parentSession: 'session-active' },
  snapshotEvents: () => [],
})
sessions.set('session-history', {
  header: { id: 'session-history', agentPreset: 'standard' },
  snapshotEvents: () => [
    { type: 'agent-preset/selected', data: { agentPreset: 'advisor' } },
    { type: 'model/selection', data: { provider: 'mock', model: 'first' } },
    { type: 'user/message', data: { id: 'u1' } },
    { type: 'agent-preset/selected', data: { agentPreset: 'standard' } },
    { type: 'model/selection', data: { provider: 'mock', model: 'latest' } },
  ],
})

const ctx = {
  effect(fn) { fn(); return () => {} },
  get(name) {
    if (name === 'webServer') return { register: (route) => { routes.set(route.path, route); return () => {} } }
    if (name === 'sessions') return { get: (id) => sessions.get(id) }
    if (name === 'llm') {
      return {
        listProviders: () => [{ id: 'mock', name: 'Mock' }],
        listModels: async () => [
          { id: 'reviewer', name: 'Reviewer', inputModalities: ['text', 'image'] },
          { id: 'fast', name: 'Fast' },
        ],
        resolveModelInfo: async (provider, model) => ({
          provider,
          id: model,
          name: model,
          context: { contextWindow: 32000 },
          inputModalities: model === 'reviewer' ? ['text', 'image'] : ['text'],
          reasoning: { efforts: [{ id: 'low' }, { id: 'high' }], defaultEffort: 'high' },
        }),
      }
    }
    return undefined
  },
}

apply(ctx)
assert.ok(routes.has('/api/advisor-mode/state'))
assert.ok(routes.has('/api/advisor-mode/select'))

function request({ method = 'GET', url = '/', origin = 'http://127.0.0.1:51946', contentType = 'application/json', body, remote = '127.0.0.1' }) {
  return {
    method,
    url,
    headers: { origin, host: '127.0.0.1:51946', ...(contentType === undefined ? {} : { 'content-type': contentType }) },
    socket: { remoteAddress: remote },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(body)
    },
  }
}

function response() {
  const out = { status: 0, headers: {}, body: '' }
  return {
    out,
    writeHead(status, headers) { out.status = status; out.headers = headers ?? {} },
    end(body) { out.body = body ?? '' },
  }
}

async function call(path, req) {
  const res = response()
  await routes.get(path).handler(req, res)
  return { ...res.out, json: res.out.body === '' ? undefined : JSON.parse(res.out.body) }
}

// 1. State reports active, isBlank, efforts, supportsImages, and live status
setLiveStatus('session-active', { status: 'running', kind: 'periodic', provider: 'mock', model: 'reviewer', startedAt: Date.now() })
const stateBlank = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-blank' }))
assert.equal(stateBlank.status, 200)
assert.equal(stateBlank.json.active, true)
assert.equal(stateBlank.json.isBlank, true)
assert.deepEqual(stateBlank.json.providers[0].models[0].efforts, ['low', 'high'])
assert.equal(stateBlank.json.providers[0].models[0].supportsImages, true)

const stateActive = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active' }))
assert.equal(stateActive.json.active, true)
assert.equal(stateActive.json.isBlank, false)
assert.equal(stateActive.json.live.status, 'running')
assert.equal(stateActive.json.mainModel, 'reviewer')
assert.equal(stateActive.json.mainProvider, 'mock')

const stateB = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-b' }))
assert.equal(stateB.json.active, false)

const stateSwitched = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-switched' }))
assert.equal(stateSwitched.json.active, true)
assert.equal(stateSwitched.json.isBlank, true)

const stateSub = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-sub' }))
assert.equal(stateSub.json.active, false)
assert.equal(stateSub.json.isSubagent, true)

// 1b. The reverse scan takes the newest preset and model selection.
const stateHistory = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-history&providers=0' }))
assert.equal(stateHistory.json.active, false)
assert.equal(stateHistory.json.isBlank, false)
assert.equal(stateHistory.json.mainModel, 'latest')

// SSE /api/advisor-mode/events streams initial and live status updates
const sseChunks = []
let closed = false
const sseRes = {
  writeHead() {},
  write(chunk) { sseChunks.push(chunk) },
  on() {},
}
await routes.get('/api/advisor-mode/events').handler({
  method: 'GET',
  url: '/api/advisor-mode/events?sessionId=session-active',
  headers: {},
  socket: { remoteAddress: '127.0.0.1' },
  on(ev, fn) { if (ev === 'close') setTimeout(() => { if (!closed) fn() }, 30) },
}, sseRes)
setLiveStatus('session-active', { status: 'no_concerns', kind: 'periodic', step: 10, provider: 'mock', model: 'reviewer' })
closed = true
assert.ok(sseChunks.length >= 2)
assert.match(sseChunks[0], /event: live/)
assert.match(sseChunks[1], /no_concerns/)

// 2. Selecting before conversation (blank session) saves as global default
const beforeConv = await call('/api/advisor-mode/select', request({
  method: 'POST',
  url: '/api/advisor-mode/select',
  body: JSON.stringify({
    sessionId: 'session-blank',
    provider: 'mock',
    model: 'reviewer',
    reasoningEffort: 'high',
    intervention: 'proactive',
    reviewEverySteps: 15,
  }),
}))
assert.equal(beforeConv.status, 200)
assert.equal(beforeConv.json.selection.model, 'reviewer')
assert.equal(beforeConv.json.selectionScope, 'global')
assert.equal(beforeConv.json.intervention, 'proactive')
assert.equal(beforeConv.json.reviewEverySteps, 15)

// 3. Selecting during conversation defaults to session scope without clobbering global default
const duringConv = await call('/api/advisor-mode/select', request({
  method: 'POST',
  url: '/api/advisor-mode/select',
  body: JSON.stringify({
    sessionId: 'session-active',
    provider: 'mock',
    model: 'fast',
    reasoningEffort: 'low',
    intervention: 'on_demand',
  }),
}))
assert.equal(duringConv.status, 200)
assert.equal(duringConv.json.selection.model, 'fast')
assert.equal(duringConv.json.selectionScope, 'session')
assert.equal(duringConv.json.intervention, 'on_demand')
assert.equal(duringConv.json.globalSelection.model, 'reviewer')

// Blank session still inherits global default ('reviewer')
const blankAfter = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-blank' }))
assert.equal(blankAfter.json.selection.model, 'reviewer')
assert.equal(blankAfter.json.intervention, 'proactive')

// 4. Setting clear: true in session disables advisor only for that session
const clearedSession = await call('/api/advisor-mode/select', request({
  method: 'POST',
  url: '/api/advisor-mode/select',
  body: JSON.stringify({ sessionId: 'session-active', clear: true }),
}))
assert.equal(clearedSession.status, 200)
assert.equal(clearedSession.json.selection, null)
assert.equal(clearedSession.json.globalSelection.model, 'reviewer')

// 5. alsoSetDefault promotes session choice to global default
const promoted = await call('/api/advisor-mode/select', request({
  method: 'POST',
  url: '/api/advisor-mode/select',
  body: JSON.stringify({
    sessionId: 'session-active',
    provider: 'mock',
    model: 'fast',
    alsoSetDefault: true,
  }),
}))
assert.equal(promoted.status, 200)
assert.equal(promoted.json.globalSelection.model, 'fast')
const saved = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
assert.equal(saved.selection.model, 'fast')

// 5b. Hybrid is a valid intervention mode and persists like the other two.
const hybrid = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', intervention: 'hybrid', reviewEverySteps: 7 }),
}))
assert.equal(hybrid.status, 200)
assert.equal(hybrid.json.intervention, 'hybrid')
assert.equal(hybrid.json.reviewEverySteps, 7)

// 6. Security & validation checks
const badEffort = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ provider: 'mock', model: 'reviewer', reasoningEffort: 'max' }),
}))
assert.equal(badEffort.status, 400)
assert.match(badEffort.json.error, /unknown reasoning effort/)

const badIntervention = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ intervention: 'invalid' }),
}))
assert.equal(badIntervention.status, 400)

const crossOrigin = await call('/api/advisor-mode/select', request({
  method: 'POST',
  origin: 'https://evil.example',
  body: JSON.stringify({ provider: 'mock', model: 'reviewer' }),
}))
assert.equal(crossOrigin.status, 403)

const noOrigin = await call('/api/advisor-mode/select', request({
  method: 'POST',
  origin: undefined,
  body: JSON.stringify({ provider: 'mock', model: 'reviewer' }),
}))
assert.equal(noOrigin.status, 200)

const appOrigin = await call('/api/advisor-mode/select', request({
  method: 'POST',
  origin: 'dsh-app://app',
  body: JSON.stringify({ provider: 'mock', model: 'reviewer' }),
}))
assert.equal(appOrigin.status, 200)

const remote = await call('/api/advisor-mode/select', request({
  method: 'POST',
  remote: '10.0.0.8',
  body: JSON.stringify({ provider: 'mock', model: 'reviewer' }),
}))
assert.equal(remote.status, 403)

const wrongType = await call('/api/advisor-mode/select', request({
  method: 'POST',
  contentType: 'text/plain',
  body: 'nope',
}))
assert.equal(wrongType.status, 415)

// 7. The per-task usage ledger reaches the selector, and a status poll can omit
//    the (expensive) model directory.
setTaskUsage('session-active', {
  calls: 3, input: 1200, output: 300, cached: 100, thinking: 0, durationMs: 4200, unavailable: 0, truncated: 0,
})
const lite = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(lite.status, 200)
assert.equal(lite.json.providers, undefined)
assert.equal(lite.json.usage.calls, 3)
assert.match(lite.json.spend, /3 call/)
const full = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active' }))
assert.ok(Array.isArray(full.json.providers))

// 8. The SSE stream also carries usage updates and preference changes, and a
// write invalidates the cached preference document the state route reads.
const pushChunks = []
const pushRes = {
  writeHead() {},
  write(chunk) { pushChunks.push(chunk) },
  on() {},
}
await routes.get('/api/advisor-mode/events').handler({
  method: 'GET',
  url: '/api/advisor-mode/events?sessionId=session-active',
  headers: {},
  socket: { remoteAddress: '127.0.0.1' },
  on() {},
}, pushRes)
setTaskUsage('session-active', {
  calls: 4, input: 800, output: 100, cached: 0, thinking: 0, durationMs: 900, unavailable: 0, truncated: 0,
})
const interventionWrite = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', intervention: 'proactive' }),
}))
assert.equal(interventionWrite.status, 200)
assert.ok(pushChunks.some(chunk => /event: usage/.test(chunk)), 'usage updates are pushed')
assert.ok(pushChunks.some(chunk => /event: config/.test(chunk)), 'preference changes are pushed')
const afterWrite = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(afterWrite.json.intervention, 'proactive', 'a write invalidates the cached preference document')

// 9. Review history reaches the selector and its live stream.
setTaskReviews('session-active', {
  reviews: 3,
  noConcerns: 2,
  advised: 1,
  recent: [{ round: 2, kind: 'final', summary: 'Check the retry path' }],
})
assert.ok(pushChunks.some(chunk => /event: reviews/.test(chunk)), 'review history is pushed')
const withReviews = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(withReviews.json.reviews.reviews, 3)
// The runtime writes `noConcerns`; the old fixture used `concerns`, which let
// the UI read an undefined field for months. Assert the wire contract itself.
assert.equal(withReviews.json.reviews.noConcerns, 2)
assert.equal(withReviews.json.reviews.concerns, undefined)
assert.equal(withReviews.json.reviews.recent[0].summary, 'Check the retry path')

// 10. A session can fall back to the global default again.
const override = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', provider: 'mock', model: 'fast' }),
}))
assert.equal(override.status, 200)
assert.equal(override.json.selectionScope, 'session')
const reset = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', reset: true }),
}))
assert.equal(reset.status, 200)
assert.equal(reset.json.selectionScope, 'global')
const savedAfterReset = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
assert.equal(savedAfterReset.sessions?.['session-active'], undefined)
const resetState = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(resetState.json.selectionScope, 'global')

// 11. Review rules: a global default is inherited, an explicit empty value
// disables them for one session, and `null` restores inheritance.
const globalRules = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-blank', reviewGuidelines: 'Prefer backward compatibility.' }),
}))
assert.equal(globalRules.status, 200)
assert.equal(globalRules.json.reviewGuidelines, 'Prefer backward compatibility.')
assert.equal(globalRules.json.reviewGuidelinesDisabled, undefined)

const disabledRules = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', reviewGuidelines: '' }),
}))
assert.equal(disabledRules.status, 200)
assert.equal(disabledRules.json.reviewGuidelines, undefined)
assert.equal(disabledRules.json.reviewGuidelinesDisabled, true, 'an explicit empty value turns the rules off here')
const disabledState = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(disabledState.json.reviewGuidelines, undefined)
assert.equal(disabledState.json.reviewGuidelinesDisabled, true)

const inheritedRules = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', reviewGuidelines: null }),
}))
assert.equal(inheritedRules.status, 200)
assert.equal(inheritedRules.json.reviewGuidelines, 'Prefer backward compatibility.')
assert.equal(inheritedRules.json.reviewGuidelinesDisabled, undefined, 'null drops the session override')
const rulesDoc = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
assert.equal(rulesDoc.sessions?.['session-active'], undefined, 'restoring inheritance removes the empty marker')
assert.equal(rulesDoc.reviewGuidelines, 'Prefer backward compatibility.')

// 12. "Also set as default" must not fight the value being promoted: inheriting
// keeps the global rules, while promoting an explicit disable clears both.
const promotedInherit = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', reviewGuidelines: null, alsoSetDefault: true }),
}))
assert.equal(promotedInherit.status, 200)
assert.equal(promotedInherit.json.reviewGuidelines, 'Prefer backward compatibility.')
let promotedDoc = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
assert.equal(promotedDoc.reviewGuidelines, 'Prefer backward compatibility.', 'inheriting must not delete the global rules')

const promotedOff = await call('/api/advisor-mode/select', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', reviewGuidelines: '', alsoSetDefault: true }),
}))
assert.equal(promotedOff.status, 200)
assert.equal(promotedOff.json.reviewGuidelines, undefined)
assert.equal(promotedOff.json.reviewGuidelinesDisabled, undefined, 'promoting a disable must not leave a session tombstone')
assert.equal(promotedOff.json.reviewGuidelinesScope, 'none')
promotedDoc = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'advisor-mode.json'), 'utf8'))
assert.equal(promotedDoc.reviewGuidelines, undefined)
assert.equal(promotedDoc.sessions?.['session-active'], undefined)

// 13. OPT-5: the selector reports the configured per-call timeout (the preset
// publishes it through the shared registry), and falls back to the runtime's own
// default when no preset half is loaded.
const defaultTimeout = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(defaultTimeout.json.timeoutSeconds, 300, 'the built-in default is reported without a preset')
setRuntimeDefaults({ intervention: 'on_demand', reviewEverySteps: 10, timeoutSeconds: 120 })
const configuredTimeout = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(configuredTimeout.json.timeoutSeconds, 120, 'the dock states the preset timeout')
setRuntimeDefaults({ intervention: 'on_demand', reviewEverySteps: 10, timeoutSeconds: 0 })
const invalidTimeout = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(invalidTimeout.json.timeoutSeconds, 300, 'an unusable configured value falls back')


// 14. FEAT-1: the cancel and review routes exist, are loopback-only, require a
// same-origin JSON POST, and delegate to the runtime's control surface.
const { setRuntimeControls } = await import('../state.js')
const controlCalls = []
setRuntimeControls({
  cancelReview: (rootId) => { controlCalls.push(['cancel', rootId]); return { ok: true, status: 200 } },
  triggerManualReview: (rootId, options) => { controlCalls.push(['review', rootId, options]); return { ok: true, status: 202 } },
})
assert.ok(routes.has('/api/advisor-mode/cancel'))
assert.ok(routes.has('/api/advisor-mode/review'))

const noControls = await call('/api/advisor-mode/cancel', request({
  method: 'POST',
  remote: '10.0.0.8',
  body: JSON.stringify({ sessionId: 'session-active' }),
}))
assert.equal(noControls.status, 403, 'cancel is loopback only')

const cancelOk = await call('/api/advisor-mode/cancel', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active' }),
}))
assert.equal(cancelOk.status, 200)
assert.equal(cancelOk.json.cancelled, true)
// A subagent resolves to the root session, so the Dock of either window works.
const cancelSub = await call('/api/advisor-mode/cancel', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-sub' }),
}))
assert.equal(cancelSub.status, 200)
assert.deepEqual(controlCalls.slice(-1)[0], ['cancel', 'session-active'])

const cancelMissing = await call('/api/advisor-mode/cancel', request({
  method: 'POST',
  body: JSON.stringify({}),
}))
assert.equal(cancelMissing.status, 400)

const cancelGet = await call('/api/advisor-mode/cancel', request({ url: '/api/advisor-mode/cancel' }))
assert.equal(cancelGet.status, 405)

const reviewOk = await call('/api/advisor-mode/review', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', question: '  Is the retry sound?  ' }),
}))
assert.equal(reviewOk.status, 202)
assert.equal(reviewOk.json.started, true)
assert.deepEqual(controlCalls.slice(-1)[0], ['review', 'session-active', { question: '  Is the retry sound?  ' }])

const reviewBlank = await call('/api/advisor-mode/review', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-blank' }),
}))
assert.equal(reviewBlank.status, 400, 'a blank conversation cannot be reviewed')

const reviewCrossOrigin = await call('/api/advisor-mode/review', request({
  method: 'POST',
  origin: 'https://evil.example',
  body: JSON.stringify({ sessionId: 'session-active' }),
}))
assert.equal(reviewCrossOrigin.status, 403)

const reviewWrongType = await call('/api/advisor-mode/review', request({
  method: 'POST',
  contentType: 'text/plain',
  body: 'nope',
}))
assert.equal(reviewWrongType.status, 415)

// 15. FEAT-4: the budget pause reaches the selector and its live stream.
const { setTaskBudget } = await import('../state.js')
setTaskBudget('session-active', { paused: true, spent: 5000, limit: 4000 })
const budgetState = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(budgetState.json.budgetPaused, true)
assert.equal(budgetState.json.budget.limit, 4000)

// 16. NEXT-3: user-corrected anchored requirements are saved, pinned as user
// items, broadcast and returned by the state route. Loopback + same-origin JSON
// only, length-capped, and a blank submission never wipes an existing list.
assert.ok(routes.has('/api/advisor-mode/requirements'))
const { getTaskRequirements } = await import('../state.js')
const { loadSessionHistory } = await import('../history.js')
const reqPayload = JSON.stringify({ sessionId: 'session-active', items: [{ text: 'Keep the API backwards compatible.' }, { text: '  ' }, { text: 'Add a retry with backoff.' }] })
const reqSaved = await call('/api/advisor-mode/requirements', request({ method: 'POST', body: reqPayload }))
assert.equal(reqSaved.status, 200)
assert.equal(reqSaved.json.requirements.items.length, 2)
assert.equal(reqSaved.json.requirements.items[0].text, 'Keep the API backwards compatible.')
assert.equal(reqSaved.json.requirements.items[0].source, 'user', 'a panel edit is pinned as user-authored')
assert.equal(reqSaved.json.requirements.stale, false)
// The runtime control is not loaded in this process: the edit is persisted and
// picked up on resume.
const persisted = loadSessionHistory('session-active')
assert.equal(persisted.requirements.items.length, 2)
// The state route serves the persisted list when memory is empty.
const stateReq = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-active&providers=0' }))
assert.equal(stateReq.json.requirements.items[1].text, 'Add a retry with backoff.')
// A blank submission is a no-op, not a wipe.
const reqBlank = await call('/api/advisor-mode/requirements', request({ method: 'POST', body: JSON.stringify({ sessionId: 'session-active', items: ['   ', {}] }) }))
assert.equal(reqBlank.status, 200)
assert.equal(loadSessionHistory('session-active').requirements.items.length, 2, 'invalid items never wipe the saved list')
// Rejections: cross-origin, wrong method, wrong content type, missing session, non-array items.
assert.equal((await call('/api/advisor-mode/requirements', request({ method: 'POST', origin: 'https://evil.example', body: reqPayload }))).status, 403)
assert.equal((await call('/api/advisor-mode/requirements', request({ method: 'GET' }))).status, 405)
assert.equal((await call('/api/advisor-mode/requirements', request({ method: 'POST', contentType: 'text/plain', body: reqPayload }))).status, 415)
assert.equal((await call('/api/advisor-mode/requirements', request({ method: 'POST', body: JSON.stringify({ items: [] }) }))).status, 400)
assert.equal((await call('/api/advisor-mode/requirements', request({ method: 'POST', body: JSON.stringify({ sessionId: 'session-active', items: 'nope' }) }))).status, 400)
assert.equal((await call('/api/advisor-mode/requirements', request({ method: 'POST', remote: '10.0.0.5', body: reqPayload }))).status, 403)
// Length caps: text is clipped to 240 chars, at most 25 items are kept.
const many = await call('/api/advisor-mode/requirements', request({
  method: 'POST',
  body: JSON.stringify({ sessionId: 'session-active', items: Array.from({ length: 40 }, (_, i) => ({ text: `requirement ${i} ${'x'.repeat(200)}` })) }),
}))
if (many.status !== 200) console.error('MANY-DEBUG', many.status, many.body)
assert.equal(many.status, 200)
assert.equal(many.json.requirements.items.length, 25)
assert.ok(many.json.requirements.items[0].text.length <= 240)
void getTaskRequirements

// 17. FEAT-7: after in-memory registries are cleared (a Host restart), the
// state route falls back to the persisted history for usage, reviews and recent.
setTaskUsage('session-persisted', { calls: 4, input: 2000, output: 500, cached: 100, thinking: 0, durationMs: 3000, unavailable: 0, truncated: 0 })
setTaskReviews('session-persisted', {
  reviews: 4, noConcerns: 2, advised: 2, blockers: 1, majors: 1, minors: 0,
  adoption: { total: 3, executed: 2, pending: 1, pendingBlockers: 1, rate: 0.67 },
  recent: [{ round: 3, kind: 'consult', summary: 'Check it', body: 'the full body', severity: 'major', at: 5 }],
})
const { saveSessionHistory } = await import('../history.js')
saveSessionHistory('session-persisted', {
  usage: { calls: 4, input: 2000, output: 500, cached: 100, thinking: 0, durationMs: 3000, unavailable: 0, truncated: 0 },
  reviewStats: { reviews: 4, noConcerns: 2, advised: 2, blockers: 1, majors: 1, minors: 0 },
  adoption: { total: 3, executed: 2, pending: 1, pendingBlockers: 1, rate: 0.67 },
  recent: [{ round: 3, kind: 'consult', summary: 'Check it', body: 'the full body', severity: 'major', at: 5 }],
  requirements: { items: [{ id: 'R1', text: 'Persisted requirement', status: 'open', source: 'advisor', updatedAt: 1 }], stale: true },
})
for (const key of ['task-usage', 'task-reviews', 'task-requirements']) delete globalThis[Symbol.for(`dsh-advisor-mode.${key}`)]
const afterRestart = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-persisted&providers=0' }))
assert.equal(afterRestart.status, 200)
assert.equal(afterRestart.json.usage.calls, 4)
assert.equal(afterRestart.json.reviews.reviews, 4)
assert.equal(afterRestart.json.reviews.adoption.executed, 2)
assert.equal(afterRestart.json.reviews.recent.length, 1)
assert.equal(afterRestart.json.reviews.recent[0].body, undefined, 'the state route never serves a persisted full body')
assert.equal(afterRestart.json.requirements.items[0].text, 'Persisted requirement')
assert.equal(afterRestart.json.requirements.stale, true)

console.log('advisor-mode UI tests passed')
