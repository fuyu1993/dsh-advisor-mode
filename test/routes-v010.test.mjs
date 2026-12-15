import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'advisor-routes-v010-'))

const { apply } = await import('../ui.js')
const { setRuntimeControls, setRuntimeDefaults } = await import('../state.js')
const { saveSessionHistory, clearHistoryCache } = await import('../history.js')

const routes = new Map()
const sessions = new Map()
sessions.set('session-adv', {
  header: { id: 'session-adv', agentPreset: 'advisor', cwd: '/tmp/session-adv' },
  snapshotEvents: () => [
    { type: 'model/selection', data: { provider: 'mock', model: 'main-model' } },
    { type: 'user/message', data: { id: 'u1' } },
  ],
})
sessions.set('session-blank', { header: { id: 'session-blank', agentPreset: 'advisor' }, snapshotEvents: () => [] })

const ctx = {
  effect(fn) { fn(); return () => {} },
  get(name) {
    if (name === 'webServer') return { register: (route) => { routes.set(route.path, route); return () => {} } }
    if (name === 'sessions') return { get: (id) => sessions.get(id) }
    if (name === 'llm') return { listProviders: () => [], listModels: async () => [] }
    return undefined
  },
}
apply(ctx)
for (const path of ['/api/advisor-mode/state', '/api/advisor-mode/select', '/api/advisor-mode/chat', '/api/advisor-mode/feedback', '/api/advisor-mode/report']) {
  assert.ok(routes.has(path), `${path} is registered`)
}

function request({ method = 'GET', url = '/', origin = 'http://127.0.0.1:51946', contentType = 'application/json', body, remote = '127.0.0.1', closeBeforeEnd = false } = {}) {
  const listeners = new Map()
  return {
    method,
    url,
    headers: { origin, host: '127.0.0.1:51946', ...(contentType === undefined ? {} : { 'content-type': contentType }) },
    socket: { remoteAddress: remote },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
    },
    on(event, fn) { listeners.set(event, fn) },
    off(event) { listeners.delete(event) },
    emitClose() { listeners.get('close')?.() },
    closeBeforeEnd,
  }
}

function response() {
  const out = { status: 0, headers: {}, body: '' }
  const listeners = new Map()
  return {
    out,
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) { out.status = status; out.headers = headers ?? {} },
    end(body) { out.body = body ?? ''; this.writableEnded = true },
    on(event, fn) { listeners.set(event, fn) },
    off(event) { listeners.delete(event) },
    emitClose() { listeners.get('close')?.() },
  }
}

async function call(path, req, keep = undefined) {
  const res = response()
  if (keep !== undefined) keep.res = res
  await routes.get(path).handler(req, res)
  let json
  try { json = res.out.body === '' ? undefined : JSON.parse(res.out.body) } catch { json = undefined }
  return { ...res.out, json }
}

// ---------------------------------------------------------------------------
// Without a runtime: every v0.10 route answers 503 for writes and the report
// route still serves a persisted fallback.
// ---------------------------------------------------------------------------
setRuntimeControls(undefined)
{
  const chatGet = await call('/api/advisor-mode/chat', request({ url: '/api/advisor-mode/chat?sessionId=session-adv' }))
  assert.equal(chatGet.status, 503)
  const chatPost = await call('/api/advisor-mode/chat', request({ method: 'POST', url: '/api/advisor-mode/chat', body: { sessionId: 'session-adv', message: 'hi' } }))
  assert.equal(chatPost.status, 503)
  const feedback = await call('/api/advisor-mode/feedback', request({ method: 'POST', url: '/api/advisor-mode/feedback', body: { sessionId: 'session-adv', round: 1, action: 'adopt' } }))
  assert.equal(feedback.status, 503)
}

