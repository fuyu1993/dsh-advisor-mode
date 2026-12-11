import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

let registeredModule
const windowStub = {
  __ModuleLoader__: {
    load(mod) { registeredModule = mod },
  },
  setInterval: () => 1,
  clearInterval: () => {},
  setTimeout: (fn) => { fn(); return 1 },
  clearTimeout: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
}

const documentStub = {
  visibilityState: 'visible',
  body: {},
  head: { appendChild: () => {} },
  createElement: () => ({ setAttribute: () => {}, textContent: '', remove: () => {} }),
}

globalThis.window = windowStub
globalThis.document = documentStub
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })
const fetchCalls = []
globalThis.fetch = async (url, init) => {
  const urlText = String(url)
  fetchCalls.push(`${init?.method ?? 'GET'} ${urlText}`)
  // An active conversation can disable the review rules for itself; a blank
  // session follows the global rules.
  const rulesDisabled = urlText.includes('active-adv')
  return {
    ok: true,
    status: 200,
    json: async () => ({
      active: !urlText.includes('std-1'),
      isBlank: urlText.includes('blank'),
      selection: { provider: 'mock', model: 'm4', reasoningEffort: 'high' },
      intervention: 'hybrid',
      reviewEverySteps: 10,
      selectionScope: 'session',
      mainModel: 'm4',
      mainProvider: 'mock',
      reviews: { reviews: 3, noConcerns: 2, advised: 1, recent: [{ round: 2, kind: 'final', summary: 'Check the retry path' }] },
      ...(rulesDisabled
        ? { reviewGuidelinesDisabled: true, reviewGuidelinesScope: 'session' }
        : { reviewGuidelines: 'Check concurrency safety.', reviewGuidelinesScope: 'global' }),
      hasSessionOverride: true,
      usage: { calls: 2, input: 1200, output: 300, cached: 0, thinking: 0, durationMs: 4200, unavailable: 0, truncated: 0 },
      live: { status: 'unavailable', kind: 'final', provider: 'mock', model: 'm4', summary: 'gateway down', updatedAt: Date.now() },
      providers: [{ provider: 'mock', name: 'Mock', models: [{ model: 'm4', name: 'M4', efforts: ['low', 'high'] }] }],
    }),
  }
}

vm.runInThisContext(clientSource, { filename: 'client.js' })
assert.ok(registeredModule && registeredModule.id === '@fuyu1993/dsh-advisor-mode')

const ReactStub = {
  Fragment: Symbol('Fragment'),
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  // Run effects so registration/polling paths execute; cleanups are not needed
  // by these assertions and are deliberately dropped.
  useEffect: (fn) => {
    try {
      fn()
    } catch (error) {
      throw error
    }
  },
  useMemo: (fn) => fn(),
  useRef: (init) => ({ current: init }),
  useCallback: (fn) => fn,
}
const ReactDOMStub = {
  createPortal: (node) => node,
}

const plugin = registeredModule.factory((id) => {
  if (id === 'react') return ReactStub
  if (id === 'react-dom') return ReactDOMStub
  throw new Error(`Unexpected require: ${id}`)
})

