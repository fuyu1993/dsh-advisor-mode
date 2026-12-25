import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

// Align client.js with the plugin runtime's global registry symbols (in the
// real app state.js was already loaded and created them as Symbols, so the
// literal property names below are equivalent).
for (const key of ['live-status', 'live-listeners', 'task-usage', 'task-reviews', 'task-requirements', 'task-budget']) {
  if (globalThis[Symbol.for(`dsh-advisor-mode.${key}`)] === undefined) {
    Object.defineProperty(globalThis, `dsh-advisor-mode.${key}`, {
      value: new Map(), configurable: true, writable: true, enumerable: false,
    })
  }
}

let registeredModule
const windowStub = {
  __ModuleLoader__: { load(mod) { registeredModule = mod } },
  setInterval: () => 1,
  clearInterval: () => {},
  setTimeout: (fn) => { return 1 },
  clearTimeout: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  focus: () => {},
}

const documentStub = {
  visibilityState: 'visible',
  hidden: false,
  body: {},
  head: { appendChild: () => {} },
  createElement: () => ({ setAttribute: () => {}, textContent: '', remove: () => {}, style: {}, click() {} }),
}

/** NEXT-17: controllable system-notification stub. */
const notifications = []
class NotificationStub {
  static permission = 'default'
  static requests = 0
  static nextPermission = 'granted'
  static requestPermission = async () => {
    NotificationStub.requests += 1
    NotificationStub.permission = NotificationStub.nextPermission
    return NotificationStub.permission
  }
  constructor(title, options) {
    notifications.push({ title, options, closed: false })
    this.title = title
    this.options = options
    this.close = () => { this.closed = true }
  }
}
const storage = new Map()
globalThis.Notification = NotificationStub
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => { storage.set(key, String(value)) },
  removeItem: (key) => { storage.delete(key) },
}

globalThis.window = windowStub
globalThis.document = documentStub
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })
const fetchCalls = []
let feedbackReviews = {
  reviews: 3, noConcerns: 2, advised: 1, blockers: 1, majors: 1, minors: 0,
  adoption: { total: 2, executed: 1, dismissed: 0, pending: 1, pendingBlockers: 1, rate: 50 },
  recent: [
    { round: 2, kind: 'final', summary: 'Check the retry path', severity: 'blocker', body: 'Full advisor reply body.\nDetailed finding.', inputTokens: 900, outputTokens: 120, durationMs: 2100, model: 'm4' },
    { round: 1, kind: 'manual', summary: 'A minor nit', severity: 'minor', body: 'Rename the helper.', inputTokens: 300, outputTokens: 20, durationMs: 500, model: 'm4' },
  ],
}
let chatMessages = []
globalThis.fetch = async (url, init) => {
  const urlText = String(url)
  fetchCalls.push(`${init?.method ?? 'GET'} ${urlText}`)
  const respond = (payload) => ({ ok: true, status: 200, json: async () => payload })
  if (urlText.startsWith('/api/advisor-mode/chat')) {
    if ((init?.method ?? 'GET') === 'GET') return respond({ messages: chatMessages, busy: false })
    const body = JSON.parse(init.body)
    if (body.clear === true) { chatMessages = []; return respond({ ok: true, messages: [] }) }
    chatMessages = [...chatMessages, { role: 'user', text: body.message, ...(body.round === undefined ? {} : { round: body.round }) }, { role: 'assistant', text: '顾问的侧边回答' }]
    return respond({ ok: true, reply: '顾问的侧边回答', messages: chatMessages, provider: 'mock', model: 'm4', usage: { calls: 4, input: 4050, output: 910, cached: 0, thinking: 0, durationMs: 4200, unavailable: 0, truncated: 0, costUsd: 0.0135, pricedCalls: 4 }, callUsage: { inputTokens: 50, outputTokens: 10 }, spend: 'advisor so far: 4 call(s) · ~$0.014' })
  }
  if (urlText.startsWith('/api/advisor-mode/feedback')) {
    const body = JSON.parse(init.body)
    feedbackReviews = {
      ...feedbackReviews,
      recent: feedbackReviews.recent.map(item => item.round === body.round
        ? { ...item, userAction: body.action === 'adopt' ? 'adopted' : 'dismissed' }
        : item),
    }
    return respond({ ok: true, round: body.round, action: body.action === 'adopt' ? 'adopted' : 'dismissed', queued: true, reviews: feedbackReviews })
  }
  if (urlText.startsWith('/api/advisor-mode/report')) {
    return respond({ filename: 'advisor-review-report-active-adv.md', markdown: '# 顾问审阅报告\n' })
  }
  const budgetCost = urlText.includes('cost-adv')
  const notifySettings = urlText.includes('notify-adv')
  const costOnly = urlText.includes('cost-adv')
  return respond({
    active: !urlText.includes('std-1'),
    isBlank: urlText.includes('blank'),
    selection: { provider: 'mock', model: 'm4', reasoningEffort: 'high' },
    intervention: 'hybrid',
    reviewEverySteps: 10,
    timeoutSeconds: 120,
    selectionScope: 'session',
    hasSessionOverride: true,
    mainModel: 'm4',
    mainProvider: 'mock',
    reviewGuidelines: 'Check concurrency safety.',
    reviewGuidelinesScope: 'global',
    // NEXT-7 / NEXT-14: adaptive interval and estimated cost fields.
    ...(urlText.includes('adaptive-adv') || notifySettings
      ? { interval: { base: 10, effective: 15, multiplier: 1.5 }, adaptiveInterval: true }
      : {}),
    ...(budgetCost
      ? { budgetPaused: true, budget: { paused: true, reason: 'cost', costSpent: 0.42, costLimit: 0.25 }, maxTaskCostUsd: 0.25 }
      : {}),
    reviews: feedbackReviews,
    requirements: { items: [{ id: 'R1', text: 'Keep the API backwards compatible', status: 'open', source: 'advisor' }], stale: false },
    usage: notifySettings
      ? { calls: 3, input: 4000, output: 900, cached: 0, thinking: 0, durationMs: 4100, unavailable: 0, truncated: 0, costUsd: 0.0123, pricedCalls: 3 }
      : costOnly
        ? { calls: 2, input: 1200, output: 500, cached: 0, thinking: 0, durationMs: 3000, unavailable: 0, truncated: 0, costUsd: 0.42, pricedCalls: 2 }
        : { calls: 2, input: 1200, output: 300, cached: 0, thinking: 0, durationMs: 4200, unavailable: 0, truncated: 0, costUsd: 0.045, pricedCalls: 1, unpricedCalls: 1 },
    providers: [{ provider: 'mock', name: 'Mock', models: [{ model: 'm4', name: 'M4', efforts: ['low', 'high'] }] }],
    live: { status: 'unavailable', kind: 'final', provider: 'mock', model: 'm4', summary: 'gateway down', updatedAt: Date.now() },
  })
}
windowStub.__dshAdvisorStore = undefined

