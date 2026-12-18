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
    json: async () => {
      const thinking = urlText.includes('thinking-adv')
      const noCatalog = urlText.includes('no-catalog')
      return {
        active: !urlText.includes('std-1'),
        ...(urlText.includes('disabled-adv') ? { enabled: false } : {}),
        isBlank: urlText.includes('blank'),
        selection: { provider: 'mock', model: 'm4', reasoningEffort: urlText.includes('weird-adv') ? 'turbo' : 'high' },
        intervention: 'hybrid',
        reviewEverySteps: 10,
        // OPT-5: the dock states the configured limit, not a fixed five minutes.
        timeoutSeconds: 120,
        // OPT-1: the model selection still follows the global default while the
        // session overrides something else, so `selectionScope` alone is not the
        // right test for "this session has its own settings".
        selectionScope: urlText.includes('override-only') ? 'global' : 'session',
        mainModel: 'm4',
        mainProvider: 'mock',
        reviews: urlText.includes('empty-adv')
          ? { reviews: 0, noConcerns: 0, advised: 0, adoption: { total: 0, executed: 0, pending: 0, pendingBlockers: 0, rate: 0 }, recent: [] }
          : {
              reviews: 3, noConcerns: 2, advised: 1, blockers: 1, majors: 1, minors: 0,
              adoption: { total: 2, executed: 1, pending: 1, pendingBlockers: 1, rate: 50 },
              recent: [{ round: 2, kind: 'final', summary: 'Check the retry path', severity: 'blocker', body: 'Full advisor reply body.\nDetailed finding.', inputTokens: 900, outputTokens: 120, durationMs: 2100, model: 'm4' }],
            },
        requirements: urlText.includes('stale-req')
          ? { items: [{ id: 'R1', text: 'Keep the API backwards compatible', status: 'open', source: 'advisor' }], stale: true }
          : { items: [{ id: 'R1', text: 'Keep the API backwards compatible', status: 'open', source: 'advisor' }], stale: false },
        ...(rulesDisabled
          ? { reviewGuidelinesDisabled: true, reviewGuidelinesScope: 'session' }
          : urlText.includes('tpl-adv')
            ? { reviewGuidelines: '检查并发安全：竞态、重入、共享状态与取消后的清理。', reviewGuidelinesScope: 'global' }
            : { reviewGuidelines: 'Check concurrency safety.', reviewGuidelinesScope: 'global' }),
        hasSessionOverride: true,
        usage: { calls: 2, input: 1200, output: 300, cached: 0, thinking: 0, durationMs: 4200, unavailable: 0, truncated: 0 },
        // FEAT-4: the token budget pause and its UI warning line.
        ...(urlText.includes('budget-adv')
          ? { budgetPaused: true, budget: { paused: true, spent: 5000, limit: 4000 }, maxTaskTokens: 4000 }
          : {}),
        live: thinking
          // OPT-3: a thinking model that has produced no reasoning text yet must
          // still show the phase; the old inline branches dropped the line.
          ? {
              status: 'running',
              kind: 'periodic',
              provider: 'mock',
              model: 'm4',
              phase: 'thinking',
              reasoning: 0,
              progress: 0,
              startedAt: Date.now() - 40_000,
              updatedAt: Date.now(),
            }
          : urlText.includes('cancel-adv')
            ? { status: 'cancelled', kind: 'manual', provider: 'mock', model: 'm4', updatedAt: Date.now() }
            : { status: 'unavailable', kind: 'final', provider: 'mock', model: 'm4', summary: 'gateway down', updatedAt: Date.now() },
        // OPT-2: a lite poll can settle `ready` while the directory is absent.
        ...(noCatalog
          ? {}
          : {
              providers: [
                {
                  provider: 'mock',
                  name: 'Mock',
                  models: [
                    { model: 'm4', name: 'M4', efforts: ['low', 'high'], defaultEffort: 'high', contextWindow: 1_000_000, supportsImages: true },
                    { model: 'm4-mini', name: 'M4 Mini', efforts: ['off', 'max'], contextWindow: 128_000 },
                  ],
                },
                {
                  provider: 'mock2',
                  name: 'Mock Two',
                  models: [
                    { model: 'm5', name: 'M5', efforts: ['medium'], contextWindow: 200_000, restricted: true },
                  ],
                },
              ],
            }),
      }
    },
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
/** OPT-4: forwarded events the plugin subscribes to. */
const remoteListeners = new Map()
const remoteService = {
  $on(event, listener) {
    remoteListeners.set(event, listener)
    return () => remoteListeners.delete(event)
  },
}
const sessionsMap = {
  'blank-adv': { id: 'blank-adv', blank: true, projectionValues: { agentPreset: 'advisor' } },
  'active-adv': { id: 'active-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // OPT-1: only the intervention differs from the global default, so the
  // selection itself is still global while a session override exists.
  'override-only': { id: 'override-only', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // OPT-2: a lite poll can settle `ready` before the directory arrives.
  'no-catalog': { id: 'no-catalog', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // OPT-5: a second conversation with its own live banner.
  'banner-adv': { id: 'banner-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // OPT-3/OPT-5: a running call in the thinking phase with no reasoning text.
  'thinking-adv': { id: 'thinking-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  'sub-adv': { id: 'sub-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // FEAT-8: a session whose saved rules already contain one template line.
  'tpl-adv': { id: 'tpl-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // FEAT-1: a cancelled consultation banner; FEAT-4: a paused task budget.
  'cancel-adv': { id: 'cancel-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  'budget-adv': { id: 'budget-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // v0.9.0: a stale requirements list and a post-compaction audit status.
  'stale-req': { id: 'stale-req', blank: false, projectionValues: { agentPreset: 'advisor' } },
  'compact-adv': { id: 'compact-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  'std-1': { id: 'std-1', blank: true, projectionValues: { agentPreset: 'standard' } },
  // v1.3.0: a conversation whose advisor is explicitly switched off.
  'disabled-adv': { id: 'disabled-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // v1.3.0: an active conversation with no review history yet.
  'empty-adv': { id: 'empty-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
  // v1.3.2: an unknown future reasoning effort must pass through unchanged.
  'weird-adv': { id: 'weird-adv', blank: false, projectionValues: { agentPreset: 'advisor' } },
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
    if (service === 'remote') return remoteService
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
const store = window.__dshAdvisorStore

// 0. OPT-3: the store owns the single locale subscription; `apply` must not add
// a second one (it used to bind the same service twice and re-render twice).
assert.equal(localeListeners.size, 1, 'the locale service is subscribed exactly once')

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
assert.match(dialogText, /审阅历史/)
assert.match(dialogText, /Check the retry path/)
// FEAT-7: history entries expand to the full body with severity/trigger/tokens.
assert.match(dialogText, /Full advisor reply body\.\nDetailed finding\./)
assert.match(dialogText, /交付复核/)
assert.match(dialogText, /阻断/)
assert.match(dialogText, /in 900 · out 120/)
// NEXT-2: adoption is visible.
assert.match(dialogText, /采纳率: 1\/2 \(50%\)/)
assert.match(dialogText, /1 阻断/)
// NEXT-3: the anchored requirements list and its editor are shown.
assert.match(dialogText, /锚定需求清单 \(1\)/)
assert.match(dialogText, /Keep the API backwards compatible/)
const intervalInput = findNode(dialogPanel, node => node.type === 'input' && node.props?.type === 'number')
assert.ok(intervalInput, 'a custom review interval input is rendered')
// v1.3.0 (UI-01): the model catalogue is a dedicated view reached from the
// one-line model summary row; it is no longer mixed into the first screen.
assert.equal(panelHas(dialogPanel, 'dsh-adv-list'), false, 'the overview does not render the model list')
const modelSummary = findNode(dialogPanel, node => node.props?.['data-adv-open-models'] === true)
assert.ok(modelSummary, 'the overview renders the model summary row')
modelSummary.props.onClick()
assert.equal(store.getDialogView(), 'models', 'clicking the model summary opens the model view')
const modelPanel = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].type(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].props)
const modelText = collectText(modelPanel).join('|')
assert.match(modelText, /选择顾问模型/)
assert.match(modelText, /mock \/ m4/)
assert.match(modelText, /默认/)
assert.match(modelText, /^.*M4|M4/, 'the model list is rendered')
assert.ok(findNode(modelPanel, node => node.props?.['data-adv-index'] !== undefined), 'model rows are present in the model view')
const backButton = findNode(modelPanel, node => node.props?.['data-adv-back'] === true)
assert.ok(backButton, 'the model view has a back button')
backButton.props.onClick()
assert.equal(store.getDialogView(), 'overview', 'the back button returns to the overview')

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

// 5d. FEAT-8: the review-rules editor offers one-click templates; toggling a
// chip adds exactly that rule line to the draft and pressing it again removes
// it, without touching a line the user wrote.
const chips = [
  findNode(dialogPanel, node => node.props?.['data-chip'] === 'minimal'),
  findNode(dialogPanel, node => node.props?.['data-chip'] === 'concurrency'),
  findNode(dialogPanel, node => node.props?.['data-chip'] === 'compat'),
  findNode(dialogPanel, node => node.props?.['data-chip'] === 'security'),
]
assert.ok(chips.every(chip => chip !== undefined), 'all four rule templates are rendered')
assert.ok(chips.every(chip => chip.props['aria-pressed'] === false), 'none is applied by default')
assert.match(collectText(dialogPanel).join('|'), /常用模板/)

// The template handler writes the draft through the textarea's onChange path;
// invoke it so the branch runs, then check a session whose saved rules already
// contain one template line renders that chip as pressed.
chips[1].props.onClick()

await primeDockState('tpl-adv')
const tplPillTree = headerReg.component({ ...headerReg.opts.inject('tpl-adv') })
const tplPill = tplPillTree.children[0].type(tplPillTree.children[0].props)
tplPill.props.onClick()
await new Promise(resolve => setTimeout(resolve, 0))
const tplHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
const tplPanel = tplHost.type(tplHost.props)
const tplConcurrencyChip = findNode(tplPanel, node => node.props?.['data-chip'] === 'concurrency')
assert.ok(tplConcurrencyChip, 'the concurrency chip is rendered for the session')
assert.equal(tplConcurrencyChip.props['aria-pressed'], true, 'a template already present in the saved rules shows as applied')
const tplMinimalChip = findNode(tplPanel, node => node.props?.['data-chip'] === 'minimal')
assert.equal(tplMinimalChip.props['aria-pressed'], false)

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

/** v1.3.0 helpers: every matching node, and whether a class is present. */
function findNodes(node, predicate, acc = []) {
  if (node === null || node === undefined || typeof node === 'string') return acc
  if (Array.isArray(node)) {
    for (const child of node) findNodes(child, predicate, acc)
    return acc
  }
  if (predicate(node)) acc.push(node)
  for (const child of node.children ?? []) findNodes(child, predicate, acc)
  return acc
}
function panelHas(node, className) {
  return findNode(node, item => item.props?.className === className) !== undefined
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
const dismissButton = findNode(dockRendered, node => typeof node.props?.className === 'string' && node.props.className.includes('dsh-adv-dock-close'))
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

// 7c. OPT-1: "follow the global default" keys off the session-override flag,
// not the selection scope — a session that only changed the intervention mode
// must still offer it.
const overridePillTree = headerReg.component({ ...headerReg.opts.inject('override-only') })
const overridePillEl = overridePillTree.children[0]
const overridePill = overridePillEl.type(overridePillEl.props)
overridePill.props.onClick()
await new Promise(resolve => setTimeout(resolve, 0))
const overridePanelHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
const overridePanel = overridePanelHost.type(overridePanelHost.props)
const overrideText = collectText(overridePanel).join('|')
assert.match(overrideText, /跟随全局默认/, 'a session override without a session selection still offers the reset')
// v1.3.0: the model list lives on its own view (UI-01); open it first.
store.setDialogView('models')
const overrideModelHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
const overrideModelPanel = overrideModelHost.type(overrideModelHost.props)
// OPT-6: a rendered row carries the flat index the scroll effect looks up.
assert.ok(
  findNode(overrideModelPanel, node => node.props?.['data-adv-index'] === 0) !== undefined,
  'model rows carry data-adv-index for scroll-into-view',
)

// 7d. OPT-2: a settled lite state without the model directory must show the
// loading line, never the misleading empty state.
const noCatalogPillTree = headerReg.component({ ...headerReg.opts.inject('no-catalog') })
const noCatalogPillEl = noCatalogPillTree.children[0]
const noCatalogPill = noCatalogPillEl.type(noCatalogPillEl.props)
noCatalogPill.props.onClick()
await new Promise(resolve => setTimeout(resolve, 0))
store.setDialogView('models')
const noCatalogPanelHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
const noCatalogPanel = noCatalogPanelHost.type(noCatalogPanelHost.props)
const noCatalogText = collectText(noCatalogPanel).join('|')
assert.match(noCatalogText, /正在读取模型目录/)
assert.doesNotMatch(noCatalogText, /没有可用的模型路由/)

// The /advisor command's option list loads the same shared state and can be
// awaited, so these dock renders are deterministic instead of racing a widget's
// own asynchronous mount.
async function primeDockState(sessionId) {
  await commands.get('advisor').ui.options({ sessionId })
}
function renderDock(sessionId) {
  const tree = dockReg.component({ ...dockReg.opts.inject(sessionId) })
  const el = tree.children[0]
  return el.type(el.props)
}

// 7e. OPT-5: dismissing a banner in one conversation must not hide another
// conversation's banner.
await primeDockState('banner-adv')
// One render to mount the widget and let its own full load settle, so the
// banner's timestamp is final before it is dismissed.
renderDock('banner-adv')
await new Promise(resolve => setTimeout(resolve, 0))
const bannerDock = renderDock('banner-adv')
assert.match(collectText(bannerDock).join('|'), /顾问暂不可用/)
const bannerDismiss = findNode(bannerDock, node => typeof node.props?.className === 'string' && node.props.className.includes('dsh-adv-dock-close'))
assert.ok(bannerDismiss, 'the live banner is dismissible')
bannerDismiss.props.onClick()
assert.equal(renderDock('banner-adv'), null, 'dismissing hides this conversation\'s banner')
// The other conversation keeps its own banner: dismissal is per session.
assert.match(collectText(renderDock('active-adv')).join('|'), /顾问暂不可用/)

// 7f. OPT-3 + OPT-5: the dock reuses one progress formatter (a thinking model
// with no reasoning text still shows its phase) and states the configured
// timeout instead of a hardcoded five minutes.
await primeDockState('thinking-adv')
const thinkingDock = renderDock('thinking-adv')
const thinkingDockText = collectText(thinkingDock).join('|')
assert.match(thinkingDockText, /思考中/)
assert.match(thinkingDockText, /单次最长 2 分钟/)
assert.doesNotMatch(thinkingDockText, /5 分钟/)

// 7g. OPT-4: preset and main-model changes refresh only the lite payload.
assert.ok(remoteListeners.has('agent-preset/selected'), 'preset changes are watched')
assert.ok(remoteListeners.has('model/selection'), 'main-model changes are watched')
const beforePresetEvent = fetchCalls.length
remoteListeners.get('agent-preset/selected')('active-adv')
await new Promise(resolve => setTimeout(resolve, 0))
const presetRefreshes = fetchCalls.slice(beforePresetEvent)
assert.ok(
  presetRefreshes.some(entry => entry.includes('sessionId=active-adv') && entry.includes('providers=0')),
  'a preset change must not re-fetch the model directory',
)
const beforeModelEvent = fetchCalls.length
remoteListeners.get('model/selection')('override-only', { provider: 'mock', model: 'm5' })
await new Promise(resolve => setTimeout(resolve, 0))
assert.ok(
  fetchCalls.slice(beforeModelEvent).some(entry => entry.includes('sessionId=override-only') && entry.includes('providers=0')),
  'a main-model switch refreshes the lite state',
)

// 7h. OPT-6: arrow-key navigation keeps the highlighted row in view.
assert.match(clientSource, /data-adv-index/, 'rows carry their flat index for scrolling')
assert.match(clientSource, /scrollIntoView\(\{ block: 'nearest' \}\)/)

// 7i. FEAT-1: the Dock shows a cancel button while a review runs, and clicking it
// posts to the loopback cancel route for that session.
{
  await primeDockState('thinking-adv')
  const runningDock = renderDock('thinking-adv')
  const cancelButton = findNode(runningDock, node => typeof node.props?.className === 'string' && node.props.className.includes('dsh-adv-dock-cancel'))
  assert.ok(cancelButton, 'the running dock renders a cancel button')
  assert.equal(cancelButton.children?.[0] ?? cancelButton.props?.children, '取消咨询')
  cancelButton.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(
    fetchCalls.some(entry => entry.startsWith('POST /api/advisor-mode/cancel')),
    'the cancel button posts to the cancel route',
  )
}

// 7j. FEAT-1: a cancelled consultation shows its own dismissible banner.
{
  await primeDockState('cancel-adv')
  renderDock('cancel-adv')
  await new Promise(resolve => setTimeout(resolve, 0))
  const cancelledDock = renderDock('cancel-adv')
  const cancelledText = collectText(cancelledDock).join('|')
  assert.match(cancelledText, /已取消本次顾问咨询/)
  const closeCancelled = findNode(cancelledDock, node => typeof node.props?.className === 'string' && node.props.className.includes('dsh-adv-dock-close'))
  assert.ok(closeCancelled, 'the cancelled banner is dismissible')
  closeCancelled.props.onClick()
  assert.equal(renderDock('cancel-adv'), null, 'dismissing hides the cancelled banner')
}

// 7k. FEAT-1: the header mounts a "review now" button beside the pill; clicking
// it posts to the review route without switching the mode.
{
  const reviewHeaderTree = headerReg.component({ ...headerReg.opts.inject('active-adv') })
  assert.equal(reviewHeaderTree.children.length, 3, 'pill + review button + dialog host')
  assert.equal(reviewHeaderTree.children[0].type(reviewHeaderTree.children[0].props).type, 'button', 'children[0] is still the pill')
  const reviewButtonEl = reviewHeaderTree.children[1].type(reviewHeaderTree.children[1].props)
  assert.equal(reviewButtonEl.type, 'button')
  assert.match(collectText(reviewButtonEl).join('|'), /立即审阅/)
  reviewButtonEl.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(
    fetchCalls.some(entry => entry.startsWith('POST /api/advisor-mode/review')),
    'the review button posts to the review route',
  )
  // A blank conversation has nothing to review: no header button there.
  const blankHeaderTree = headerReg.component({ ...headerReg.opts.inject('blank-adv') })
  assert.equal(blankHeaderTree.children[1].type(blankHeaderTree.children[1].props), null)
}

// 7l. v1.3.0 (UI-05): the dialog footer only keeps the single primary "Done"
// action; "review now" is reached from the header button and the advanced
// section keeps report export behind its text menu.
{
  await primeDockState('active-adv')
  const pillForFooter = headerReg.component({ ...headerReg.opts.inject('active-adv') }).children[0]
  pillForFooter.type(pillForFooter.props).props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  const reviewPanelHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
  const reviewPanel = reviewPanelHost.type(reviewPanelHost.props)
  const reviewFooter = findNode(reviewPanel, node => node.props?.className === 'dsh-adv-foot')
  assert.ok(reviewFooter, 'the dialog footer is rendered')
  const footerButtons = findNodes(reviewFooter, node => node.type === 'button')
  assert.equal(footerButtons.length, 1, 'the footer keeps exactly one button')
  assert.match(footerButtons[0].props.className, /dsh-adv-primary/, 'Done is the footer primary')
  assert.equal(collectText(footerButtons[0]).join(''), '完成')
  assert.equal(findNode(reviewFooter, node => node.props?.className === 'dsh-adv-btn dsh-adv-review-action'), undefined, 'review now is no longer duplicated in the footer')
  assert.equal(findNode(reviewFooter, node => node.props?.className === 'dsh-adv-btn dsh-adv-export-action'), undefined, 'export is no longer in the footer')
  const headerReview = headerReg.component({ ...headerReg.opts.inject('active-adv') }).children[1].type(headerReg.component({ ...headerReg.opts.inject('active-adv') }).children[1].props)
  assert.match(collectText(headerReview).join('|'), /立即审阅/, 'the header keeps the review-now entry')
}

// 7m. FEAT-1: /advisor lists the manual review row (and cancel only while running).
{
  const opts = await commands.get('advisor').ui.options({ sessionId: 'active-adv' })
  assert.ok(opts.some(o => o.id === '__review_now__'), 'the command offers review now')
  assert.ok(!opts.some(o => o.id === '__cancel_review__'), 'cancel is not offered when nothing runs')
  const thinkingOpts = await commands.get('advisor').ui.options({ sessionId: 'thinking-adv' })
  assert.ok(thinkingOpts.some(o => o.id === '__cancel_review__'), 'the command offers cancel while a review runs')
}

// 7n. FEAT-4: a paused token budget renders its warning line in the dialog.
{
  await primeDockState('budget-adv')
  const bPill = headerReg.component({ ...headerReg.opts.inject('budget-adv') }).children[0]
  bPill.type(bPill.props).props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  const bHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
  const bPanel = bHost.type(bHost.props)
  assert.match(collectText(bPanel).join('|'), /本任务顾问 Token 预算已达上限/)
}

// 8. The copy follows the DSH interface language, not just the browser hint.
localeActive = 'en-US'
for (const listener of localeListeners) listener()
const englishTree = heroReg.component({ ...heroReg.opts.inject('blank-adv') })
const englishHost = englishTree.children[1]
const englishPanel = englishHost.type(englishHost.props)
const englishText = collectText(englishPanel).join('|')
assert.match(englishText, /Advisor spend \(this task\)/)
assert.doesNotMatch(englishText, /本任务顾问用量/)

// 9. v0.9.0: requirements editor opens with the current items, saves through
// POST /api/advisor-mode/requirements and shows the stale badge; the compaction
// review kind has its own dock copy; the store seam is present.
{
  assert.ok(window.__dshAdvisorStore !== undefined, 'the store seam is available to the harness')
  const store = window.__dshAdvisorStore
  const postsBefore = fetchCalls.filter(entry => entry.startsWith('POST /api/advisor-mode/requirements')).length
  await store.updateRequirements('active-adv', [{ text: 'Keep the API backwards compatible.' }, { text: 'Add a retry with backoff.' }])
  const postsAfter = fetchCalls.filter(entry => entry.startsWith('POST /api/advisor-mode/requirements')).length
  assert.equal(postsAfter, postsBefore + 1, 'saving requirements posts to the new endpoint')
  // The fetch mock echoes HTTP 200 with a state document, which carries no
  // requirements field, so the merged view keeps whatever the route returned.
  assert.ok(store.sessionStatus('active-adv').requirements !== undefined)

  localeActive = 'zh-CN'
  for (const listener of localeListeners) listener()
  // Open the dialog through the active-session header pill, then render the
  // (blank) hero host that holds the open dialog.
  await primeDockState('active-adv')
  const reqHeader = headerReg.component({ ...headerReg.opts.inject('active-adv') })
  reqHeader.children[0].type(reqHeader.children[0].props).props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  const reqHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') })
  const reqPanel = reqHost.children[1].type(reqHost.children[1].props)
  const editButton = findNode(reqPanel, node => node.type === 'button' && collectText(node).join('') === '编辑')
  assert.ok(editButton, 'the requirements section has its own Edit button, not the rules save label')
  assert.equal(typeof editButton.props.onClick, 'function')
  editButton.props.onClick() // the stub's useState setter is a no-op; must not throw
  const reqText = collectText(reqPanel).join('|')
  assert.match(reqText, /Keep the API backwards compatible/, 'items are listed before editing')
  assert.equal(collectText(editButton).join(''), '编辑')
  // The save label exists in the plugin copy (the stub cannot re-render the edit state).
  assert.match(clientSource, /requirementsSave: '保存需求'/)
  assert.match(clientSource, /copy\.requirementsEdit/)

  // A session whose list was marked stale shows the indicator in the dialog.
  await store.load('stale-req', false, true).catch(() => {})
  await primeDockState('stale-req')
  const staleHeader = headerReg.component({ ...headerReg.opts.inject('stale-req') })
  staleHeader.children[0].type(staleHeader.children[0].props).props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  const staleHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') })
  const staleText = collectText(staleHost.children[1].type(staleHost.children[1].props)).join('|')
  assert.match(staleText, /锚定需求清单 \(1\) · 可能过期/)

  // Compaction dock copy (zh): running and clean statuses have their own text.
  store.injectLive('compact-adv', { status: 'running', kind: 'compaction', provider: 'mock', model: 'm4', phase: 'writing', startedAt: Date.now(), progress: 12, updatedAt: Date.now() })
  const dockReg2 = slotRegistrations.get('conversation.composer.dock')
  const cDock = dockReg2.component({ ...dockReg2.opts.inject('compact-adv') }).children[0]
  assert.match(collectText(cDock.type(cDock.props)).join('|'), /顾问核对压缩摘要中/)
  store.injectLive('compact-adv', { status: 'no_concerns', kind: 'compaction', provider: 'mock', model: 'm4', updatedAt: Date.now() })
  const cDock2 = dockReg2.component({ ...dockReg2.opts.inject('compact-adv') }).children[0]
  assert.match(collectText(cDock2.type(cDock2.props)).join('|'), /顾问压缩后核对：需求未丢失/)
}



// ---------------------------------------------------------------------------
// v1.3.0 (UI-01 ~ UI-07, UI-15): dialog skeleton behaviour.
// ---------------------------------------------------------------------------
{
  await primeDockState('active-adv')
  const headerTree130 = headerReg.component({ ...headerReg.opts.inject('active-adv') })
  headerTree130.children[0].type(headerTree130.children[0].props).props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  const panel = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].type(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].props)
  const text = collectText(panel).join('|')
  const dialog130 = findNode(panel, n => n.props?.className === 'dsh-adv-dialog')
  assert.ok(dialog130)
  assert.equal(dialog130.props['data-adv-view'], 'overview')

  // UI-03: fixed status summary with state, model, mode and interval + a switch.
  const statusbar = findNode(panel, n => n.props?.['data-adv-statusbar'] === true)
  assert.ok(statusbar, 'status summary bar exists')
  assert.equal(statusbar.props['data-enabled'], true)
  const statusText = collectText(statusbar).join('')
  assert.match(statusText, /顾问/)
  assert.match(statusText, /已开启/)
  assert.match(statusText, /M4/)
  assert.match(statusText, /混合/)
  assert.match(statusText, /每 10 步/)
  const switchButton = findNode(statusbar, n => n.props?.role === 'switch')
  assert.ok(switchButton, 'the enabled status bar carries an explicit switch')
  assert.equal(switchButton.props['aria-checked'], true)
  assert.equal(switchButton.props['aria-label'], '启用顾问')
  assert.match(switchButton.props.className, /dsh-adv-switch/)
  // Clicking the model summary in the status bar goes to the model view too.
  findNode(statusbar, n => n.props?.['data-adv-open-models'] === true).props.onClick()
  assert.equal(store.getDialogView(), 'models', 'the status-bar model summary opens the model view')
  store.setDialogView('overview')

  // UI-01: first screen carries only the slim decisions; secondary content is
  // inside the collapsed "Advanced & history" disclosure.
  const advanced = findNode(panel, n => n.props?.className === 'dsh-adv-advanced')
  assert.ok(advanced, 'advanced & history disclosure exists')
  assert.equal(advanced.type, 'details')
  const advancedSummary = findNode(advanced, n => n.type === 'summary')
  assert.ok(advancedSummary)
  assert.equal(collectText(advancedSummary).join(''), '高级与历史')
  assert.ok(findNode(advanced, n => n.props?.className === 'dsh-adv-advanced-body'))
  assert.ok(findNode(advanced, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-notify-toggle')), 'notifications live in the advanced section')
  assert.ok(findNode(advanced, n => n.props?.['data-chip'] === 'minimal'), 'rule templates live in the advanced section')
  assert.equal(findNode(panel, n => n.props?.className === 'dsh-adv-list'), undefined, 'the overview does not embed the model list')
  assert.ok(findNode(panel, n => n.props?.className === 'dsh-adv-model-row'), 'the summary row opens the model view')
  assert.ok(findNode(panel, n => n.props?.className === 'dsh-adv-intervals'), 'interval controls stay on the first screen')

  // UI-02: a single .dsh-adv-body, and no old scrolling controls pane.
  assert.equal(findNodes(panel, n => typeof n.props?.className === 'string' && n.props.className.split(' ').includes('dsh-adv-body')).length, 1)
  assert.equal(findNode(panel, n => n.props?.className === 'dsh-adv-controls'), undefined)

  // UI-04: exactly one primary button in this view (Done).
  const primaries = findNodes(panel, n => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.split(' ').includes('dsh-adv-primary'))
  assert.equal(primaries.length, 1, 'one primary per view')
  assert.match(primaries[0].props.className, /dsh-adv-done-action/)
  assert.equal(collectText(primaries[0]).join(''), '完成')
  const footer130 = findNode(panel, n => n.props?.className === 'dsh-adv-foot')
  assert.equal(findNodes(footer130, n => n.type === 'button').length, 1, 'the footer only keeps Done')

  // UI-06: no conflicting scope sentences on the same screen. The Host-mode
  // "also default" checkbox is covered by host-decouple tests; here (legacy
  // preset mode) a single helper sentence is shown.
  assert.match(text, /更改仅应用于此对话。/)
  assert.doesNotMatch(text, /同时设为新对话默认/)
  assert.doesNotMatch(text, /新对话默认启用顾问/)
  assert.doesNotMatch(text, /默认仅应用于当前对话/)
  assert.doesNotMatch(text, /对话前 · 将保存/)

  // UI-05: export is reachable by text from the advanced menu; the old footer
  // actions (review now / refresh / export) are gone from the footer.
  const moreTrigger = findNode(panel, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-more-trigger'))
  assert.ok(moreTrigger, 'export lives behind a text menu trigger')
  assert.ok(findNode(panel, n => n.props?.className === 'dsh-adv-btn dsh-adv-export-action'), 'export report stays reachable')

  // UI-07: enabled + model chosen in an active chat → chat tab is available.
  const chatTab = findNode(panel, n => n.props?.className === 'dsh-adv-tab dsh-adv-chat-tab')
  assert.ok(chatTab)
  assert.equal(chatTab.props['aria-disabled'], undefined)
  assert.equal(chatTab.props['aria-describedby'], undefined)
  assert.equal(findNode(panel, n => n.props?.className === 'dsh-adv-tab-reason'), undefined)

  // Switching view via the summary row.
  findNode(panel, n => n.props?.className === 'dsh-adv-model-row').props.onClick()
  assert.equal(store.getDialogView(), 'models')
  const modelPanel = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].type(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].props)
  assert.equal(findNode(modelPanel, n => n.props?.className === 'dsh-adv-dialog').props['data-adv-view'], 'models')
  assert.ok(findNode(modelPanel, n => n.type === 'input' && n.props?.type === 'search'), 'model view has the search field')
  const refresh = findNode(modelPanel, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-refresh-btn'))
  assert.ok(refresh, 'refresh is an icon button in the model view')
  assert.equal(refresh.props.title, '刷新模型')
  assert.equal(refresh.props['aria-label'], '刷新模型')
  const modelPrimaries = findNodes(modelPanel, n => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.split(' ').includes('dsh-adv-primary'))
  assert.equal(modelPrimaries.length, 1, 'the model view has a single primary (Done)')
  assert.match(modelPrimaries[0].props.className, /dsh-adv-done-action/)
  const modelFooter = findNode(modelPanel, n => n.props?.className === 'dsh-adv-foot')
  assert.equal(findNodes(modelFooter, n => n.type === 'button').length, 1)
  findNode(modelPanel, n => n.props?.['data-adv-back'] === true).props.onClick()
  assert.equal(store.getDialogView(), 'overview')

  // v1.3.0 fix: toggling the switch off from the model view must not be a
  // silent no-op — the dialog returns to the overview where the confirmation
  // banner lives (the banner itself is covered by host-decouple's stateful VM).
  findNode(panel, n => n.props?.className === 'dsh-adv-model-row').props.onClick()
  assert.equal(store.getDialogView(), 'models')
  const modelPanelForSwitch = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].type(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].props)
  const switchInModels = findNode(modelPanelForSwitch, n => n.props?.role === 'switch')
  assert.ok(switchInModels, 'the status-bar switch stays visible on the model view')
  switchInModels.props.onClick()
  assert.equal(store.getDialogView(), 'overview', 'toggling off from the model view returns to the overview for confirmation')
}

// v1.3.0 fix: an active conversation without review history still exposes the
// export menu beside the 审阅历史 label inside the advanced section.
{
  await primeDockState('empty-adv')
  store.openDialog('empty-adv', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  const emptyPanel = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].type(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].props)
  const historyRow = findNode(emptyPanel, n => n.props?.className === 'dsh-adv-history-row')
  assert.ok(historyRow, 'the history row is rendered even without history')
  assert.ok(findNode(historyRow, n => n.props?.className === 'dsh-adv-recent-title'), 'a plain 审阅历史 label replaces the empty history details')
  const moreMenu = findNode(historyRow, n => n.props?.className === 'dsh-adv-more')
  assert.ok(moreMenu, 'the export menu is rendered next to the label')
  assert.ok(findNode(moreMenu, n => n.props?.className === 'dsh-adv-btn dsh-adv-export-action'), 'export report is reachable without prior review history')
  store.closeDialog()
}

// v1.3.0: closed-state CTA, single-primary rule and the explained chat tab.
{
  await primeDockState('disabled-adv')
  // A disabled chat has no header pill: open via the model-menu entry, which
  // calls the same store.openDialog as the other entry points.
  store.openDialog('disabled-adv', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  const panelOff = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].type(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].props)
  const statusOff = findNode(panelOff, n => n.props?.['data-adv-statusbar'] === true)
  assert.ok(statusOff, 'closed status bar exists')
  assert.equal(statusOff.props['data-enabled'], false)
  const offStatusText = collectText(statusOff).join('')
  assert.match(offStatusText, /顾问/)
  assert.match(offStatusText, /未开启/)
  const cta = findNode(statusOff, n => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-enable-cta'))
  assert.ok(cta, 'closed state shows the real primary enable action')
  assert.match(cta.props.className, /dsh-adv-primary/)
  assert.equal(collectText(cta).join(''), '在此对话启用顾问')
  assert.equal(findNode(statusOff, n => n.props?.role === 'switch'), undefined, 'closed state uses the primary CTA, not a faded switch')
  const offPrimaries = findNodes(panelOff, n => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.split(' ').includes('dsh-adv-primary'))
  assert.equal(offPrimaries.length, 1, 'the enable action is the only primary while the advisor is off')
  assert.equal(offPrimaries[0], cta)
  const doneOff = findNode(panelOff, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-done-action'))
  assert.ok(doneOff)
  assert.doesNotMatch(doneOff.props.className, /dsh-adv-primary/, 'Done is not a second primary while the enable CTA is shown')

  // v1.3.0 fix: the status bar is shared by the overview and the model view,
  // so the closed-state CTA stays the only primary on the model view too.
  findNode(panelOff, n => n.props?.className === 'dsh-adv-model-row').props.onClick()
  assert.equal(store.getDialogView(), 'models')
  const panelOffModels = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].type(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].props)
  const offModelPrimaries = findNodes(panelOffModels, n => n.type === 'button' && typeof n.props?.className === 'string' && n.props.className.split(' ').includes('dsh-adv-primary'))
  assert.equal(offModelPrimaries.length, 1, 'the closed-state model view still has exactly one primary')
  assert.ok(offModelPrimaries[0].props.className.includes('dsh-adv-enable-cta'), 'the shared status-bar enable CTA is the single primary')
  const doneOffModels = findNode(panelOffModels, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-done-action'))
  assert.ok(doneOffModels, 'Done is still present on the model view')
  assert.doesNotMatch(doneOffModels.props.className, /dsh-adv-primary/, 'Done is not a second primary on the closed-state model view')
  findNode(panelOffModels, n => n.props?.['data-adv-back'] === true).props.onClick()
  assert.equal(store.getDialogView(), 'overview')

  // UI-07: the unavailable chat tab is explained and cannot be activated.
  const chatTabOff = findNode(panelOff, n => n.props?.className === 'dsh-adv-tab dsh-adv-chat-tab')
  assert.equal(chatTabOff.props['aria-disabled'], 'true')
  assert.equal(chatTabOff.props['aria-describedby'], 'dsh-adv-chat-tab-reason')
  const reason = findNode(panelOff, n => n.props?.id === 'dsh-adv-chat-tab-reason')
  assert.ok(reason, 'a visible reason explains the unavailable tab')
  assert.equal(collectText(reason).join(''), '启用顾问后可用于追问。')
  chatTabOff.props.onClick()
  assert.equal(store.getDialogTab(), 'settings', 'clicking the unavailable tab does not switch')

  // UI-06: legacy active chat explains the scope in one sentence only.
  const offText = collectText(panelOff).join('|')
  assert.match(offText, /更改仅应用于此对话。/)
  assert.doesNotMatch(offText, /同时设为新对话默认/)

  // UI-04: clicking the closed-state primary enables via the session scope.
  const beforeOff = fetchCalls.length
  cta.props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(fetchCalls.slice(beforeOff).some(entry => entry.startsWith('POST /api/advisor-mode/select')), 'the closed-state CTA enables the advisor')
}

// v1.3.0: a blank conversation explains why follow-up chat is unavailable;
// the zh/en dictionaries keep exactly the same keys (UI-07 / DoD copy parity).
{
  await primeDockState('blank-adv')
  store.openDialog('blank-adv', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  const blankPanel = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].type(heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1].props)
  const blankReason = findNode(blankPanel, n => n.props?.id === 'dsh-adv-chat-tab-reason')
  assert.ok(blankReason)
  assert.equal(collectText(blankReason).join(''), '开始对话后可用于追问。')
  store.closeDialog()

  const zhStart = clientSource.indexOf('      zh: {')
  const enStart = clientSource.indexOf('      en: {')
  const copyEnd = clientSource.indexOf('    let copy = copies', enStart)
  const keyRe = /^ {10}([a-zA-Z0-9_]+):/gm
  const zhKeys = [...clientSource.slice(zhStart, enStart).matchAll(keyRe)].map(m => m[1]).sort()
  const enKeys = [...clientSource.slice(enStart, copyEnd).matchAll(keyRe)].map(m => m[1]).sort()
  assert.deepEqual(zhKeys, enKeys, 'zh and en copy dictionaries keep the same keys')
}

// ---------------------------------------------------------------------------
// v1.3.1 (UI-08, UI-09, UI-10, UI-14, UI-16): visual scale & settings area.
// ---------------------------------------------------------------------------
{
  await primeDockState('active-adv')
  store.openDialog('active-adv', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  const host131 = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
  const panel131 = host131.type(host131.props)
  const text131 = collectText(panel131).join('|')

  // UI-14: slim header — one short sentence + 数据范围 disclosure with the full notice.
  const head131 = findNode(panel131, n => n.props?.className === 'dsh-adv-head')
  assert.ok(head131, 'dialog header exists')
  const scopeHelp = findNode(head131, n => n.props?.className === 'dsh-adv-scope-help')
  assert.ok(scopeHelp, '数据范围 disclosure lives in the header')
  assert.equal(scopeHelp.type, 'details')
  const scopeSummary = findNode(scopeHelp, n => n.type === 'summary')
  assert.ok(scopeSummary)
  const scopeSummaryText = collectText(scopeSummary).join('|')
  assert.match(scopeSummaryText, /顾问会审阅完整对话（含工具结果与图片），只给建议，不能改写文件或执行命令。/)
  assert.match(scopeSummaryText, /数据范围/)
  const fullDetail = findNode(scopeHelp, n => n.props?.className === 'dsh-adv-head-detail')
  assert.ok(fullDetail, 'the full data-scope notice is available inside the disclosure')
  assert.match(collectText(fullDetail).join('|'), /若选择自定义 Provider 或第三方模型，内容将发送给对应服务商/)
  assert.match(collectText(fullDetail).join('|'), /不能读写文件或执行命令/)
  // The old always-visible header paragraph is gone.
  assert.equal(findNodes(head131, n => n.type === 'p' && n.props?.className !== 'dsh-adv-head-detail').length, 0)

  // UI-10: three radio cards carry title + explanation; no old segmented row.
  const cards = findNodes(panel131, n => n.props?.role === 'radio')
  assert.equal(cards.length, 3, 'three intervention cards')
  const cardTitles = cards.map(card => collectText(findNode(card, n => n.props?.className === 'dsh-adv-mode-card-title')).join(''))
  assert.deepEqual(cardTitles, ['按需咨询', '定期审阅', '混合'])
  assert.deepEqual(cards.map(card => card.props['aria-checked']), [false, false, true], 'the current hybrid mode is checked')
  for (const card of cards) {
    assert.equal(typeof card.props.onClick, 'function')
    assert.ok(findNode(card, n => n.props?.className === 'dsh-adv-mode-card-desc'), 'each card embeds its description')
    assert.ok(findNode(card, n => n.props?.className === 'dsh-adv-mode-mark'), 'each card carries a selected marker')
  }
  assert.match(collectText(cards[2]).join('|'), /保留 consult_advisor 随时主动求助/)
  assert.equal((text131.match(/保留 consult_advisor 随时主动求助/g) ?? []).length, 1, 'the explanation lives only inside its card')
  assert.equal(clientSource.includes('.dsh-adv-seg-btn'), false, 'the old segmented mode controls are gone')

  // UI-10: the interval is one stepper (no preset row, no Apply, no inline width/font).
  const intervals131 = findNode(panel131, n => n.props?.className === 'dsh-adv-intervals')
  assert.ok(intervals131, 'the interval stepper is on the first screen')
  const intervalButtons = findNodes(intervals131, n => n.type === 'button')
  assert.equal(intervalButtons.length, 2, 'only the − / + stepper buttons remain')
  assert.deepEqual(intervalButtons.map(b => b.props['aria-label']), ['减少步数', '增加步数'])
  assert.equal(intervalButtons.some(b => collectText(b).join('') === '应用'), false, 'no separate Apply button')
  const stepperInput = findNode(intervals131, n => n.type === 'input' && n.props?.type === 'number')
  assert.ok(stepperInput, 'the numeric interval field stays')
  assert.equal(stepperInput.props.value, '10')
  assert.equal(stepperInput.props.style, undefined, 'the interval input has no inline width / font styles')
  assert.equal(stepperInput.props.className, 'dsh-adv-int-input')
  assert.equal(stepperInput.props['aria-label'], '巡检间隔')
  assert.equal(typeof stepperInput.props.onBlur, 'function', 'blur commits the typed interval')
  assert.equal(typeof stepperInput.props.onKeyDown, 'function', 'Enter commits the typed interval')
  assert.equal(clientSource.includes("fontSize: '11px'"), false, 'no inline 11px font remains')
  const beforeStep = fetchCalls.length
  intervalButtons[1].props.onClick()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(fetchCalls.slice(beforeStep).some(entry => entry.startsWith('POST /api/advisor-mode/select')), 'the + stepper button saves immediately')

  // UI-16: background notifications use the same switch language as the enable switch.
  const notifySwitch = findNode(panel131, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-notify-toggle'))
  assert.ok(notifySwitch, 'notification switch exists')
  assert.equal(notifySwitch.type, 'button')
  assert.equal(notifySwitch.props.role, 'switch')
  assert.equal(notifySwitch.props['aria-checked'], false)
  assert.equal(notifySwitch.props.disabled, true, 'unsupported notification permission disables the switch')
  const notifyLabel = findNode(panel131, n => n.props?.className === 'dsh-adv-switch-label')
  assert.equal(notifyLabel.type, 'label')
  assert.equal(collectText(notifyLabel).join(''), '后台通知')
  assert.equal(notifyLabel.props.htmlFor, notifySwitch.props.id, 'clicking the label targets the switch')
  const notifyStatus = findNode(panel131, n => n.props?.className === 'dsh-adv-notify-status')
  assert.match(collectText(notifyStatus).join(''), /当前浏览器不支持系统通知/)
  assert.equal(findNode(panel131, n => n.type === 'input' && n.props?.type === 'checkbox' && typeof n.props?.className === 'string' && n.props.className.includes('notify')), undefined, 'the native notify checkbox is gone')
  assert.equal((text131.match(/当前浏览器不支持系统通知/g) ?? []).length, 1, 'the permission state is shown once, independently')
}

// v1.3.1 (UI-16): with a granted permission the notification switch really toggles.
{
  const originalNotification = globalThis.Notification
  globalThis.Notification = Object.assign(function NotificationStub() {}, { permission: 'granted' })
  try {
    store.openDialog('active-adv', null)
    await new Promise(resolve => setTimeout(resolve, 0))
    const renderPanel = () => {
      const host = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
      return host.type(host.props)
    }
    let panelNotified = renderPanel()
    let notifySwitch = findNode(panelNotified, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-notify-toggle'))
    assert.equal(notifySwitch.props['aria-checked'], true, 'granted + enabled reads as on')
    assert.equal(notifySwitch.props.disabled, false)
    notifySwitch.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 0))
    assert.equal(store.notificationSettings().enabled, false, 'activating the switch turns notifications off')
    panelNotified = renderPanel()
    notifySwitch = findNode(panelNotified, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-notify-toggle'))
    assert.equal(notifySwitch.props['aria-checked'], false)
    notifySwitch.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 0))
    assert.equal(store.notificationSettings().enabled, true, 'activating the switch again turns notifications back on')
    panelNotified = renderPanel()
    const notifyLabelled = findNode(panelNotified, n => n.props?.className === 'dsh-adv-switch-label')
    assert.equal(notifyLabelled.props.htmlFor, findNode(panelNotified, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-notify-toggle')).props.id)
  } finally {
    await store.setNotificationsEnabled(false).catch(() => {})
    globalThis.Notification = originalNotification
  }
  store.closeDialog()
}

// ---------------------------------------------------------------------------
// v1.3.2 (UI-11, UI-12, UI-13): model picker experience.
// ---------------------------------------------------------------------------
{
  await primeDockState('active-adv')
  store.openDialog('active-adv', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  store.setDialogView('models')
  const renderHostPanel132 = () => {
    const host = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
    return host.type(host.props)
  }
  const modelPanel132 = renderHostPanel132()

  // UI-13: search affordance + result count (sticky rules asserted in the CSS block).
  const searchInput132 = findNode(modelPanel132, n => n.type === 'input' && n.props?.type === 'search')
  assert.ok(searchInput132)
  assert.equal(searchInput132.props['aria-label'], '搜索模型或提供方…')
  const searchField = findNode(modelPanel132, n => n.props?.className === 'dsh-adv-search-field')
  assert.ok(searchField, 'the search field wraps the input + icon + clear control')
  assert.ok(findNode(searchField, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-search-icon')), 'the search box carries a search icon')
  assert.equal(findNode(modelPanel132, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-search-clear')), undefined, 'the clear button only appears with a query')
  const countNode = findNode(modelPanel132, n => n.props?.className === 'dsh-adv-search-meta')
  assert.ok(countNode)
  assert.equal(collectText(countNode).join(''), '3 个模型 · 2 个提供方')
  assert.equal(countNode.props.role, 'status')
  assert.match(clientSource, /dsh-adv-search-clear/)
  assert.match(clientSource, /'aria-label': copy\.clearSearch/)
  assert.ok(clientSource.includes('dsh-adv-empty-icon'), 'empty / no-match states use a light icon')

  // UI-11: row de-noising, merged context badge, vision icon, radio selection.
  const m4Row = findNode(modelPanel132, n => n.props?.['data-adv-index'] === 0)
  assert.ok(m4Row)
  assert.equal(m4Row.props['aria-current'], true)
  const m4Text = collectText(m4Row).join('|')
  assert.match(m4Text, /M4/)
  assert.match(m4Text, /mock \/ m4/)
  assert.match(m4Text, /1M/)
  assert.doesNotMatch(m4Text, /大窗口·高用量/, 'the context badge no longer duplicates the large-context badge')
  assert.doesNotMatch(m4Text, /视觉/, 'vision is an icon, not a text badge')
  const m4Badges = findNodes(m4Row, n => n.props?.className === 'dsh-adv-badge')
  assert.equal(m4Badges.length, 1, 'a normal model row carries one context badge (plus at most the restricted safety badge)')
  assert.equal(collectText(m4Badges[0]).join(''), '1M')
  assert.equal(m4Badges[0].props.title, '大窗口·高用量')
  assert.equal(m4Badges[0].props.role, 'img')
  assert.equal(m4Badges[0].props['aria-label'], '1M · 大窗口·高用量')
  const visionMark = findNode(m4Row, n => n.props?.className === 'dsh-adv-vision-mark')
  assert.ok(visionMark, 'the vision capability is an icon')
  assert.equal(visionMark.props.role, 'img')
  assert.equal(visionMark.props['aria-label'], '视觉')
  assert.equal(visionMark.props.title, '视觉')
  const m4Radio = findNode(m4Row, n => n.props?.className === 'dsh-adv-radio')
  assert.equal(m4Radio.props['data-checked'], true)
  const m4MiniRow = findNode(modelPanel132, n => n.props?.['data-adv-index'] === 1)
  assert.equal(findNode(m4MiniRow, n => n.props?.className === 'dsh-adv-radio').props['data-checked'], false)
  assert.equal(findNode(m4MiniRow, n => n.props?.className === 'dsh-adv-vision-mark'), undefined)
  const m5Row = findNode(modelPanel132, n => n.props?.['data-adv-index'] === 2)
  const m5Badges = findNodes(m5Row, n => n.props?.className === 'dsh-adv-badge')
  assert.equal(m5Badges.length, 2, 'context badge + restricted safety badge only')
  assert.equal(m5Badges.filter(b => collectText(b).join('') === '受限').length, 1)
  assert.equal(findNode(m5Row, n => n.props?.className === 'dsh-adv-vision-mark'), undefined)

  // UI-12: Chinese effort labels everywhere; raw values survive in data-effort.
  const effortBtns = findNodes(modelPanel132, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-effort-btn'))
  assert.deepEqual(effortBtns.map(b => collectText(b).join('')), ['低', '高', '默认'])
  assert.deepEqual(effortBtns.map(b => b.props['data-effort']), ['low', 'high', undefined])
  assert.deepEqual(effortBtns.map(b => b.props['aria-pressed']), [false, true, false])
  assert.doesNotMatch(collectText(modelPanel132).join('|'), /推理强度:\|(off|low|high|max|medium)\b/)
  const pillHeader132 = headerReg.component({ ...headerReg.opts.inject('active-adv') })
  const pill132 = pillHeader132.children[0].type(pillHeader132.children[0].props)
  assert.match(collectText(pill132).join('|'), /M4 \(高\)/)
  assert.match(pill132.props.title, /M4 \(高\)/)
  assert.doesNotMatch(pill132.props.title, /\(high\)/)
  const menu132Host = modelReg.component({ ...modelReg.opts.inject('active-adv'), locked: false, dismiss: () => {} })
  const menu132 = menu132Host.type(menu132Host.props)
  assert.match(collectText(menu132).join('|'), /M4 · 高/)
  assert.doesNotMatch(collectText(menu132).join('|'), /M4 · high/)

  // Switching tabs drops the models sub-view (a hidden search query can never
  // swallow Escape on the chat tab).
  store.setDialogView('models')
  store.setDialogTab('chat')
  assert.equal(store.getDialogView(), 'overview', 'switching tabs resets the dialog sub-view')
  store.setDialogTab('settings')
  store.setDialogView('models')
  await new Promise(resolve => setTimeout(resolve, 0))

  // UI-12: unknown effort values fall back unchanged.
  await store.load('weird-adv', false, true).catch(() => {})
  const weirdPillTree = headerReg.component({ ...headerReg.opts.inject('weird-adv') })
  const weirdPill = weirdPillTree.children[0].type(weirdPillTree.children[0].props)
  assert.match(collectText(weirdPill).join('|'), /M4 \(turbo\)/, 'unknown effort values pass through unchanged')
  assert.match(weirdPill.props.title, /M4 \(turbo\)/)

  // UI-12: the English locale keeps the raw routing values.
  localeActive = 'en-US'
  for (const listener of localeListeners) listener()
  try {
    const enModelPanel = renderHostPanel132()
    const enEfforts = findNodes(enModelPanel, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-effort-btn'))
    assert.deepEqual(enEfforts.map(b => collectText(b).join('')), ['low', 'high', 'default'])
    assert.match(collectText(enModelPanel).join('|'), /3 models · 2 providers/)
    const enPillTree = headerReg.component({ ...headerReg.opts.inject('active-adv') })
    const enPill = enPillTree.children[0].type(enPillTree.children[0].props)
    assert.match(collectText(enPill).join('|'), /M4 \(high\)/)
    const enMenuHost = modelReg.component({ ...modelReg.opts.inject('active-adv'), locked: false, dismiss: () => {} })
    const enMenu = enMenuHost.type(enMenuHost.props)
    assert.match(collectText(enMenu).join('|'), /M4 · high/)
  } finally {
    localeActive = 'zh-CN'
    for (const listener of localeListeners) listener()
  }
  store.closeDialog()
}

// ---------------------------------------------------------------------------
// v1.2.2 layout regression, carried into v1.3.0 (UI-01/UI-02): the dialog is a
// fixed frame whose header/status bar/tabs/footer never shrink, and exactly
// one body scroll container (overview / model picker, or the chat message
// list) is active at a time. The model list keeps its full height inside that
// body instead of being squeezed by the settings section.
// ---------------------------------------------------------------------------
{
  const cssRule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\{([^}]*)\\}`).exec(clientSource)
    assert.ok(match, `missing CSS rule: ${selector}`)
    return match[1]
  }
  const dialogCss = cssRule('.dsh-adv-dialog')
  assert.match(dialogCss, /(?:^|;)height:min\([^)]*\)/, 'dialog has a definite height so flex children share space')
  assert.match(dialogCss, /flex-direction:column/)
  assert.match(dialogCss, /overflow:hidden/, 'dialog never scrolls itself')
  assert.doesNotMatch(dialogCss, /overflow-y:auto/)
  assert.match(dialogCss, /var\(--dsw-radius-lg\)/, 'dialog reuses the DSH radius scale')

  const bodyCss = cssRule('.dsh-adv-body')
  assert.match(bodyCss, /flex:1 1 0%/, 'the body takes the remaining height')
  assert.match(bodyCss, /min-height:0/)
  assert.match(bodyCss, /overflow-y:auto/, 'the body is the single scrolling pane')
  const overviewCss = cssRule('.dsh-adv-overview')
  assert.match(overviewCss, /padding:/)
  assert.doesNotMatch(overviewCss, /overflow/)
  assert.doesNotMatch(cssRule('.dsh-adv-models'), /overflow/)

  // v1.2.2 regression: the model list is no longer a constrained internal
  // scroller; it flows naturally and can never be squeezed to zero height.
  const listCss = cssRule('.dsh-adv-list')
  assert.doesNotMatch(listCss, /overflow/, 'the model list does not scroll on its own')
  assert.doesNotMatch(listCss, /max-height/)
  assert.doesNotMatch(listCss, /min-height/)
  assert.ok(!clientSource.includes('.dsh-adv-controls'), 'the old nested scrolling controls pane is removed')
  // The only overflow-y:auto rules in the dialog are the body and the chat list.
  const scrollers = [...clientSource.matchAll(/\.(dsh-adv-[a-z0-9-]+)\{[^}]*overflow(?:-y)?:auto/g)].map(m => m[1])
  assert.deepEqual([...new Set(scrollers)].sort(), ['dsh-adv-body', 'dsh-adv-chat-list'].sort(), 'only one body scroller can be mounted at a time')
  for (const selector of ['.dsh-adv-head', '.dsh-adv-statusbar', '.dsh-adv-tabs', '.dsh-adv-tab-reason', '.dsh-adv-search-wrap', '.dsh-adv-error', '.dsh-adv-foot']) {
    assert.match(cssRule(selector), /flex:none/, `${selector} must not shrink`)
  }
  const chatCss = cssRule('.dsh-adv-chat')
  assert.match(chatCss, /flex:1 1 0%/)
  assert.match(chatCss, /min-height:0/)
  assert.match(chatCss, /overflow:hidden/)
  const chatListCss = cssRule('.dsh-adv-chat-list')
  assert.match(chatListCss, /flex:1 1 0%/)
  assert.match(chatListCss, /overflow-y:auto/)
  assert.match(chatListCss, /max-height:none/)
  assert.match(cssRule('.dsh-adv-chat>*'), /flex-shrink:0/)

  // UI-04: a real primary variant; closed-state enable no longer looks disabled.
  const primaryCss = cssRule('.dsh-adv-primary')
  assert.match(primaryCss, /background:var\(--dsw-alias-button-primary-fill\)/)
  assert.match(primaryCss, /color:var\(--dsw-alias-label-primary-foreground\)/)
  assert.match(cssRule('.dsh-adv-primary:hover'), /button-primary-hover/)
  assert.match(cssRule('.dsh-adv-primary:focus-visible'), /outline:2px solid/)
  assert.match(cssRule('.dsh-adv-primary:disabled'), /opacity:/)
  assert.ok(!clientSource.includes('.dsh-adv-enable-toggle[aria-pressed=false]{opacity:.75}'), 'closed state is no longer faded')
  assert.match(cssRule('.dsh-adv-statusbar'), /display:flex/)
  assert.match(cssRule('.dsh-adv-status-main'), /white-space:nowrap/, 'status summary stays on one line')
  assert.match(cssRule('.dsh-adv-history-row>:first-child'), /flex:1 1 auto/, 'the history label/details stretch so the export menu stays right-aligned')
  assert.match(cssRule('.dsh-adv-more'), /margin-left:auto/, 'the export menu trigger is pinned to the right edge')
  assert.match(cssRule('.dsh-adv-models>*'), /flex-shrink:0/, 'model view children do not shrink inside the body scroller')
  assert.match(cssRule('.dsh-adv-switch'), /border-radius:999px/)
  assert.match(cssRule('.dsh-adv-switch[aria-checked=true]'), /background:var\(--dsw-alias-state-business-primary\)/)

  // UI-15: only defined DSH tokens are referenced, and their fallbacks are
  // gone so a misspelled token can no longer hide behind a hard-coded colour.
  assert.ok(!clientSource.includes('state-warning-primary'), 'the non-existent warning token is gone')
  assert.match(cssRule('.dsh-adv-warn'), /color:var\(--dsw-alias-state-warn-primary\)/)
  assert.ok(!/var\(--dsw-[a-z0-9-]+,\s*/.test(clientSource), 'defined DSH tokens carry no hard-coded fallback')

  // -------------------------------------------------------------------------
  // v1.3.1 (UI-08 / UI-09 / UI-10 / UI-14 / UI-16) static scale contracts.
  // -------------------------------------------------------------------------
  // UI-08: exactly four font sizes — 12 aux/badge, 13 body, 14 section, 20 title.
  const fontSizes = [...new Set([...clientSource.matchAll(/font-size:([0-9.]+)px/g)].map(m => m[1]))].sort((a, b) => Number(a) - Number(b))
  assert.deepEqual(fontSizes, ['12', '13', '14', '20'], 'the CSS uses the four-step type scale only')
  for (const selector of ['.dsh-adv-hint', '.dsh-adv-badge', '.dsh-adv-spend', '.dsh-adv-chat-role']) {
    assert.match(cssRule(selector), /font-size:12px/, `${selector} auxiliary text is 12px`)
    assert.doesNotMatch(cssRule(selector), /font-size:1[01]px/, `${selector} is no longer 10–11px`)
  }
  assert.match(cssRule('.dsh-adv-head h2'), /font-size:20px/)
  assert.match(cssRule('.dsh-adv-head h2'), /font-weight:600/)
  for (const selector of ['.dsh-adv-group h3', '.dsh-adv-section-label', '.dsh-adv-interval-label']) {
    assert.match(cssRule(selector), /font-size:14px/, `${selector} is a 14px section/group title`)
    assert.match(cssRule(selector), /font-weight:600/)
  }
  for (const selector of ['.dsh-adv-row', '.dsh-adv-head-detail', '.dsh-adv-model-row', '.dsh-adv-chat-msg', '.dsh-adv-tool-pre', '.dsh-adv-guidelines-area']) {
    assert.match(cssRule(selector), /font-size:13px/, `${selector} body text is 13px`)
    assert.match(cssRule(selector), /line-height:1.5/, `${selector} body line-height is 1.5`)
  }
  // UI-08 spacing: every padding / margin / gap pixel value sits on the 4px grid.
  for (const match of clientSource.matchAll(/(?:^|;|\{)((?:padding|margin|gap|row-gap|column-gap)(?:-[a-z]+)?):([^;}]+)/g)) {
    for (const px of match[2].matchAll(/([0-9.]+)px/g)) {
      assert.equal(Number(px[1]) % 4, 0, `${match[1]}:${match[2]} is off the 4px spacing grid`)
    }
  }
  // UI-09: only three DSH radius tokens + pill.
  const radii = [...clientSource.matchAll(/border-radius:([^;}]+)/g)].map(m => m[1].trim())
  const allowedRadii = new Set(['999px', 'var(--dsw-radius-sm)', 'var(--dsw-radius-md)', 'var(--dsw-radius-lg)', 'var(--dsw-radius-sm) var(--dsw-radius-sm) 0 0'])
  for (const radius of radii) assert.ok(allowedRadii.has(radius), `unexpected border-radius: ${radius}`)
  // UI-09: four button variants (secondary is .dsh-adv-btn) + size modifiers only.
  const btnCss = cssRule('.dsh-adv-btn')
  assert.match(btnCss, /min-height:32px/)
  assert.match(btnCss, /border-radius:var\(--dsw-radius-sm\)/)
  assert.match(cssRule('.dsh-adv-btn-sm'), /min-height:28px/)
  assert.match(cssRule('.dsh-adv-icon'), /min-height:32px/)
  assert.match(cssRule('.dsh-adv-icon'), /width:32px/)
  assert.match(cssRule('.dsh-adv-icon-sm'), /min-height:28px/)
  assert.match(cssRule('.dsh-adv-icon-sm'), /width:28px/)
  assert.match(cssRule('.dsh-adv-ghost'), /border-color:transparent/)
  assert.match(cssRule('.dsh-adv-primary'), /font-weight:600/)
  for (const legacy of ['.dsh-adv-int-btn{', '.dsh-adv-action-btn{', '.dsh-adv-effort-btn{', '.dsh-adv-dock-cancel{', '.dsh-adv-seg-btn{', '.dsh-adv-seg{', '.dsh-adv-close:hover']) {
    assert.ok(!clientSource.includes(legacy), `legacy standalone button style was removed: ${legacy}`)
  }
  assert.match(cssRule('.dsh-adv-dock-close'), /font-size:14px/, 'dock close only keeps a glyph-size modifier')
  // UI-10 / UI-14 / UI-16 static markers.
  assert.ok(!clientSource.includes("style: { width: '72px'"), 'the interval input no longer has inline width styles')
  assert.match(cssRule('.dsh-adv-mode-card'), /border-radius:var\(--dsw-radius-md\)/)
  assert.match(cssRule('.dsh-adv-int-input'), /width:56px/)
  assert.match(cssRule('.dsh-adv-int-input'), /font-size:13px/)
  assert.match(cssRule('.dsh-adv-scope-summary'), /display:flex/)
  assert.match(cssRule('.dsh-adv-switch-label'), /cursor:pointer/)

  // -------------------------------------------------------------------------
  // v1.3.2 (UI-11 / UI-12 / UI-13) static contracts.
  // -------------------------------------------------------------------------
  assert.match(cssRule('.dsh-adv-search-wrap'), /position:sticky/)
  assert.match(cssRule('.dsh-adv-search-wrap'), /top:0/)
  assert.match(cssRule('.dsh-adv-search-wrap'), /z-index:2/)
  assert.match(cssRule('.dsh-adv-group h3'), /position:sticky/)
  assert.match(cssRule('.dsh-adv-group h3'), /top:var\(--dsh-adv-sticky-top,81px\)/)
  assert.ok(clientSource.includes('--dsh-adv-sticky-top'), 'the sticky heading offset is driven by the measured search height')
  assert.match(cssRule('.dsh-adv-search-field'), /position:relative/)
  assert.match(cssRule('.dsh-adv-search-icon'), /position:absolute/)
  assert.match(cssRule('.dsh-adv-search-clear'), /position:absolute/)
  assert.match(cssRule('.dsh-adv-search-meta'), /font-size:12px/)
  assert.match(cssRule('.dsh-adv-row[aria-current=true]'), /box-shadow:inset 2px 0 0/)
  assert.match(cssRule('.dsh-adv-row-name'), /font-weight:600/)
  assert.match(cssRule('.dsh-adv-radio'), /border-radius:999px/)
  assert.match(cssRule('.dsh-adv-radio[data-checked=true]::after'), /background:var\(--dsw-alias-state-business-primary\)/)
  assert.ok(!clientSource.includes('.dsh-adv-check{'), 'the old checkmark-only selected marker is gone')
  assert.match(cssRule('.dsh-adv-vision-mark'), /width:16px/)
  assert.match(cssRule('.dsh-adv-empty'), /display:flex/)
  assert.match(cssRule('.dsh-adv-models'), /scroll-padding-top:calc\(var\(--dsh-adv-sticky-top,81px\) \+ 36px\)/, 'arrow-key scrolling keeps the highlighted row clear of the sticky search bar / group heading')
  // The shared effort dictionary exists in both locales (key parity test below covers keys).
  assert.match(clientSource, /effortNames: \{ off: '关闭', none: '关闭', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高' \}/)
}

console.log('advisor-mode client tests passed')