// ---------------------------------------------------------------------------
// Side conversation route (NEXT-16)
// ---------------------------------------------------------------------------
{
  const calls = []
  let chatState = { messages: [], busy: false }
  let release
  setRuntimeControls({
    askSideChat(rootId, options) {
      calls.push({ rootId, options })
      if (options.message === 'hang') {
        return new Promise(resolve => { release = () => resolve({ ok: false, status: 409, cancelled: true, error: 'cancelled', messages: chatState.messages }) })
      }
      if (options.message === 'fail') return Promise.resolve({ ok: false, status: 502, error: 'Advisor unavailable: gateway down', messages: chatState.messages })
      chatState = { ...chatState, messages: [...chatState.messages, { role: 'user', text: options.message }, { role: 'assistant', text: 'Looks sound.' }] }
      return Promise.resolve({
        ok: true, status: 200, reply: 'Looks sound.', messages: chatState.messages,
        provider: 'mock', model: 'rev', usedFallback: false,
        usage: { calls: 1, input: 10, output: 5, cached: 0, thinking: 0, durationMs: 20, unavailable: 0, truncated: 0, costUsd: 0.01, pricedCalls: 1 },
        callUsage: { inputTokens: 10, outputTokens: 5 }, spend: 'advisor so far: 1 call(s), ~$0.010',
      })
    },
    getSideChat: () => chatState,
    clearSideChat() { chatState = { messages: [], busy: false }; return { ok: true, status: 200, messages: [] } },
    cancelSideChat() { release?.(); return { ok: true, status: 200 } },
  })
  const getEmpty = await call('/api/advisor-mode/chat', request({ url: '/api/advisor-mode/chat?sessionId=session-adv' }))
  assert.equal(getEmpty.status, 200)
  assert.deepEqual(getEmpty.json.messages, [])
  assert.equal(getEmpty.json.busy, false)
  assert.equal((await call('/api/advisor-mode/chat', request({ url: '/api/advisor-mode/chat' }))).status, 400)

  const ask = await call('/api/advisor-mode/chat', request({ method: 'POST', url: '/api/advisor-mode/chat', body: { sessionId: 'session-adv', message: 'Is it sound?', round: 2, includeDiff: false } }))
  assert.equal(ask.status, 200)
  assert.equal(ask.json.ok, true)
  assert.equal(ask.json.reply, 'Looks sound.')
  assert.equal(ask.json.messages.length, 2)
  assert.equal(ask.json.usage.calls, 1, 'the response carries the cumulative task ledger')
  assert.deepEqual(ask.json.callUsage, { inputTokens: 10, outputTokens: 5 })
  assert.equal(calls.at(-1).rootId, 'session-adv')
  assert.equal(calls.at(-1).options.message, 'Is it sound?')
  assert.equal(calls.at(-1).options.round, 2)
  assert.equal(calls.at(-1).options.includeDiff, false)
  assert.ok(calls.at(-1).options.signal instanceof AbortSignal)

  // Validation / security guards.
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', remote: '10.0.0.2', body: { sessionId: 'session-adv', message: 'x' } }))).status, 403)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', origin: 'http://evil.example', body: { sessionId: 'session-adv', message: 'x' } }))).status, 403)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', contentType: 'text/plain', body: '{}' }))).status, 415)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'PUT', url: '/api/advisor-mode/chat' }))).status, 405)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', body: '{bad json' }))).status, 400)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', body: 'null' }))).status, 400)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', body: { message: 'hi' } }))).status, 400)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', body: { sessionId: 'session-blank', message: 'hi' } }))).status, 400, 'blank conversation is refused')
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', body: { sessionId: 'session-adv', message: '   ' } }))).status, 400)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', body: { sessionId: 'session-adv', message: 'x'.repeat(2001) } }))).status, 400)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', body: { sessionId: 'session-adv', message: 'hi', round: -1 } }))).status, 400)
  assert.equal((await call('/api/advisor-mode/chat', request({ method: 'POST', body: { sessionId: 'session-adv', message: 'hi', round: 1.5 } }))).status, 400)

  const failed = await call('/api/advisor-mode/chat', request({ method: 'POST', body: { sessionId: 'session-adv', message: 'fail' } }))
  assert.equal(failed.status, 502)
  assert.equal(failed.json.ok, false)
  assert.match(failed.json.error, /gateway down/)

  const cleared = await call('/api/advisor-mode/chat', request({ method: 'POST', body: { sessionId: 'session-adv', clear: true } }))
  assert.equal(cleared.status, 200)
  assert.deepEqual(cleared.json.messages, [])
  const afterClear = await call('/api/advisor-mode/chat', request({ url: '/api/advisor-mode/chat?sessionId=session-adv' }))
  assert.deepEqual(afterClear.json.messages, [])

  // A client that disconnects mid-request aborts the side question.
  const abortReq = request({ method: 'POST', body: { sessionId: 'session-adv', message: 'hang' } })
  const holder = {}
  const pending = call('/api/advisor-mode/chat', abortReq, holder)
  await new Promise(resolve => setTimeout(resolve, 10))
  holder.res.emitClose()
  const aborted = await pending
  assert.equal(aborted.json.cancelled, true)
  assert.equal(aborted.status, 409)
}