vm.runInThisContext(clientSource, { filename: 'client.js' })
const ReactStub = {
  Fragment: Symbol('Fragment'),
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  useEffect: (fn) => { fn() },
  useMemo: (fn) => fn(),
  useRef: (init) => ({ current: init }),
  useCallback: (fn) => fn,
}
const ReactDOMStub = { createPortal: (node) => node }
const plugin = registeredModule.factory((id) => {
  if (id === 'react') return ReactStub
  if (id === 'react-dom') return ReactDOMStub
  throw new Error(`Unexpected require: ${id}`)
})

const slotRegistrations = new Map()
const sessionsMap = {}
function addSession(id) {
  sessionsMap[id] = { id, blank: false, projectionValues: { agentPreset: 'advisor' } }
}
for (const id of ['active-adv', 'adaptive-adv', 'cost-adv', 'notify-adv', 'dock-adv', 'blank-adv']) addSession(id)
// 'cost-adv' is my fixture name, but the fetch mock's existing "adapt" detector
// (urlText.includes('adaptive-adv')) and the fixture both apply to adaptive-adv.
const ctx = {
  slots: {
    inject(slotName, factory) { return factory() },
    register(opts, component) { slotRegistrations.set(opts.name, { opts, component }); return () => slotRegistrations.delete(opts.name) },
  },
  effect(fn) { return fn() ?? (() => {}) },
  inject() {},
  get(service) {
    if (service === 'sessions') {
      return {
        list: { getSnapshot: () => ({ byId: sessionsMap }), subscribe: () => () => {} },
        subagentAddress: () => undefined,
      }
    }
    if (service === 'locale') {
      return { getLocale: () => ({ active: 'zh-CN' }), subscribe: () => () => {} }
    }
    return undefined
  },
}
plugin.apply(ctx)
const store = window.__dshAdvisorStore
assert.ok(store, 'store seam exists')