const slotRegistrations = new Map()
const commands = new Map()
let listSubscribes = 0
let localeActive = 'zh-CN'
const localeListeners = new Set()
const sessionsMap = {
  'blank-adv': { id: 'blank-adv', blank: true, projectionValues: { agentPreset: 'advisor' } },
  'active-adv': { id: 'active-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  'sub-adv': { id: 'sub-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  'std-1': { id: 'std-1', blank: true, projectionValues: { agentPreset: 'standard' } },
}

const ctx = {
  slots: {
    inject(slotName, factory) { return factory() },
    register(opts, component) {
      slotRegistrations.set(opts.name, { opts, component })
      return () => slotRegistrations.delete(opts.name)
    },
  },
  effect(fn) { return fn() ?? (() => {}) },
  inject(deps, fn) {
    if (deps.includes('commandUi')) fn(ctx)
  },
  get(service) {
    if (service === 'commandUi') {
      return {
        register(spec) {
          commands.set(spec.name, spec)
          return () => commands.delete(spec.name)
        },
      }
    }
    if (service === 'locale') {
      return {
        getLocale: () => ({ active: localeActive }),
        subscribe: (fn) => { localeListeners.add(fn); return () => localeListeners.delete(fn) },
      }
    }
    if (service === 'sessions') {
      return {
        list: {
          getSnapshot: () => ({ byId: sessionsMap }),
          subscribe: () => { listSubscribes += 1; return () => {} },
        },
        subagentAddress(sid) {
          return sid === 'sub-adv' ? { rootId: 'active-adv' } : undefined
        },
      }
    }
    return undefined
  },
}

plugin.apply(ctx)

// 1. All expected slots and /advisor command are registered
assert.ok(slotRegistrations.has('conversation.hero.options'))
assert.ok(slotRegistrations.has('conversation.input.model.options'))
assert.ok(slotRegistrations.has('conversation.session.header.actions'))
assert.ok(slotRegistrations.has('conversation.composer.dock'))
assert.ok(slotRegistrations.has('tool.call.toolview'))
assert.ok(commands.has('advisor'))

// 2. /advisor command availability respects active preset and excludes subagents
const cmd = commands.get('advisor')
assert.equal(cmd.available({ sessionId: 'blank-adv' }), true)
assert.equal(cmd.available({ sessionId: 'active-adv' }), true)
assert.equal(cmd.available({ sessionId: 'sub-adv' }), false)
assert.equal(cmd.available({ sessionId: 'std-1' }), false)

const opts = await cmd.ui.options({ sessionId: 'blank-adv' })
assert.ok(opts.some(o => o.id === '__open_dialog__'))
assert.ok(opts.some(o => o.id === '__none__'))
assert.ok(opts.some(o => o.id === 'mock/m4'))

// 3. Slots render for advisor sessions (both hero & active) and hide for standard
const heroReg = slotRegistrations.get('conversation.hero.options')
const headerReg = slotRegistrations.get('conversation.session.header.actions')
const modelReg = slotRegistrations.get('conversation.input.model.options')

const heroTreeBlank = heroReg.component({ ...heroReg.opts.inject('blank-adv') })
const heroPillEl = heroTreeBlank.children[0]
assert.equal(heroPillEl.type(heroPillEl.props).type, 'button')

const heroTreeActive = heroReg.component({ ...heroReg.opts.inject('active-adv') })
assert.equal(heroTreeActive.children[0].type(heroTreeActive.children[0].props), null)

const headerTreeActive = headerReg.component({ ...headerReg.opts.inject('active-adv') })
assert.equal(headerTreeActive.children[0].type(headerTreeActive.children[0].props).type, 'button')

const modelElBlank = modelReg.component({ ...modelReg.opts.inject('blank-adv'), locked: false, dismiss: () => {} })
assert.equal(modelElBlank.type(modelElBlank.props).type, 'button')

const modelElStd = modelReg.component({ ...modelReg.opts.inject('std-1'), locked: false, dismiss: () => {} })
assert.equal(modelElStd.type(modelElStd.props), null)

const modelElSub = modelReg.component({ ...modelReg.opts.inject('sub-adv'), locked: false, dismiss: () => {} })
assert.equal(modelElSub.type(modelElSub.props), null)

// 4. Custom toolview renders both running and settled consult_advisor rows
const toolViewReg = slotRegistrations.get('tool.call.toolview')
const runningToolEl = toolViewReg.component({
  ...toolViewReg.opts.inject('active-adv'),
  block: { phase: 'start', args: { text: () => 'Check edge cases?' } },
  useDisclosure: () => ({ expanded: false, toggle: () => {} }),
})
const runningRendered = runningToolEl.type(runningToolEl.props)
assert.equal(runningRendered.type, 'div')

const settledToolEl = toolViewReg.component({
  ...toolViewReg.opts.inject('active-adv'),
  block: {
    kind: 'tool-result',
    call: { argsRaw: '{"question":"Check edge cases?"}' },
    content: [{ type: 'text', text: 'Advisor · mock / m4 · round 1\n\nLooks solid.' }],
  },
  useDisclosure: () => ({ expanded: true, toggle: () => {} }),
})
const settledRendered = settledToolEl.type(settledToolEl.props)
assert.equal(settledRendered.type, 'div')

// 5. The pill opens the shared settings dialog, and the dialog renders the
//    spend line and the same-model hint from Host-reported state.
function collectText(node, acc = []) {
  if (node === null || node === undefined) return acc
  if (typeof node === 'string') {
    acc.push(node)
    return acc
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, acc)
    return acc
  }
  for (const child of node.children ?? []) collectText(child, acc)
  return acc
}

const panelPill = heroTreeBlank.children[0].type(heroTreeBlank.children[0].props)
panelPill.props.onClick()
await new Promise(resolve => setTimeout(resolve, 0))
const dialogTree = heroReg.component({ ...heroReg.opts.inject('blank-adv') })
const dialogHostEl = dialogTree.children[1]
const dialogPanel = dialogHostEl.type(dialogHostEl.props)
assert.equal(dialogPanel.type, 'div')
assert.equal(dialogPanel.props.className, 'dsh-adv-overlay')
const dialogText = collectText(dialogPanel).join('|')
assert.match(dialogText, /本任务顾问用量/)
assert.match(dialogText, /次调用/)
assert.match(dialogText, /与当前主模型相同/)
assert.match(dialogText, /本任务审阅/)
assert.match(dialogText, /近期建议/)
assert.match(dialogText, /Check the retry path/)
assert.match(dialogText, /默认/)
const intervalInput = findNode(dialogPanel, node => node.type === 'input' && node.props?.type === 'number')
assert.ok(intervalInput, 'a custom review interval input is rendered')