// ---------------------------------------------------------------------------
// Feedback route (NEXT-15)
// ---------------------------------------------------------------------------
{
  const seen = []
  setRuntimeControls({
    decideFeedback(rootId, options) {
      seen.push({ rootId, options })
      if (options.round === 99) return { ok: false, status: 404, error: 'no review round 99' }
      return {
        ok: true, status: 200, round: options.round, action: options.action === 'adopt' ? 'adopted' : 'dismissed', queued: true,
        reviews: { reviews: 1, noConcerns: 0, advised: 1, adoption: { total: 1, executed: 0, dismissed: 0, pending: 1, pendingBlockers: 1, rate: 0 }, recent: [{ round: options.round, userAction: options.action === 'adopt' ? 'adopted' : 'dismissed' }] },
      }
    },
  })
  const adopt = await call('/api/advisor-mode/feedback', request({ method: 'POST', body: { sessionId: 'session-adv', round: 2, action: 'adopt', excerpt: 'Check the retry path' } }))
  assert.equal(adopt.status, 200)
  assert.equal(adopt.json.ok, true)
  assert.equal(adopt.json.action, 'adopted')
  assert.equal(adopt.json.queued, true)
  assert.equal(adopt.json.round, 2)
  assert.equal(seen.at(-1).rootId, 'session-adv')
  assert.equal(seen.at(-1).options.excerpt, 'Check the retry path')
  const dismiss = await call('/api/advisor-mode/feedback', request({ method: 'POST', body: { sessionId: 'session-adv', round: 2, action: 'dismiss' } }))
  assert.equal(dismiss.status, 200)
  assert.equal(dismiss.json.action, 'dismissed')
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', body: { sessionId: 'session-adv', round: 99, action: 'adopt' } }))).status, 404)

  // Guards.
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'GET' }))).status, 405)
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', remote: '10.0.0.2', body: {} }))).status, 403)
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', origin: 'http://evil.example', body: {} }))).status, 403)
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', contentType: 'application/json; charset=utf-8', body: '{}' }))).status, 400, 'missing fields are rejected')
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', body: 'null' }))).status, 400)
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', body: { action: 'adopt', round: 1 } }))).status, 400, 'sessionId is required')
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', body: { sessionId: 'session-adv', action: 'shrug', round: 1 } }))).status, 400, 'unknown action is rejected')
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', body: { sessionId: 'session-adv', action: 'adopt', round: 0 } }))).status, 400, 'round must be positive')
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', body: { sessionId: 'session-adv', action: 'adopt', round: 1, excerpt: 'x'.repeat(501) } }))).status, 400, 'excerpt is bounded')
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', contentType: 'text/plain', body: '{}' }))).status, 415)
  assert.equal((await call('/api/advisor-mode/feedback', request({ method: 'POST', body: { sessionId: 'session-blank', action: 'adopt', round: 1 } }))).status, 400, 'blank conversation is refused')
}