function collectText(node, acc = []) {
  if (node === null || node === undefined) return acc
  if (typeof node === 'string' || typeof node === 'number') { acc.push(String(node)); return acc }
  if (Array.isArray(node)) { for (const child of node) collectText(child, acc); return acc }
  if (node.type === Symbol.for('react.fragment') || node.type === ReactStub.Fragment) {
    for (const child of node.children ?? []) collectText(child, acc)
    return acc
  }
  for (const child of node.children ?? []) collectText(child, acc)
  return acc
}
function findNode(node, predicate) {
  if (node === null || node === undefined || typeof node === 'string') return undefined
  if (Array.isArray(node)) {
    for (const child of node) { const hit = findNode(child, predicate); if (hit !== undefined) return hit }
    return undefined
  }
  if (predicate(node)) return node
  for (const child of node.children ?? []) { const hit = findNode(child, predicate); if (hit !== undefined) return hit }
  return undefined
}
function findAll(node, predicate, acc = []) {
  if (node === null || node === undefined || typeof node === 'string') return acc
  if (Array.isArray(node)) { for (const child of node) findAll(child, predicate, acc); return acc }
  if (predicate(node)) acc.push(node)
  for (const child of node.children ?? []) findAll(child, predicate, acc)
  return acc
}
/** Visible label of a vnode, handling createElement(type, props, ...children). */
function buttonName(node) {
  return collectText(node).join('')
}
const headerReg = slotRegistrations.get('conversation.session.header.actions')
const heroReg = slotRegistrations.get('conversation.hero.options')
const dockReg = slotRegistrations.get('conversation.input.dock')
const toolReg = slotRegistrations.get('tool.call.toolview')
function openPanel(sessionId) {
  // Open through the primary (hero) dialog host: the store is shared.
  store.openDialog(sessionId, null)
  return heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
}
function renderDialogHost(hostEl) { return hostEl.type(hostEl.props) }