// 5b. FIX-1: the review stats read `noConcerns` (the field the runtime actually
// writes); a `concerns` typo used to render `undefined` here.
assert.match(dialogText, /2 无问题/)
assert.doesNotMatch(dialogText, /undefined/)

// 5c. FIX-2: the dialog renders the review-rules editor and seeds it with the
// saved rules; the session-scope "follow global" action is present.
assert.match(dialogText, /自定义审阅规则/)
assert.match(dialogText, /已启用/)
const guidelinesArea = findNode(dialogPanel, node => node.type === 'textarea')
assert.ok(guidelinesArea, 'the review rules editor is rendered')
assert.equal(guidelinesArea.props.value, 'Check concurrency safety.')
assert.match(dialogText, /保存规则/)

// 6. A failed automatic review surfaces in the dock and can be dismissed.
function findNode(node, predicate) {
  if (node === null || node === undefined || typeof node === 'string') return undefined
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findNode(child, predicate)
      if (hit !== undefined) return hit
    }
    return undefined
  }
  if (predicate(node)) return node
  for (const child of node.children ?? []) {
    const hit = findNode(child, predicate)
    if (hit !== undefined) return hit
  }
  return undefined
}

const dockReg = slotRegistrations.get('conversation.composer.dock')
const dockTree = dockReg.component({ ...dockReg.opts.inject('active-adv') })
await new Promise(resolve => setTimeout(resolve, 0))
const dockEl = dockTree.children[0]
const dockRendered = dockEl.type(dockEl.props)
assert.equal(dockRendered.type, 'div')
const dockText = collectText(dockRendered).join('|')
assert.match(dockText, /顾问暂不可用/)
assert.match(dockText, /gateway down/)
const dismissButton = findNode(dockRendered, node => node.props?.className === 'dsh-adv-dock-close')
assert.ok(dismissButton, 'the unavailable banner must be dismissible')
dismissButton.props.onClick()
assert.equal(dockEl.type(dockEl.props), null, 'dismissing hides the stale banner')

// 7. Mounting costs stay bounded: a settled consultation card asks for the lite
// payload, and every component shares one session-list subscription.
assert.ok(
  fetchCalls.some(url => url.includes('sessionId=active-adv') && url.includes('providers=0')),
  'a settled tool card must load the lite state',
)
assert.ok(
  fetchCalls.some(url => url.includes('sessionId=blank-adv') && !url.includes('providers=0')),
  'the selector needs one full load for display names',
)
assert.equal(listSubscribes, 1, 'the session list is watched once, not once per component')

// 7b. An active conversation renders the rules editor with the "disabled here"
// badge and the session-scope "use global rules" action.
const activePill = headerTreeActive.children[0].type(headerTreeActive.children[0].props)
activePill.props.onClick()
await new Promise(resolve => setTimeout(resolve, 0))
// The hero host is the primary dialog host (registered first); it renders
// whichever session the opened pill belongs to.
const activeDialogTree = heroReg.component({ ...heroReg.opts.inject('blank-adv') })
const activeDialogHostEl = activeDialogTree.children[1]
const activeDialogPanel = activeDialogHostEl.type(activeDialogHostEl.props)
assert.equal(activeDialogPanel.type, 'div')
const activeDialogText = collectText(activeDialogPanel).join('|')
assert.match(activeDialogText, /自定义审阅规则/)
assert.match(activeDialogText, /本会话已禁用/)
assert.match(activeDialogText, /跟随全局规则/)
const inheritButton = findNode(activeDialogPanel, node =>
  node.type === 'button' && node.children?.[0] === '跟随全局规则')
assert.ok(inheritButton, 'the session can restore the global review rules')
inheritButton.props.onClick()
await new Promise(resolve => setTimeout(resolve, 0))
assert.ok(
  fetchCalls.some(entry => entry.startsWith('POST /api/advisor-mode/select')),
  'restoring inheritance posts a session update',
)

// 8. The copy follows the DSH interface language, not just the browser hint.
localeActive = 'en-US'
for (const listener of localeListeners) listener()
const englishTree = heroReg.component({ ...heroReg.opts.inject('blank-adv') })
const englishHost = englishTree.children[1]
const englishPanel = englishHost.type(englishHost.props)
const englishText = collectText(englishPanel).join('|')
assert.match(englishText, /Advisor spend \(this task\)/)
assert.doesNotMatch(englishText, /本任务顾问用量/)

console.log('advisor-mode client tests passed')
