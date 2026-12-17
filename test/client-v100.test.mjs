import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// ===========================================================================
// Client behavioural tests for the v1.0.0 surfaces (NEXT-20 restricted badge,
// NEXT-21 advisor-enabled presets). Runs client.js in a vm with stubbed React
// exactly like test/client.test.mjs, so regressions such as a sticky badge are
// caught by execution rather than regex matching.
// ===========================================================================
const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

let registeredModule
/** SSE listeners captured by the EventSource stub, keyed by event name. */
const sseListeners = new Map()
class EventSourceStub {
  constructor(url) { this.url = url; this.closed = false }
  addEventListener(name, fn) { sseListeners.set(name, fn) }
  close() { this.closed = true }
}
globalThis.EventSource = EventSourceStub

const windowStub = {
  __ModuleLoader__: { load(mod) { registeredModule = mod } },
  setInterval: () => 1,
  clearInterval: () => {},
  setTimeout: () => 1,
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
globalThis.window = windowStub
globalThis.document = documentStub
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })
globalThis.Notification = undefined

/** Responses keyed by session id. */
const responses = new Map()
let fetchCount = 0
globalThis.fetch = async (url) => {
  fetchCount += 1
  const urlText = String(url)
  const sid = decodeURIComponent(/sessionId=([^&]+)/.exec(urlText)?.[1] ?? '')
  const payload = typeof responses.get(sid) === 'function' ? responses.get(sid)(urlText) : responses.get(sid) ?? {}
  return { ok: true, status: 200, json: async () => payload }
}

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
    if (service === 'locale') return { getLocale: () => ({ active: 'zh-CN' }), subscribe: () => () => {} }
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
  if (typeof node.type === 'function') return collectText(node.type(node.props), acc)
  for (const child of node.children ?? []) collectText(child, acc)
  return acc
}
function findAll(node, predicate, acc = []) {
  if (node === null || node === undefined || typeof node === 'string') return acc
  if (Array.isArray(node)) { for (const child of node) findAll(child, predicate, acc); return acc }
  if (predicate(node)) acc.push(node)
  for (const child of node.children ?? []) findAll(child, predicate, acc)
  return acc
}
const headerReg = slotRegistrations.get('conversation.session.header.actions')
const heroReg = slotRegistrations.get('conversation.hero.options')
const dockReg = slotRegistrations.get('conversation.composer.dock')
const renderPill = (sessionId) => headerReg.component({ ...headerReg.opts.inject(sessionId) }).children[0].type(headerReg.component({ ...headerReg.opts.inject(sessionId) }).children[0].props)
const renderDock = (sessionId) => {
  const tree = dockReg.component({ ...dockReg.opts.inject(sessionId) })
  return tree.children[0].type(tree.children[0].props)
}

/** Emit an SSE event captured by the EventSource stub. */
function emitSse(name, data) {
  const listener = sseListeners.get(name)
  assert.equal(typeof listener, 'function', `SSE listener for ${name}`)
  listener({ data: JSON.stringify(data) })
}

const baseState = (overrides = {}) => ({
  active: true,
  isBlank: false,
  selection: { provider: 'mock', model: 'm4', reasoningEffort: 'high' },
  selectionScope: 'session',
  hasSessionOverride: true,
  intervention: 'hybrid',
  reviewEverySteps: 10,
  timeoutSeconds: 120,
  mainModel: 'other-main',
  mainProvider: 'mock',
  reviewGuidelinesScope: 'none',
  providers: [{ provider: 'mock', name: 'Mock', models: [{ model: 'm4', name: 'M4', efforts: ['low', 'high'], restricted: true }, { model: 'm5', name: 'M5', efforts: [] }] }],
  ...overrides,
})