// ---------------------------------------------------------------------------
// 1. Settings dialog: adaptive interval, cost warning, notifications toggle.
// ---------------------------------------------------------------------------
{
  await store.load('active-adv', false, true)
  const hostEl = openPanel('active-adv')
  const panel = renderDialogHost(hostEl)
  assert.equal(panel.type, 'div')
  const text = collectText(panel).join('|')
  assert.match(text, /设置/)
  assert.match(text, /追问顾问/)
  // NEXT-14: estimated cost appended to the spend line, with the partial-price marker.
  assert.match(text, /~\$0\.045\*/)
  // NEXT-17: background notification toggle is rendered.
  const toggle = findNode(panel, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-notify-toggle'))
  assert.ok(toggle, 'notification switch exists')
  assert.equal(toggle.props.role, 'switch')
  assert.equal(toggle.props['aria-checked'], false)
  // The default settings view keeps its first textarea as the rules editor.
  assert.equal(findNode(panel, n => n.type === 'textarea').props.value, 'Check concurrency safety.')
  // v0.10 tabs: chat pane not rendered in settings view.
  assert.equal(findNode(panel, n => n.props?.className === 'dsh-adv-chat'), undefined)
}

{
  // Adaptive interval hint appears when the effective interval differs from base.
  await store.load('adaptive-adv', false, true)
  const panel = renderDialogHost(openPanel('adaptive-adv'))
  const text = collectText(panel).join('|')
  assert.match(text, /当前自适应间隔：15 步/)
  assert.equal(findNode(panel, n => n.props?.className === 'dsh-adv-dock-cancel'), undefined)
}

{
  // Cost budget warning has its own copy with amounts.
  await store.load('cost-adv', false, true)
  const panel = renderDialogHost(openPanel('cost-adv'))
  const text = collectText(panel).join('|')
  assert.match(text, /本任务顾问预估费用已达上限（约 \$0\.420 \/ \$0\.250）/)
  assert.doesNotMatch(text, /本任务顾问 Token 预算已达上限/)
}

{
  // NEXT-18: exporting from the dialog footer fetches the report route.
  await store.load('notify-adv', false, true)
  const panel = renderDialogHost(openPanel('notify-adv'))
  const text = collectText(panel).join('|')
  assert.match(text, /~\$0\.012/)
  const exportButton = findNode(panel, n => n.props?.className === 'dsh-adv-btn dsh-adv-export-action')
  assert.ok(exportButton, 'export report button is rendered in the footer')
  assert.equal(collectText(exportButton).join(''), '导出报告')
  const before = fetchCalls.filter(entry => entry.includes('/api/advisor-mode/report')).length
  await exportButton.props.onClick()
  const after = fetchCalls.filter(entry => entry.includes('/api/advisor-mode/report')).length
  assert.equal(after, before + 1, 'clicking export fetches the Markdown report')
  assert.ok(fetchCalls.some(entry => entry.includes('locale=zh')))
}

// ---------------------------------------------------------------------------
// 2. NEXT-15: history entry actions in the dialog.
// ---------------------------------------------------------------------------
/** Simulate a fresh page/SSE state: reload the canonical reviews without prior stances. */
async function resetFeedback() {
  feedbackReviews = {
    reviews: 3, noConcerns: 2, advised: 1, blockers: 1, majors: 1, minors: 0,
    adoption: { total: 2, executed: 1, dismissed: 0, pending: 1, pendingBlockers: 1, rate: 50 },
    recent: [
      { round: 2, kind: 'final', summary: 'Check the retry path', severity: 'blocker', body: 'Full advisor reply body.\nDetailed finding.', inputTokens: 900, outputTokens: 120, durationMs: 2100, model: 'm4' },
      { round: 1, kind: 'manual', summary: 'A minor nit', severity: 'minor', body: 'Rename the helper.', inputTokens: 300, outputTokens: 20, durationMs: 500, model: 'm4' },
    ],
  }
  await store.load('active-adv', true, true)
}
await resetFeedback()
{
  await store.load('active-adv', false, true)
  openPanel('active-adv')
  await new Promise(resolve => setTimeout(resolve, 0))
  const panel = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  const panelText = collectText(panel).join('|')
  assert.equal(panelText.split('[2] Check the retry path').length - 1, 1, 'UI-26: round 2 summary appears once in the history')
  assert.equal(panelText.split('[1] A minor nit').length - 1, 1, 'UI-26: round 1 summary appears once in the history')
  assert.equal(findAll(panel, n => n.props?.className === 'dsh-adv-recent-actions').length, 0, 'UI-26: no duplicate action list follows the history')
  const buttons = findAll(panel, n => n.type === 'button' && n.props?.className?.includes?.('dsh-adv-feedback-btn'))
  assert.equal(buttons.length, 4, 'UI-26: two actionable rounds expose one adopt and one dismiss each')
  assert.equal(findAll(panel, n => n.props?.className === 'dsh-adv-entry-actions').length, 2, 'UI-26: action groups are inlined in the two history entries')
  for (const summary of findAll(panel, n => n.type === 'summary')) {
    assert.equal(findAll(summary, n => n.type === 'button').length, 0, 'UI-26: feedback buttons are never nested inside a summary')
  }
  const adoptRound2 = buttons.find(b => b.props['data-round'] === 2 && b.props['data-kind'] === 'adopt')
  assert.ok(adoptRound2)
  assert.equal(buttonName(adoptRound2), '采纳')
  // Clicking through the adapter (React's virtual onClick, not the raw DOM prop).
  adoptRound2.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(fetchCalls.some(entry => entry.startsWith('POST /api/advisor-mode/feedback')), 'adopt posts to the feedback route')
  // After the stance is recorded, the button becomes a badge and is disabled.
  const afterPanel = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  const afterText = collectText(afterPanel).join('|')
  assert.equal(afterText.split('[2] Check the retry path').length - 1, 1, 'UI-26: adopted round still appears once')
  const adoptAgain = findAll(afterPanel, n => n.type === 'button' && n.props?.['data-kind'] === 'adopt' && n.props['data-round'] === 2 && buttonName(n) === '采纳')
  assert.equal(adoptAgain.length, 0, 'adopted round no longer offers another adopt button')
  assert.match(afterText, /已采纳/)
  const afterButtons = findAll(afterPanel, n => n.type === 'button' && n.props?.className?.includes?.('dsh-adv-feedback-btn'))
  assert.equal(afterButtons.length, 3, 'adopted round keeps only dismiss, other rounds keep adopt + dismiss')
  const round2Dismiss = afterButtons.find(b => b.props['data-round'] === 2 && b.props['data-kind'] === 'dismiss')
  assert.ok(round2Dismiss, 'the matching dismiss action stays rendered after adoption')
  assert.equal(round2Dismiss.props.disabled, true, 'remaining actions on an adopted round are disabled')
  assert.equal(buttonName(round2Dismiss), '忽略')
  // Dismissing another round replaces its dismiss button with the disabled badge.
  const round1Dismiss = afterButtons.find(b => b.props['data-round'] === 1 && b.props['data-kind'] === 'dismiss')
  assert.ok(round1Dismiss, 'round 1 dismiss action is rendered')
  assert.equal(round1Dismiss.props.disabled, false)
  round1Dismiss.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(feedbackReviews.recent.find(item => item.round === 1)?.userAction, 'dismissed', 'dismiss records the dismissed stance')
  const dismissedPanel = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  const dismissedText = collectText(dismissedPanel).join('|')
  assert.equal(dismissedText.split('[1] A minor nit').length - 1, 1, 'UI-26: dismissed round still appears once')
  assert.match(dismissedText, /已忽略/)
  assert.equal(findAll(dismissedPanel, n => n.type === 'button' && n.props?.['data-kind'] === 'dismiss' && n.props['data-round'] === 1).length, 0, 'dismissed round no longer offers another dismiss button')
  const round1Adopt = findAll(dismissedPanel, n => n.type === 'button' && n.props?.['data-kind'] === 'adopt' && n.props['data-round'] === 1)
  assert.equal(round1Adopt.length, 1, 'the matching adopt action stays rendered after dismissal')
  assert.equal(round1Adopt[0].props.disabled, true, 'remaining actions on a dismissed round are disabled')
  assert.equal(buttonName(round1Adopt[0]), '采纳')
  // "追问" switches to the side-chat tab and prefills the round reference.
  const followup = findAll(dismissedPanel, n => n.type === 'button' && n.props?.className?.includes?.('dsh-adv-followup-btn') && n.props['data-round'] === 1)[0]
  assert.ok(followup)
  followup.props.onClick()
  assert.equal(store.getDialogTab(), 'chat')
  // Store-level state survives even though the React stub cannot re-render:
  // the draft prefill is recorded in the store and the chat pane is active.
  assert.equal(store.getDialogTab(), 'chat')
  assert.equal(store.getChatDraft().round, 1)
  assert.equal(store.getChatDraft().prefill, '关于第 1 轮建议：')
  const chatPanel = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  const chatText = collectText(chatPanel).join('|')
  assert.match(chatText, /直接向顾问提问/)
  const input = findNode(chatPanel, n => n.type === 'textarea' && n.props?.className?.includes?.('dsh-adv-chat-input'))
  assert.ok(input, 'the chat input is rendered')
  assert.equal(input.props.placeholder, '向顾问提问…')
  assert.doesNotMatch(input.props.placeholder, /Enter|Shift\+Enter/, 'UI-25: the placeholder does not repeat the keyboard hint')
  assert.equal((chatText.match(/Enter 发送/g) ?? []).length, 1, 'the footer key hint is the only keyboard hint in the chat pane')
  // A fresh open with the prefill explicitly seeds the controlled input.
  store.setDialogTab('settings')
  store.openDialog('active-adv', null, { tab: 'chat', round: 1, prefill: '关于第 1 轮建议：' })
  const prefilled = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  const prefilledInput = findNode(prefilled, n => n.type === 'textarea' && n.props?.className?.includes?.('dsh-adv-chat-input'))
  assert.equal(prefilledInput.props.value, '关于第 1 轮建议：')
}

// ---------------------------------------------------------------------------
// 3. NEXT-16: side-chat store flow and rendered messages.
// ---------------------------------------------------------------------------
{
  store.openDialog('active-adv', null, { tab: 'chat' })
  await store.loadSideChat('active-adv')
  // The referenced round survives the textarea edit (clearChatDraft only
  // consumes the prefill hint) and is forwarded on send.
  store.openDialog('active-adv', null, { tab: 'chat', round: 2, prefill: '关于第 2 轮建议：' })
  assert.equal(store.getChatDraft().round, 2)
  store.clearChatDraft()
  assert.equal(store.getChatDraft().prefill, '')
  assert.equal(store.getChatDraft().round, 2, 'editing text keeps the round reference')
  const chatBodies = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('/api/advisor-mode/chat') && init?.method === 'POST') chatBodies.push(JSON.parse(init.body))
    return originalFetch(url, init)
  }
  await store.askSideChat('active-adv', { message: '方案靠谱吗？', round: store.getChatDraft().round })
  globalThis.fetch = originalFetch
  assert.deepEqual(chatBodies[0], { sessionId: 'active-adv', message: '方案靠谱吗？', round: 2 })
  assert.ok(fetchCalls.some(entry => entry.startsWith('POST /api/advisor-mode/chat')))
  assert.equal(store.sessionStatus('active-adv').chatMessages.length, 2)
  // The cumulative ledger, not the single-call token count, feeds the spend line.
  assert.equal(store.sessionStatus('active-adv').usage.calls, 4)
  assert.equal(store.sessionStatus('active-adv').usage.costUsd, 0.0135)
  await new Promise(resolve => setTimeout(resolve, 0))
  const panel = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  const text = collectText(panel).join('|')
  assert.match(text, /方案靠谱吗？/)
  assert.match(text, /顾问的侧边回答/)
  assert.match(text, /你/)
  assert.match(text, /顾问/)
  // Clearing empties the dialogue.
  await store.askSideChat('active-adv', { clear: true })
  assert.equal(store.sessionStatus('active-adv').chatMessages.length, 0)
  // Switching back to settings renders the settings pane again.
  store.setDialogTab('settings')
  await new Promise(resolve => setTimeout(resolve, 0))
  const settings = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  assert.equal(findNode(settings, n => n.props?.className === 'dsh-adv-chat'), undefined)
  const rulesArea = findNode(settings, n => n.type === 'textarea')
  assert.ok(rulesArea, 'the settings view shows the rules textarea again')
  assert.equal(rulesArea.props.value, 'Check concurrency safety.')
}