// ---------------------------------------------------------------------------
// Report route (NEXT-18)
// ---------------------------------------------------------------------------
{
  setRuntimeControls(undefined)
  clearHistoryCache()
  saveSessionHistory('session-adv', {
    usage: { calls: 2, input: 4000, output: 900, cached: 0, thinking: 0, durationMs: 4100, unavailable: 0, truncated: 0 },
    reviewStats: { reviews: 2, noConcerns: 1, advised: 1, blockers: 1, majors: 0, minors: 0 },
    adoption: { total: 1, executed: 0, dismissed: 0, pending: 1, pendingBlockers: 1, rate: 0 },
    recent: [{
      round: 1, kind: 'final', trigger: 'user request', severity: 'blocker', noConcerns: false,
      summary: 'Retry loop can spin forever', durationMs: 2100, inputTokens: 900, outputTokens: 120, at: 100,
    }],
    requirements: { items: [{ id: 'R1', text: 'Add backoff to retry', status: 'open', source: 'user' }], stale: false, version: 1, updatedAt: 1 },
  })
  clearHistoryCache()

  const md = await call('/api/advisor-mode/report', request({ url: '/api/advisor-mode/report?sessionId=session-adv' }))
  assert.equal(md.status, 200)
  assert.match(md.headers['content-type'], /text\/markdown/)
  assert.equal(md.headers['content-disposition'], undefined)
  assert.match(md.body, /^# 顾问审阅报告/m)
  assert.match(md.body, /Add backoff to retry/)
  assert.match(md.body, /Retry loop can spin forever/)
  assert.match(md.body, /阻断/)
  assert.match(md.body, /采纳率 0%/)

  const enJson = await call('/api/advisor-mode/report', request({ url: '/api/advisor-mode/report?sessionId=session-adv&locale=en&format=json&download=1' }))
  assert.equal(enJson.status, 200)
  assert.equal(enJson.headers['content-disposition'], undefined, 'json responses are not attachments')
  assert.equal(enJson.json.filename, 'advisor-review-report-session-adv.md')
  assert.match(enJson.json.markdown, /^# Advisor review report/m)
  assert.match(enJson.json.markdown, /- \[ \] \*\*R1\*\* Add backoff to retry _\(open · user-pinned\)_/)
  assert.match(enJson.json.markdown, /User stance/)

  const download = await call('/api/advisor-mode/report', request({ url: '/api/advisor-mode/report?sessionId=session-adv&download=1' }))
  assert.equal(download.headers['content-disposition'], 'attachment; filename="advisor-review-report-session-adv.md"')

  // With a runtime loaded, the route asks the runtime for the report (which
  // includes a fresh diff --stat) instead of reading persisted history.
  setRuntimeControls({
    async exportReport(rootId, options) {
      assert.equal(rootId, 'session-adv')
      assert.equal(options.locale, 'zh')
      return {
        sessionId: rootId, locale: 'zh', exportedAt: Date.now(), mode: 'hybrid', advisorModel: 'mock / rev',
        spend: 'advisor so far: 1 call(s)', costText: '~$0.012', reviews: [{ round: 1, kind: 'manual', severity: 'major', summary: 'Runtime summary', inputTokens: 10, outputTokens: 5, durationMs: 900 }],
        requirements: { items: [{ id: 'R1', text: 'Runtime requirement', status: 'satisfied' }], stale: false },
        adoption: { total: 1, executed: 1, dismissed: 0, pending: 0, pendingBlockers: 0, rate: 100 },
        diffStat: ' src/app.js | 4 ++--\n 1 file changed, 2 insertions(+), 2 deletions(-)',
      }
    },
  })
  const live = await call('/api/advisor-mode/report', request({ url: '/api/advisor-mode/report?sessionId=session-adv' }))
  assert.match(live.body, /Runtime requirement/)
  assert.match(live.body, /src\/app\.js \| 4 \+\+--/)
  assert.match(live.body, /\$0\.012/)

  // A throwing runtime falls back to persisted history instead of failing.
  setRuntimeControls({ exportReport() { throw new Error('boom') } })
  const fallback = await call('/api/advisor-mode/report', request({ url: '/api/advisor-mode/report?sessionId=session-adv' }))
  assert.equal(fallback.status, 200)
  assert.match(fallback.body, /Retry loop can spin forever/)

  // Session id with unsafe characters still yields a clean filename.
  const weird = await call('/api/advisor-mode/report', request({ url: '/api/advisor-mode/report?sessionId=..%2F..%2Fetc%2Fpasswd%20x&format=json' }))
  assert.equal(weird.status, 200)
  assert.match(weird.json.filename, /^advisor-review-report-[A-Za-z0-9._-]+\.md$/)
  assert.doesNotMatch(weird.json.filename, /\/|\.\./)
  // Guards.
  assert.equal((await call('/api/advisor-mode/report', request({ method: 'POST', url: '/api/advisor-mode/report' }))).status, 405)
  assert.equal((await call('/api/advisor-mode/report', request({ url: '/api/advisor-mode/report', remote: '10.0.0.2' }))).status, 403)
  assert.equal((await call('/api/advisor-mode/report', request({ url: '/api/advisor-mode/report' }))).status, 400)
}

// Runtime defaults publish the cost cap so the selector can warn with the limit.
setRuntimeDefaults({ intervention: 'hybrid', reviewEverySteps: 10, timeoutSeconds: 120, maxTaskCostUsd: 0.5 })
const withDefaults = await call('/api/advisor-mode/state', request({ url: '/api/advisor-mode/state?sessionId=session-adv&providers=0' }))
assert.equal(withDefaults.json.maxTaskCostUsd, 0.5)

console.log('advisor-mode v0.10.0 route tests passed')