// ===========================================================================
// NEXT-20: restricted badge renders on the pill, dialog and chat tab, and the
// running dock reports a restricted in-flight call.
// ===========================================================================
{
  const sid = 'restricted-adv'
  sessionsMap[sid] = { id: sid, blank: false, projectionValues: { agentPreset: 'advisor' } }
  responses.set(sid, baseState({ restricted: true, live: undefined }))
  await store.load(sid, false, true)
  store.retainEvents?.(sid) // events are subscribed by the next render below
  const pill = renderPill(sid)
  const tags = findAll(pill, node => node.props?.className === 'dsh-adv-pill-tag').map(node => collectText(node).join(''))
  assert.ok(tags.includes('受限'), `pill shows the restricted tag (tags=${tags.join(',')})`)
  assert.match(pill.props.title, /受限模式/)

  // Settings dialog: restricted warning + model-row badge.
  store.openDialog(sid, null)
  const hostEl = headerReg.component({ ...headerReg.opts.inject(sid) }).children[2]
  const panel = hostEl.type(hostEl.props)
  const warn = findAll(panel, node => node.props?.className === 'dsh-adv-warn dsh-adv-restricted-hint')
  assert.equal(warn.length, 1, 'the dialog shows the restricted-mode hint')
  assert.match(collectText(warn[0]).join(''), /受限模式/)
  // v1.3.1 (UI-14): the restricted notice moved into the slim header and stays
  // directly visible there (not hidden inside the collapsed 数据范围 details).
  const headNode = findAll(panel, node => node.props?.className === 'dsh-adv-head')[0]
  assert.ok(headNode, 'the dialog renders its header')
  assert.equal(findAll(headNode, node => node.props?.className === 'dsh-adv-warn dsh-adv-restricted-hint').length, 1, 'the restricted hint is visible in the header')
  // v1.3.0 (UI-01): model rows live on the dedicated model view, reached
  // from the one-line summary row in the settings overview.
  assert.equal(findAll(panel, node => node.props?.className === 'dsh-adv-badge' && collectText(node).join('') === '受限').length, 0, 'the overview no longer embeds the model catalogue')
  store.setDialogView('models')
  const modelPanel = headerReg.component({ ...headerReg.opts.inject(sid) }).children[2]
  const modelRendered = modelPanel.type(modelPanel.props)
  const badges = findAll(modelRendered, node => node.props?.className === 'dsh-adv-badge' && collectText(node).join('') === '受限')
  assert.ok(badges.length >= 1, 'restricted model row carries the badge on the model view')
  store.setDialogView('overview')

  // Chat tab hint.
  store.setDialogTab('chat')
  const chatHostEl = headerReg.component({ ...headerReg.opts.inject(sid) }).children[2]
  const chatPanel = chatHostEl.type(chatHostEl.props)
  const chatWarn = findAll(chatPanel, node => node.props?.className === 'dsh-adv-warn dsh-adv-restricted-hint')
  assert.equal(chatWarn.length, 1, 'the side-conversation tab shows the restricted hint')
  assert.match(collectText(chatWarn[0]).join(''), /不会附带仓库 Diff 或图片/)
  store.closeDialog()

  // Dock while running a restricted call (delivered through the SSE live event,
  // the same path a real running call takes).
  store.retainEvents?.(sid)
  emitSse('live', { live: { status: 'running', kind: 'periodic', provider: 'mock', model: 'm4', startedAt: Date.now(), restricted: true, updatedAt: Date.now() } })
  const dockTree = dockReg.component({ ...dockReg.opts.inject(sid) })
  const dock = dockTree.children[0].type(dockTree.children[0].props)
  assert.match(collectText(dock).join(''), /受限/)
}