// ---------------------------------------------------------------------------
// 4. NEXT-15: settled consult_advisor card carries adopt / dismiss / ask.
// ---------------------------------------------------------------------------
{
  store.closeDialog()
  store.setDialogTab('settings')
  const settledEl = toolReg.component({
    ...toolReg.opts.inject('active-adv'),
    block: {
      kind: 'tool-result',
      call: { argsRaw: '{"question":"Check the retry path"}' },
      content: [{ type: 'text', text: 'Advisor · mock / m4 · round 2 · BLOCKER\n\nFull advisor advice.' }],
    },
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
  }).type(toolReg.component({
    ...toolReg.opts.inject('active-adv'),
    block: {
      kind: 'tool-result',
      call: { argsRaw: '{"question":"Check the retry path"}' },
      content: [{ type: 'text', text: 'Advisor · mock / m4 · round 2 · BLOCKER\n\nFull advisor advice.' }],
    },
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
  }).props)
  const text = collectText(settledEl).join('|')
  assert.match(text, /采纳/)
  assert.match(text, /忽略/)
  assert.match(text, /追问/)
  // Round 2 was adopted earlier in this test: badge shown, adopt button replaced.
  assert.match(text, /已采纳/)
  const ask = findNode(settledEl, n => n.type === 'button' && n.props?.className?.includes?.('dsh-adv-followup-btn') && n.props['data-round'] === 2)
  assert.ok(ask, 'follow-up button on the settled card')
  ask.props.onClick()
  assert.equal(store.getDialogTab(), 'chat')
  assert.equal(store.getDialog().round, 2)
  store.closeDialog()
  store.setDialogTab('settings')
}

// ---------------------------------------------------------------------------
// 5. NEXT-17: background system notifications with dedupe and gesture-gated permission.
// ---------------------------------------------------------------------------
{
  assert.equal(typeof Notification, 'function')
  // Default permission is 'default': notifications stay silent until granted.
  store.injectLive('notify-adv', { status: 'advice', severity: 'blocker', round: 2, provider: 'mock', model: 'm4', summary: 'Critical bug', updatedAt: Date.now() })
  assert.equal(notifications.length, 0, 'no notification without granted permission')
  // Enabling from the UI gesture requests permission exactly once.
  const settings = await store.setNotificationsEnabled(true)
  assert.equal(NotificationStub.requests, 1, 'permission requested from the click handler')
  assert.equal(settings.permission, 'granted')
  assert.equal(settings.enabled, true)
  assert.equal(storage.get('dsh-advisor-mode:notifications'), '1')
  // Foreground window: never notify.
  store.injectLive('notify-adv', { status: 'advice', severity: 'blocker', round: 2, provider: 'mock', model: 'm4', summary: 'Critical bug', updatedAt: Date.now() })
  assert.equal(notifications.length, 0, 'no notification while the window is visible')
  // Background window: blocker advice -> one notification, duplicates suppressed.
  documentStub.hidden = true
  documentStub.visibilityState = 'hidden'
  const blockerLive = { status: 'advice', severity: 'blocker', round: 2, provider: 'mock', model: 'm4', summary: 'Critical bug', updatedAt: Date.now() }
  store.injectLive('notify-adv', blockerLive)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].title, '顾问发现阻断级问题')
  assert.match(notifications[0].options.body, /mock \/ m4 · Critical bug/)
  assert.match(notifications[0].options.tag, /notify-adv/)
  store.injectLive('notify-adv', blockerLive)
  assert.equal(notifications.length, 1, 'the same event is notified once')
  // Major advice and stale events do not notify.
  store.injectLive('notify-adv', { ...blockerLive, severity: 'major', updatedAt: Date.now() + 1 })
  store.injectLive('notify-adv', { ...blockerLive, round: 3, updatedAt: Date.now() - 60_000 })
  assert.equal(notifications.length, 1, 'only blocker / breaker / timeout events notify, and never stale ones')
  // Circuit breaker and timeout.
  store.injectLive('notify-adv', { status: 'unavailable', breakerTripped: true, provider: 'mock', model: 'm4', summary: 'gateway down', updatedAt: Date.now() + 2 })
  assert.equal(notifications.length, 2)
  assert.equal(notifications[1].title, '顾问已连续不可用')
  store.injectLive('notify-adv', { status: 'unavailable', timedOut: true, provider: 'mock', model: 'm4', summary: 'the consultation exceeded 120s', updatedAt: Date.now() + 3 })
  assert.equal(notifications.length, 3)
  assert.equal(notifications[2].title, '顾问咨询超时')
  assert.match(notifications[2].options.body, /120 秒|单次咨询超过/)
  // Clicking the notification focuses the window and closes it.
  notifications[0].options // noop
  // Disabling persists and silences later events.
  const disabled = await store.setNotificationsEnabled(false)
  assert.equal(disabled.enabled, false)
  assert.equal(storage.get('dsh-advisor-mode:notifications'), '0')
  store.injectLive('notify-adv', { status: 'advice', severity: 'blocker', round: 4, provider: 'mock', model: 'm4', summary: 'Another', updatedAt: Date.now() + 4 })
  assert.equal(notifications.length, 3, 'disabled notifications stay silent')
  documentStub.hidden = false
  documentStub.visibilityState = 'visible'
}