// ===========================================================================
// NEXT-20 regression: after a restricted fallback call, the badge clears when
// the actual call is trusted again, and after switching to a trusted model.
// ===========================================================================
{
  const sid = 'fallback-adv'
  sessionsMap[sid] = { id: sid, blank: false, projectionValues: { agentPreset: 'advisor' } }
  // Selected route is trusted; an in-flight fallback is restricted.
  responses.set(sid, baseState({
    restricted: false,
    live: { status: 'running', kind: 'consult', provider: 'mock', model: 'm4', startedAt: Date.now(), updatedAt: Date.now(), restricted: true },
  }))
  await store.load(sid, false, true)
  // Opening the header pill mounts the SSE subscription for this session.
  const headerTree = headerReg.component({ ...headerReg.opts.inject(sid) })
  let pill = headerTree.children[0].type(headerTree.children[0].props)
  assert.match(pill.props.title, /受限模式/, 'running restricted fallback shows the restricted badge even when the selected route is trusted')
  // The call settles on the trusted backup/primary: the live event no longer carries restricted.
  emitSse('live', { live: { status: 'advice', kind: 'consult', provider: 'mock', model: 'm5', severity: 'major', summary: 'fix', updatedAt: Date.now() } })
  const settledTree = headerReg.component({ ...headerReg.opts.inject(sid) })
  pill = settledTree.children[0].type(settledTree.children[0].props)
  assert.doesNotMatch(pill.props.title, /受限模式/, 'the badge is not sticky after the call settles on a trusted route')
  assert.ok(!findAll(pill, node => node.props?.className === 'dsh-adv-pill-tag' && collectText(node).join('') === '受限').length)
  // A lite poll while a trusted review runs also keeps it clear.
  responses.set(sid, baseState({ restricted: false, live: { status: 'running', kind: 'periodic', provider: 'mock', model: 'm4', startedAt: Date.now(), updatedAt: Date.now() } }))
  await store.load(sid, false, false)
  const trustedTree = headerReg.component({ ...headerReg.opts.inject(sid) })
  const trustedPill = trustedTree.children[0].type(trustedTree.children[0].props)
  assert.doesNotMatch(trustedPill.props.title, /受限模式/, 'a trusted live call clears the previous restricted state')
  // A restricted SSE live event sets it again, a trusted one clears it.
  emitSse('live', { live: { status: 'running', kind: 'periodic', provider: 'mock', model: 'm4', startedAt: Date.now(), updatedAt: Date.now(), restricted: true } })
  let liveTree = headerReg.component({ ...headerReg.opts.inject(sid) })
  assert.match(liveTree.children[0].type(liveTree.children[0].props).props.title, /受限模式/)
  emitSse('live', { live: { status: 'running', kind: 'periodic', provider: 'mock', model: 'm5', startedAt: Date.now(), updatedAt: Date.now() } })
  liveTree = headerReg.component({ ...headerReg.opts.inject(sid) })
  assert.doesNotMatch(liveTree.children[0].type(liveTree.children[0].props).props.title, /受限模式/)
  // Switching to a trusted model through /select clears the selected-route flag.
  // (update() posts to /select; make the mock return the updated selection.)
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/api/advisor-mode/select')) {
      return { ok: true, status: 200, json: async () => ({ selection: { provider: 'mock', model: 'm5' }, selectionScope: 'session', hasSessionOverride: true, intervention: 'hybrid', reviewEverySteps: 10, reviewGuidelinesScope: 'none' }) }
    }
    return originalFetch(url, init)
  }
  responses.set(sid, baseState({ restricted: false, live: { status: 'advice', kind: 'consult', provider: 'mock', model: 'm5', severity: 'minor', summary: 'nit', updatedAt: Date.now() } }))
  await store.update(sid, { provider: 'mock', model: 'm5' })
  globalThis.fetch = originalFetch
  const updatedTree = headerReg.component({ ...headerReg.opts.inject(sid) })
  assert.doesNotMatch(updatedTree.children[0].type(updatedTree.children[0].props).props.title, /受限模式/, 'switching to a trusted model clears the badge')
}

// ===========================================================================
// NEXT-21: a non-advisor preset (PTC) that mounts the core is recognized from
// the Host's `advisorPresets` / `active`, and reverting to a non-advisor preset
// hides the widgets again.
// ===========================================================================
{
  const sid = 'ptc-1'
  sessionsMap[sid] = { id: sid, blank: false, projectionValues: { agentPreset: 'ptc' } }
  responses.set(sid, baseState({ active: true, preset: 'ptc', advisorPresets: ['advisor', 'ptc'], intervention: 'proactive', live: undefined }))
  await store.load(sid, false, true)
  const pill = renderPill(sid)
  assert.equal(pill?.type, 'button', 'a PTC session whose preset mounts the core renders the advisor pill')
  const status = store.sessionStatus(sid)
  assert.equal(status.active, true)
  // A session under a preset that does NOT mount the core stays inactive.
  const std = 'std-1'
  sessionsMap[std] = { id: std, blank: false, projectionValues: { agentPreset: 'standard' } }
  responses.set(std, baseState({ active: false, preset: 'standard', advisorPresets: ['advisor', 'ptc'], live: undefined }))
  await store.load(std, false, true)
  const stdTree = headerReg.component({ ...headerReg.opts.inject(std) })
  assert.equal(stdTree.children[0].type(stdTree.children[0].props), null, 'a preset without the core hides the advisor pill')
  // A session whose preset is not in the Host's list stays inactive.
  const other = 'creator-1'
  sessionsMap[other] = { id: other, blank: false, projectionValues: { agentPreset: 'creator' } }
  responses.set(other, baseState({ active: false, preset: 'creator', advisorPresets: ['advisor', 'ptc'], live: undefined }))
  await store.load(other, false, true)
  const otherTree = headerReg.component({ ...headerReg.opts.inject(other) })
  assert.equal(otherTree.children[0].type(otherTree.children[0].props), null)
  // A second PTC session is active purely from the known preset list before
  // its own fetch settles (zero-flicker on preset switch).
  const ptc2 = 'ptc-2'
  sessionsMap[ptc2] = { id: ptc2, blank: false, projectionValues: { agentPreset: 'ptc' } }
  assert.equal(store.sessionStatus(ptc2).active, true, 'known advisor-enabled preset is active immediately')
  sessionsMap['std-2'] = { id: 'std-2', blank: false, projectionValues: { agentPreset: 'standard' } }
  assert.equal(store.sessionStatus('std-2').active, false, 'other presets are not activated by the known list')
}

console.log('advisor-mode v1.0.0 client behaviour tests passed')