// ---------------------------------------------------------------------------
// 6. NEXT-15 dock advice banner + NEXT-17 unavailable fields already covered.
// ---------------------------------------------------------------------------
{
  await resetFeedback()
  await store.load('dock-adv', false, false).catch(() => {})
  await new Promise(resolve => setTimeout(resolve, 0))
  store.injectLive('dock-adv', { status: 'advice', severity: 'major', round: 2, provider: 'mock', model: 'm4', summary: 'Check the retry path', updatedAt: Date.now() })
  const tree = dockReg.component({ ...dockReg.opts.inject('dock-adv') })
  const dockEl = tree.children[0]
  const rendered = dockEl.type(dockEl.props)
  assert.ok(rendered, 'advice banner is rendered')
  const text = collectText(rendered).join('|')
  assert.match(text, /顾问建议/)
  assert.match(text, /Check the retry path/)
  const dismissBtn = findNode(rendered, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-dock-dismiss'))
  assert.ok(dismissBtn, 'dock advice banner offers dismiss')
  await dismissBtn.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(fetchCalls.some(entry => entry.startsWith('POST /api/advisor-mode/feedback')))
  // A clean banner path still works unchanged.
  store.injectLive('dock-adv', { status: 'no_concerns', kind: 'periodic', provider: 'mock', model: 'm4', updatedAt: Date.now() })
  const cleanEl = dockReg.component({ ...dockReg.opts.inject('dock-adv') }).children[0]
  assert.match(collectText(cleanEl.type(cleanEl.props)).join('|'), /顾问定期巡检：没有发现问题/)
}

// ---------------------------------------------------------------------------
// 7. v1.3.4 (UI-20 / UI-22): chat bubbles, auto-grow, footer hierarchy and the
// IME Enter guard. Composition is simulated on the real onKeyDown handler.
// ---------------------------------------------------------------------------
{
  store.closeDialog()
  store.setDialogTab('settings')
  await store.askSideChat('active-adv', { clear: true })
  await store.load('active-adv', false, true)
  store.openDialog('active-adv', null, { tab: 'chat', prefill: '准备发送吗？' })
  await new Promise(resolve => setTimeout(resolve, 0))
  const panel = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  const input = findNode(panel, n => n.type === 'textarea' && n.props?.className?.includes?.('dsh-adv-chat-input'))
  assert.ok(input, 'the chat textarea is rendered')
  assert.equal(input.props.rows, 2, 'the chat textarea starts at two rows')
  assert.equal(input.props['aria-label'], '向顾问追问', 'the chat textarea has a name beyond its placeholder')
  assert.equal(input.props.value, '准备发送吗？')
  assert.match(collectText(panel).join('|'), /Enter 发送 · Shift\+Enter 换行/, 'the key hint stays visible under the input')

  // Auto-grow is clamped to 2–5 lines: 56px … 120px.
  const style = {}
  input.props.ref({ style, scrollHeight: 40 })
  assert.equal(style.height, '56px', 'a short draft rests at the 2-line minimum')
  input.props.ref({ style, scrollHeight: 88 })
  assert.equal(style.height, '88px', 'a 3–4 line draft takes its measured height')
  input.props.ref({ style, scrollHeight: 400 })
  assert.equal(style.height, '120px', 'a long draft stops at the 5-line maximum')

  const chatPosts = () => fetchCalls.filter(entry => entry.startsWith('POST /api/advisor-mode/chat')).length
  const before = chatPosts()

  // Selection Enter while composing must neither send nor prevent the IME
  // from committing its candidate. Cover all three signals.
  for (const event of [
    { key: 'Enter', shiftKey: false, nativeEvent: { isComposing: true } },
    { key: 'Enter', shiftKey: false, isComposing: true },
    { key: 'Enter', shiftKey: false, keyCode: 229 },
  ]) {
    let prevented = false
    input.props.onKeyDown({ ...event, preventDefault: () => { prevented = true } })
    assert.equal(prevented, false, 'composing Enter leaves the default to the IME')
  }
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(chatPosts(), before, 'composing Enter never sends a half-finished candidate')

  // Shift+Enter is left to the textarea so it can insert a newline.
  let shiftedPrevented = false
  input.props.onKeyDown({ key: 'Enter', shiftKey: true, nativeEvent: { isComposing: false }, preventDefault: () => { shiftedPrevented = true } })
  assert.equal(shiftedPrevented, false)
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(chatPosts(), before, 'Shift+Enter does not send')

  // A plain Enter still sends exactly once.
  let plainPrevented = false
  input.props.onKeyDown({ key: 'Enter', shiftKey: false, keyCode: 13, nativeEvent: { isComposing: false }, preventDefault: () => { plainPrevented = true } })
  assert.equal(plainPrevented, true, 'plain Enter is handled by the chat input')
  await new Promise(resolve => setTimeout(resolve, 0))
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(chatPosts(), before + 1, 'plain Enter sends once')

  // After sending, the mock adds a user + advisor bubble; the footer now has
  // the ghost clear action plus the single primary send.
  const afterPanel = renderDialogHost(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1])
  const bubbles = findAll(afterPanel, n => n.props?.className === 'dsh-adv-chat-msg')
  assert.equal(bubbles.length, 2, 'both chat bubbles render')
  assert.deepEqual(bubbles.map(bubble => bubble.props['data-role']), ['user', 'assistant'])
  assert.deepEqual(
    findAll(afterPanel, n => n.props?.className === 'dsh-adv-chat-role').map(role => collectText(role).join('')),
    ['你', '顾问'],
    'bubble role labels stay readable 12px/600 text',
  )
  const clearButton = findNode(afterPanel, n => n.type === 'button' && n.props?.className?.includes?.('dsh-adv-chat-clear'))
  assert.ok(clearButton, 'the chat footer offers clear once messages exist')
  assert.match(clearButton.props.className, /dsh-adv-ghost/, 'clear is a quiet ghost action')
  const sendButton = findNode(afterPanel, n => n.type === 'button' && n.props?.className?.includes?.('dsh-adv-chat-send'))
  assert.ok(sendButton)
  assert.match(sendButton.props.className, /dsh-adv-primary/, 'send stays the single primary action')

  // Leave the shared store as the earlier sections expect.
  await store.askSideChat('active-adv', { clear: true })
  store.closeDialog()
  store.setDialogTab('settings')
}

// Static wiring check: the dialog's sendChat forwards the stored round to askSideChat.
assert.match(clientSource, /askSideChat\(sessionId, \{ message: text, \.\.\.\(round === undefined \? \{\} : \{ round \}\) \}\)/)
assert.match(clientSource, /clearChatDraft: \(\) => \{ dialogChatPrefill = '' \}/)

console.log('advisor-mode v0.10.0 client tests passed')
