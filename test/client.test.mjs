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
              recent: [
                { round: 2, kind: 'final', summary: 'Check the retry path', severity: 'blocker', body: 'Full advisor reply body.\nDetailed finding.', inputTokens: 900, outputTokens: 120, durationMs: 2100, model: 'm4' },
                { round: 1, kind: 'manual', summary: 'A minor nit', severity: 'minor', body: 'Rename the helper.', inputTokens: 300, outputTokens: 20, durationMs: 500, model: 'm4' },
                { round: 3, kind: 'final', summary: 'No body advice', severity: 'major' },
                { round: 4, kind: 'final', summary: 'Clean with no concerns', severity: 'none', noConcerns: true, body: 'Nothing to change.' },
                { round: 5, kind: 'final', summary: 'Clean without the flag', severity: 'none' },
                { round: 0, kind: 'final', summary: 'Round guard entry', severity: 'major', body: 'Guard body.' },
              ],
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
assert.ok(slotRegistrations.has('conversation.input.dock'))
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

// v1.3.4 (UI-20): a running card is a spinner + loading placeholders, with no
// feedback actions until the advisor has actually settled.
assert.equal(runningRendered.props['data-state'], 'running')
assert.equal(runningRendered.props['aria-busy'], true)
assert.equal(collectText(findNode(runningRendered, n => n.props?.className === 'dsh-adv-tool-badge')).join(''), '审阅中')
assert.ok(findNode(runningRendered, n => n.type?.name === 'SpinnerGlyph'), 'the running card uses the shared spinner, not the old pulsing dot')
assert.equal(findNode(runningRendered, n => n.props?.className === 'dsh-adv-dot'), undefined)
assert.ok(findNode(runningRendered, n => n.props?.className === 'dsh-adv-tool-loading'), 'the running card shows a loading placeholder')
assert.ok(findNode(runningRendered, n => n.props?.className === 'dsh-adv-tool-skeleton'), 'the placeholder has skeleton lines')
assert.equal(findNode(runningRendered, n => n.props?.className === 'dsh-adv-tool-actions'), undefined, 'running cards expose no feedback actions')
assert.ok(findNode(runningRendered, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-tool-meta')).children.join('').includes('Check edge cases?'), 'the running meta still carries the question')

// Settled: the header gets a conclusion badge and the advice keeps its body.
assert.equal(settledRendered.props['data-state'], 'done')
assert.equal(collectText(findNode(settledRendered, n => n.props?.className === 'dsh-adv-tool-badge')).join(''), '已回复')
assert.ok(findNode(settledRendered, n => n.props?.className === 'dsh-adv-tool-body'), 'an expanded settled card keeps the advice body')

// Severity comes from the tool header first; a BLOCKER header gets a red
// semantic stripe state and a localized badge. Feedback actions are outside
// the collapsed body, so a completed card is actionable without expanding it.
const blockerToolEl = toolViewReg.component({
  ...toolViewReg.opts.inject('active-adv'),
  block: {
    kind: 'tool-result',
    call: { argsRaw: '{"question":"Check the retry path"}' },
    content: [{ type: 'text', text: 'Advisor · mock / m4 · round 2 · BLOCKER\n\nFull advisor advice.' }],
  },
  useDisclosure: () => ({ expanded: false, toggle: () => {} }),
})
const blockerCard = blockerToolEl.type(blockerToolEl.props)
assert.equal(blockerCard.props['data-state'], 'blocker')
assert.match(collectText(findNode(blockerCard, n => n.props?.className === 'dsh-adv-tool-badge')).join(''), /阻断/)
assert.equal(findNode(blockerCard, n => n.props?.className === 'dsh-adv-tool-body'), undefined, 'the collapsed card shows no body')
assert.ok(findNode(blockerCard, n => n.props?.className === 'dsh-adv-tool-actions'), 'actions render outside the collapsed body')
assert.ok(findNode(blockerCard, n => n.type === 'button' && n.props?.['data-kind'] === 'adopt' && n.props?.['data-round'] === 2), 'adopt is visible without expanding')
assert.ok(findNode(blockerCard, n => n.type === 'button' && n.props?.['data-round'] === 2 && n.props?.className?.includes?.('dsh-adv-followup-btn')), 'ask is visible without expanding')

// Older settled output without a severity token still follows the review
// history for that round instead of falling back to a neutral badge.
await store.load('active-adv', false, true)
const historySeverityToolEl = toolViewReg.component({
  ...toolViewReg.opts.inject('active-adv'),
  block: {
    kind: 'tool-result',
    call: { argsRaw: '{"question":"Check the retry path"}' },
    content: [{ type: 'text', text: 'Advisor · mock / m4 · round 2\n\nAdvice without an inline grade.' }],
  },
  useDisclosure: () => ({ expanded: false, toggle: () => {} }),
})
const historySeverityCard = historySeverityToolEl.type(historySeverityToolEl.props)
assert.equal(historySeverityCard.props['data-state'], 'blocker')
assert.match(collectText(findNode(historySeverityCard, n => n.props?.className === 'dsh-adv-tool-badge')).join(''), /阻断/)

// Errored and cancelled cards are distinct conclusions and never offer feedback.
const unavailableToolEl = toolViewReg.component({
  ...toolViewReg.opts.inject('active-adv'),
  block: { kind: 'tool-result', call: { argsRaw: '{"question":"Check?"}' }, content: [{ type: 'text', text: 'Advisor unavailable: gateway down' }] },
  useDisclosure: () => ({ expanded: false, toggle: () => {} }),
})
const unavailableCard = unavailableToolEl.type(unavailableToolEl.props)
assert.equal(unavailableCard.props['data-state'], 'unavailable')
assert.match(collectText(findNode(unavailableCard, n => n.props?.className === 'dsh-adv-tool-badge')).join(''), /不可用/)
assert.equal(findNode(unavailableCard, n => n.type === 'button' && n.props?.['data-kind'] === 'adopt'), undefined)
const cancelledToolEl = toolViewReg.component({
  ...toolViewReg.opts.inject('active-adv'),
  block: { kind: 'tool-result', call: { argsRaw: '{"question":"Check?"}' }, content: [{ type: 'text', text: 'Advisor · mock / m4 · round 4\n\nAdvisor consultation was cancelled by the user. Continue with your own judgement.' }] },
  useDisclosure: () => ({ expanded: false, toggle: () => {} }),
})
const cancelledCard = cancelledToolEl.type(cancelledToolEl.props)
assert.equal(cancelledCard.props['data-state'], 'cancelled')
assert.match(collectText(findNode(cancelledCard, n => n.props?.className === 'dsh-adv-tool-badge')).join(''), /已取消/)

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
assert.match(dialogText, /输入 900 · 输出 120/)
assert.doesNotMatch(dialogText, /in 900 · out 120/, 'UI-25: Chinese history metadata uses localized input / output labels')
// UI-26: each round is rendered once, with its feedback buttons inlined.
const historyDetails = findNode(dialogPanel, node => node.props?.className === 'dsh-adv-recent')
assert.ok(historyDetails, 'the review history disclosure is rendered')
assert.equal(findNode(historyDetails, node => node.props?.className === 'dsh-adv-recent-actions'), undefined, 'UI-26: the duplicate recent-actions block is gone')
const recentEntries = findNodes(historyDetails, node => node.props?.className === 'dsh-adv-recent-entry' || node.props?.className === 'dsh-adv-recent-item')
assert.equal(recentEntries.length, 6, 'every history item renders exactly one entry')
const recentRecords = findNodes(historyDetails, node => node.props?.className === 'dsh-adv-recent-record')
assert.equal(recentRecords.length, 6, 'every history item renders one record wrapper')
const historyRowData = [
  [2, 'Check the retry path', true, true],
  [1, 'A minor nit', true, true],
  [3, 'No body advice', true, false],
  [4, 'Clean with no concerns', false, true],
  [5, 'Clean without the flag', false, false],
  [0, 'Round guard entry', false, true],
]
for (const [round, summary, actionable, hasBody] of historyRowData) {
  const label = `[${round}] ${summary}`
  const labelLeaves = collectText(historyDetails).filter(text => text === label)
  assert.equal(labelLeaves.length, 1, `UI-26: ${label} appears exactly once in the history`)
  const record = findNodes(historyDetails, node => node.props?.className === 'dsh-adv-recent-record' && collectText(node).join('').startsWith(label))[0]
  assert.ok(record, `history record for round ${round} is rendered`)
  const entry = findNode(record, node => node.props?.className === 'dsh-adv-recent-entry' || node.props?.className === 'dsh-adv-recent-item')
  assert.ok(entry, `history entry for round ${round} is rendered`)
  assert.equal(entry.type, hasBody ? 'details' : 'div', `round ${round} uses the expected entry container`)
  assert.equal(findNodes(entry, node => node.props?.className === 'dsh-adv-entry-actions').length, 0, `round ${round} keeps actions outside its collapsible details`)
  const actionGroups = findNodes(record, node => node.props?.className === 'dsh-adv-entry-actions')
  assert.equal(actionGroups.length, actionable ? 1 : 0, `round ${round} action group count matches actionability`)
  const feedbackButtons = findNodes(record, node => node.type === 'button' && node.props?.className?.includes?.('dsh-adv-feedback-btn'))
  assert.equal(feedbackButtons.length, actionable ? 2 : 0, `round ${round} exposes adopt / dismiss only when actionable`)
  const followupButtons = findNodes(record, node => node.type === 'button' && node.props?.className?.includes?.('dsh-adv-followup-btn'))
  assert.equal(followupButtons.length, actionable ? 1 : 0, `round ${round} exposes follow-up only when actionable`)
  if (actionable) {
    assert.deepEqual(feedbackButtons.map(node => node.props['data-kind']), ['adopt', 'dismiss'])
    assert.ok(feedbackButtons.every(node => node.props['data-round'] === round), 'data-round identifies the history round')
    assert.ok(followupButtons.every(node => node.props['data-round'] === round), 'follow-up keeps its data-round locator')
  }
}
const historyFeedbackButtons = findNodes(historyDetails, node => node.type === 'button' && node.props?.className?.includes?.('dsh-adv-feedback-btn'))
const actionableRounds = historyRowData.filter(([, , actionable]) => actionable).map(([round]) => round)
assert.equal(historyFeedbackButtons.length, actionableRounds.length * 2, 'adopt / dismiss count equals actionable rounds times two')
assert.deepEqual([...new Set(historyFeedbackButtons.map(node => node.props['data-round']))].sort((a, b) => a - b), [...actionableRounds].sort((a, b) => a - b), 'action buttons cover exactly the actionable rounds')
const historySummaries = findNodes(historyDetails, node => node.type === 'summary')
for (const summary of historySummaries) {
  assert.equal(findNodes(summary, node => node.type === 'button').length, 0, 'UI-26: no action button is nested inside a summary')
}
// NEXT-2: adoption is visible.
assert.match(dialogText, /采纳率: 1\/2 \(50%\)/)
assert.match(dialogText, /1 阻断/)
// NEXT-3: the anchored requirements list and its editor are shown.
assert.match(dialogText, /锚定需求清单 \(1\)/)
assert.match(dialogText, /Keep the API backwards compatible/)
const intervalInput = findNode(dialogPanel, node => node.type === 'input' && node.props?.type === 'number')
assert.ok(intervalInput, 'a custom review interval input is rendered')
assert.equal(intervalInput.props['aria-label'], '巡检间隔', 'v1.3.4 UI-21: the numeric input has an accessible name without placeholder')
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
assert.equal(guidelinesArea.props['aria-label'], '自定义审阅规则', 'v1.3.4 UI-21: the rules textarea is named beyond its placeholder')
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

const dockReg = slotRegistrations.get('conversation.input.dock')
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
  // v1.3.3 (UI-18): an icon-only ghost button keeps its accessible name + tooltip.
  assert.equal(reviewButtonEl.props['aria-label'], '立即审阅')
  assert.match(reviewButtonEl.props.title, /审阅当前进展/)
  assert.match(reviewButtonEl.props.className, /dsh-adv-ghost/)
  assert.match(reviewButtonEl.props.className, /dsh-adv-icon/)
  assert.ok(!reviewButtonEl.props.className.includes('dsh-adv-pill'), 'review now is no longer a second pill')
  assert.equal(collectText(reviewButtonEl).join(''), '', 'the icon button carries no visible label')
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
  assert.equal(headerReview.props['aria-label'], '立即审阅', 'the header keeps the review-now entry')
  assert.match(headerReview.props.title, /审阅当前进展/)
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
  const dockReg2 = slotRegistrations.get('conversation.input.dock')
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
// v1.3.3 (UI-17, UI-18, UI-19): runtime surfaces — pill three states, quiet
// review-now icon button, two-line semantic dock.
// ---------------------------------------------------------------------------
{
  // UI-17: off / on / running share one pill component but differ in text,
  // glyph and data-state (never colour alone). Off is a neutral ghost.
  sessionsMap['blank-disabled-adv'] = { id: 'blank-disabled-adv', blank: true, projectionValues: { agentPreset: 'advisor' } }
  await store.load('blank-disabled-adv', false, true)
  const offHero = heroReg.component({ ...heroReg.opts.inject('blank-disabled-adv') }).children[0]
  const offPill = offHero.type(offHero.props)
  assert.equal(offPill.type, 'button')
  assert.equal(offPill.props['data-state'], 'off')
  assert.equal(offPill.props['data-disabled'], true)
  assert.equal(offPill.props['data-running'], false)
  assert.match(collectText(offPill).join('|'), /顾问 · 已关闭/)
  assert.equal(offPill.children[0].type.name, 'PowerGlyph', 'off uses the power glyph')
  assert.equal(offPill.children[offPill.children.length - 1].props.className, 'dsh-adv-pill-chev', 'the pill ends with an expandable chevron')

  const onPillHost = headerReg.component({ ...headerReg.opts.inject('active-adv') })
  const onButton = onPillHost.children[0].type(onPillHost.children[0].props)
  assert.equal(onButton.props['data-state'], 'on')
  assert.equal(onButton.props['data-running'], false)
  assert.equal(onButton.children[0].type.name, 'AdvisorGlyph', 'on uses the active ring glyph')
  assert.match(collectText(onButton).join('|'), /M4 \(高\)/)
  const onTags = findNodes(onButton, n => n.props?.className === 'dsh-adv-pill-tag')
  assert.deepEqual(onTags.map(t => collectText(t).join('')), ['混合'], 'mode stays a small add-on badge')
  assert.equal(onButton.children[onButton.children.length - 1].props.className, 'dsh-adv-pill-chev')

  const runningPillHost = headerReg.component({ ...headerReg.opts.inject('thinking-adv') })
  const runningPill = runningPillHost.children[0].type(runningPillHost.children[0].props)
  assert.equal(runningPill.props['data-state'], 'running')
  assert.equal(runningPill.props['data-running'], true)
  assert.equal(runningPill.children[0].type.name, 'SpinnerGlyph', 'running uses a spinner instead of the pulsing dot')
  assert.equal(findNodes(runningPill, n => n.props?.className === 'dsh-adv-pill-tag').length, 0, 'no mode badges clutter the running pill')
  assert.equal(runningPill.children[runningPill.children.length - 1].props.className, 'dsh-adv-pill-chev')
  assert.equal(runningPill.props['data-placement'], 'header')
  assert.equal(headerReg.component({ ...headerReg.opts.inject('thinking-adv') }).children[1].type(headerReg.component({ ...headerReg.opts.inject('thinking-adv') }).children[1].props), null, 'review now hides while a review runs')

  // hero and header render the same pill shape for the same state.
  await store.load('blank-adv', false, true)
  store.injectLive('blank-adv', { status: 'running', kind: 'manual', provider: 'mock', model: 'm4', startedAt: Date.now() - 3000, updatedAt: Date.now() })
  const heroRunningHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') })
  const heroRunning = heroRunningHost.children[0].type(heroRunningHost.children[0].props)
  assert.equal(heroRunning.props['data-placement'], 'hero')
  const pillShape = (node) => ({
    className: node.props.className,
    state: node.props['data-state'],
    running: node.props['data-running'],
    icon: node.children[0].type.name,
    chevron: node.children[node.children.length - 1].props.className,
  })
  assert.deepEqual(pillShape(heroRunning), pillShape(runningPill), 'hero and header reuse the exact same pill appearance')

  // UI-18: review now is a ghost icon button (see 7k), not a pill; its label
  // stays in aria-label and its hint in title.
  const reviewHost = headerReg.component({ ...headerReg.opts.inject('active-adv') })
  const reviewBtn = reviewHost.children[1].type(reviewHost.children[1].props)
  assert.equal(reviewBtn.props['aria-label'], '立即审阅')
  assert.equal(reviewBtn.props.title, '让顾问现在审阅当前进展')
  assert.equal(reviewBtn.children[0].type.name, 'ReviewNowGlyph')
  assert.ok(!String(reviewBtn.props.className).includes('dsh-adv-pill'))

  // UI-19: running dock is two lines: headline + elapsed on the first, model
  // and stream progress on the second; cancel is a separate flex:none button.
  store.injectLive('thinking-adv', { status: 'running', kind: 'final', provider: 'mock', model: 'DeepSeek-V4.1-Flash', fallback: true, restricted: true, phase: 'writing', reasoning: 12, progress: 120, startedAt: Date.now() - 12_400, updatedAt: Date.now() })
  const runDock = renderDock('thinking-adv')
  assert.equal(runDock.type, 'div')
  assert.equal(runDock.props.role, 'status')
  assert.equal(runDock.props['data-state'], 'running')
  const runTitle = findNode(runDock, n => n.props?.className === 'dsh-adv-dock-title')
  const runMeta = findNode(runDock, n => n.props?.className === 'dsh-adv-dock-meta')
  assert.ok(runTitle && runMeta, 'the running dock has a headline line and a detail line')
  assert.match(collectText(runTitle).join(''), /顾问交付复核中/)
  assert.match(collectText(runTitle).join(''), /· 12s/)
  const runMetaText = collectText(runMeta).join('')
  assert.match(runMetaText, /DeepSeek-V4\.1-Flash/)
  assert.match(runMetaText, /备用路由/)
  assert.match(runMetaText, /受限/)
  assert.match(runMetaText, /生成中 120字/)
  assert.doesNotMatch(runMetaText, /已等待/, 'waited hint only appears from 15s')
  assert.equal(runDock.children.flat(Infinity).filter(Boolean).length, 3, 'icon + main + cancel')
  assert.equal(findNode(runDock, n => n.props?.className === 'dsh-adv-dot'), undefined, 'the pulsing dot left the dock')
  assert.equal(findNode(runDock, n => n.props?.className === 'dsh-adv-dock-icon').children[0].type.name, 'SpinnerGlyph')
  const runCancel = findNode(runDock, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-dock-cancel'))
  assert.ok(runCancel, 'cancel is always rendered beside the two lines')
  assert.match(runCancel.props.className, /dsh-adv-btn/, 'cancel keeps flex:none from the shared button base')

  store.injectLive('thinking-adv', { status: 'running', kind: 'final', provider: 'mock', model: 'm4', phase: 'thinking', reasoning: 0, progress: 0, startedAt: Date.now() - 40_000, updatedAt: Date.now() })
  const slowDock = renderDock('thinking-adv')
  const slowMeta = collectText(findNode(slowDock, n => n.props?.className === 'dsh-adv-dock-meta')).join('')
  assert.match(slowMeta, /思考中/)
  assert.match(slowMeta, /已等待 40s/)
  assert.match(slowMeta, /单次最长 2 分钟/)
  const waitedNode = findNode(slowDock, n => n.props?.['aria-hidden'] === 'true' && collectText(n).join('') === '已等待 40s')
  assert.ok(waitedNode, 'the ticking waited counter is hidden from the live region (only milestones are announced)')

  // Missing elapsed / progress must not leave a "0s", NaN or dangling separator.
  store.injectLive('thinking-adv', { status: 'running', kind: 'periodic', provider: 'mock', model: 'm4', updatedAt: Date.now() })
  const bareDock = renderDock('thinking-adv')
  const bareTitle = collectText(findNode(bareDock, n => n.props?.className === 'dsh-adv-dock-title')).join('')
  const bareMeta = collectText(findNode(bareDock, n => n.props?.className === 'dsh-adv-dock-meta')).join('')
  assert.match(bareTitle, /顾问定期巡检中/)
  assert.doesNotMatch(bareTitle, /NaN|·\s*0s/)
  assert.equal(bareMeta, 'm4', 'no progress leaves just the model, with no dangling separator')

  // English locale keeps the raw running labels (UI-17 copy stays bilingual).
  localeActive = 'en-US'
  for (const listener of localeListeners) listener()
  try {
    const enDock = renderDock('thinking-adv')
    assert.match(collectText(enDock).join('|'), /Advisor periodic check/)
    const enPillHost = headerReg.component({ ...headerReg.opts.inject('thinking-adv') })
    const enPill = enPillHost.children[0].type(enPillHost.children[0].props)
    assert.equal(enPill.props['data-state'], 'running')
    assert.match(collectText(enPill).join('|'), /Advisor periodic check/)
  } finally {
    localeActive = 'zh-CN'
    for (const listener of localeListeners) listener()
  }

  // Settled states: each carries text + its own glyph + a semantic data-state.
  const settle = (live) => {
    store.injectLive('thinking-adv', { provider: 'mock', model: 'm4', updatedAt: Date.now(), ...live })
    return renderDock('thinking-adv')
  }
  const iconOf = (dock) => findNode(dock, n => n.props?.className === 'dsh-adv-dock-icon').children[0].type.name
  const cleanDock = settle({ status: 'no_concerns', kind: 'periodic', step: 10 })
  assert.equal(cleanDock.props['data-state'], 'no_concerns')
  assert.equal(cleanDock.props.role, 'status')
  assert.equal(iconOf(cleanDock), 'SuccessGlyph')
  assert.match(collectText(cleanDock).join('|'), /顾问定期巡检：没有发现问题/)
  assert.match(collectText(cleanDock).join('|'), /第10步/)
  assert.ok(findNode(cleanDock, n => typeof n.props?.className === 'string' && n.props.className.includes('dsh-adv-dock-close')))
  const cleanNoStep = settle({ status: 'no_concerns', kind: 'manual' })
  assert.equal(findNode(cleanNoStep, n => n.props?.className === 'dsh-adv-dock-meta'), undefined, 'no step means no empty detail line')
  assert.doesNotMatch(collectText(cleanNoStep).join('|'), /undefined/)

  const failedDock = settle({ status: 'unavailable', kind: 'final', summary: 'gateway down' })
  assert.equal(failedDock.props['data-state'], 'unavailable')
  assert.equal(iconOf(failedDock), 'AlertGlyph')
  assert.match(collectText(failedDock).join('|'), /顾问暂不可用/)
  assert.match(collectText(failedDock).join('|'), /gateway down/)

  const cancelledDock = settle({ status: 'cancelled', kind: 'manual' })
  assert.equal(cancelledDock.props['data-state'], 'cancelled')
  assert.equal(iconOf(cancelledDock), 'NeutralGlyph')
  assert.match(collectText(cancelledDock).join('|'), /已取消本次顾问咨询/)

  const adviceDock = settle({ status: 'advice', severity: 'major', round: 3, summary: 'Check the retry path' })
  assert.equal(adviceDock.props['data-state'], 'advice')
  assert.equal(iconOf(adviceDock), 'SparkGlyph')
  assert.match(collectText(adviceDock).join('|'), /顾问建议/)
  assert.match(collectText(adviceDock).join('|'), /Check the retry path/)
  assert.match(collectText(adviceDock).join('|'), /采纳/)
  const adviceActions = findNode(adviceDock, n => n.props?.className === 'dsh-adv-dock-actions')
  assert.ok(adviceActions, 'advice keeps its action group beside the two lines')
  for (const actionClass of ['dsh-adv-dock-adopt', 'dsh-adv-dock-dismiss', 'dsh-adv-dock-ask', 'dsh-adv-dock-close']) {
    assert.ok(findNode(adviceActions, n => typeof n.props?.className === 'string' && n.props.className.includes(actionClass)), `advice keeps ${actionClass}`)
  }
  const blockerDock = settle({ status: 'advice', severity: 'blocker', round: 4, summary: 'Critical bug' })
  assert.equal(blockerDock.props['data-state'], 'blocker')
  assert.equal(iconOf(blockerDock), 'AlertGlyph')
  assert.match(collectText(blockerDock).join('|'), /\[阻断\] 顾问建议/)
  assert.match(collectText(blockerDock).join('|'), /Critical bug/)
  assert.equal(settle({ status: 'advice', severity: 'minor', round: 5, summary: 'nit' }), null, 'minor advice stays on the quiet path')

  // TTL: a stale banner is still hidden (unchanged auto-dismiss logic).
  store.injectLive('thinking-adv', { status: 'no_concerns', kind: 'periodic', provider: 'mock', model: 'm4', updatedAt: Date.now() - 20_000 })
  assert.equal(renderDock('thinking-adv'), null, 'a no_concerns banner still expires after 15s')

  // Reset the fixtures other blocks rely on.
  await store.load('blank-adv', false, true)
  await store.load('thinking-adv', false, true)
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
  assert.match(cssRule('.dsh-adv-warn'), /color:color-mix\(in srgb,var\(--dsw-alias-state-warn-primary\) 55%,var\(--dsw-alias-label-primary\)\)/, 'v1.4.0 UI-24: the warning label mixes its state colour with label-primary for AA contrast')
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
  const allowedRadii = new Set(['999px', 'var(--dsw-radius-sm)', 'var(--dsw-radius-md)', 'var(--dsw-radius-lg)', 'var(--dsw-radius-sm) var(--dsw-radius-sm) 0 0', 'calc(var(--dsw-radius-sm) / 2)'])
  for (const radius of radii) assert.ok(allowedRadii.has(radius), `unexpected border-radius: ${radius}`)
  // UI-09: four button variants (secondary is .dsh-adv-btn) + size modifiers only.
  const btnCss = cssRule('.dsh-adv-btn')
  assert.match(btnCss, /min-height:32px/)
  assert.match(btnCss, /border-radius:var\(--dsw-radius-sm\)/)
  assert.match(cssRule('.dsh-adv-btn-sm'), /min-height:32px/, 'v1.3.4 UI-21: compact buttons still meet the 32px hit height')
  assert.match(cssRule('.dsh-adv-icon'), /min-height:32px/)
  assert.match(cssRule('.dsh-adv-icon'), /width:32px/)
  assert.match(cssRule('.dsh-adv-icon-sm'), /min-height:32px/, 'v1.3.4 UI-21: compact icon buttons meet the 32px hit height')
  assert.match(cssRule('.dsh-adv-icon-sm'), /width:32px/)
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

  // -------------------------------------------------------------------------
  // v1.3.3 (UI-17 / UI-18 / UI-19) static contracts.
  // -------------------------------------------------------------------------
  const pillCss = cssRule('.dsh-adv-pill')
  assert.match(pillCss, /border:1px solid transparent/, 'off is a neutral ghost, not a dashed filter')
  assert.match(pillCss, /background:transparent/)
  assert.match(pillCss, /color:var\(--dsw-alias-label-secondary\)/)
  assert.ok(!clientSource.includes('dashed'), 'the pill no longer uses a dashed border in any state')
  const onPillCss = cssRule('.dsh-adv-pill[data-state=on]')
  assert.match(onPillCss, /background:color-mix\(in srgb,var\(--dsw-alias-state-business-primary\) 12%,transparent\)/)
  assert.match(onPillCss, /color:color-mix\(in srgb,var\(--dsw-alias-state-business-primary\) 55%,var\(--dsw-alias-label-primary\)\)/, 'the blue on-label is mixed with label-primary for AA contrast')
  const runningPillCss = cssRule('.dsh-adv-pill[data-state=running]')
  assert.match(runningPillCss, /background:color-mix\(in srgb,var\(--dsw-alias-state-business-primary\) 88%,var\(--dsw-alias-label-primary\)\)/, 'running is a real blue fill in both themes')
  assert.match(runningPillCss, /color:var\(--dsw-alias-label-primary-foreground\)/)
  assert.ok(!runningPillCss.includes('button-primary-fill'), 'running never falls back to the black/white primary button fill')
  assert.match(cssRule('.dsh-adv-pill-tag'), /color:color-mix\(in srgb,var\(--dsw-alias-state-business-primary\) 50%,var\(--dsw-alias-label-primary\)\)/)
  assert.match(cssRule('.dsh-adv-pill-tag[data-warn=true]'), /color:color-mix\(in srgb,var\(--dsw-alias-state-warn-primary\) 40%,var\(--dsw-alias-label-primary\)\)/)
  assert.match(cssRule('.dsh-adv-pill-chev'), /flex:none/)
  assert.match(cssRule('.dsh-adv-pill[data-placement=header]'), /max-width:min\(200px,30cqw\)/, 'the header pill shrinks with the DSH titleRow container')
  assert.ok(clientSource.includes('@container (max-width: 620px){.dsh-adv-pill[data-placement=header] .dsh-adv-pill-tag:not([data-warn=true]){display:none}}'), 'the header sheds non-safety mode tags before clipping')
  assert.match(cssRule('.dsh-adv-pill-name'), /min-width:0/)
  assert.match(cssRule('.dsh-adv-pill>svg'), /flex:none/, 'leading pill glyphs never shrink under the container cap')
  assert.match(clientSource, /'aria-hidden': 'true' \}, `· \$\{secs\}s`\)/, 'the ticking elapsed text stays out of the live region announcements')
  assert.match(cssRule('.dsh-adv-spinner'), /animation:dsh-adv-spin/)
  assert.match(clientSource, /@keyframes dsh-adv-spin\{to\{transform:rotate\(360deg\)\}\}/)
  assert.ok(clientSource.includes('@media (prefers-reduced-motion: reduce){.dsh-adv-spinner{animation:none}}'), 'the spinner respects reduced motion')
  assert.ok(!clientSource.includes('dsh-adv-review-now dsh-adv-pill'), 'review now no longer shares the pill class')

  // UI-19: the single truncated line is gone; the dock is a two-line stack that
  // wraps instead of ellipsizing, and every state has its own semantic dye.
  assert.ok(!clientSource.includes('.dsh-adv-dock-text{'), 'the one-line ellipsis dock is gone')
  assert.match(cssRule('.dsh-adv-dock'), /align-items:flex-start/)
  assert.match(cssRule('.dsh-adv-dock-main'), /flex-direction:column/)
  assert.match(cssRule('.dsh-adv-dock-title'), /font-size:13px/)
  assert.match(cssRule('.dsh-adv-dock-title'), /font-weight:600/)
  assert.match(cssRule('.dsh-adv-dock-title'), /overflow-wrap:anywhere/)
  assert.match(cssRule('.dsh-adv-dock-meta'), /font-size:12px/)
  assert.match(cssRule('.dsh-adv-dock-meta'), /overflow-wrap:anywhere/)
  assert.match(cssRule('.dsh-adv-dock-title'), /color:var\(--dsw-alias-label-primary\)/, 'dock titles stay on the high-contrast label token')
  assert.match(cssRule('.dsh-adv-dock[data-state=no_concerns]'), /state-success-primary/)
  assert.match(cssRule('.dsh-adv-dock[data-state=unavailable]'), /state-error-primary/)
  assert.match(cssRule('.dsh-adv-dock[data-state=advice]'), /state-warn-primary/)
  assert.match(cssRule('.dsh-adv-dock[data-state=blocker]'), /state-error-primary/)
  assert.match(cssRule('.dsh-adv-dock[data-state=no_concerns] .dsh-adv-dock-icon'), /state-success-primary\) 55%,var\(--dsw-alias-label-primary\)/)
  assert.match(cssRule('.dsh-adv-dock[data-state=unavailable] .dsh-adv-dock-icon'), /state-error-primary\) 55%,var\(--dsw-alias-label-primary\)/)
  assert.match(cssRule('.dsh-adv-dock[data-state=advice] .dsh-adv-dock-icon'), /state-warn-primary\) 55%,var\(--dsw-alias-label-primary\)/)
  assert.match(cssRule('.dsh-adv-dock[data-state=blocker] .dsh-adv-dock-icon'), /state-error-primary\) 55%,var\(--dsw-alias-label-primary\)/)
  assert.match(cssRule('.dsh-adv-dock[data-state=cancelled] .dsh-adv-dock-icon,.dsh-adv-dock[data-state=cancelled] .dsh-adv-dock-title'), /label-secondary/)
  // The cancel button keeps flex:none from the shared button base, so it can never be squeezed out.
  assert.match(cssRule('.dsh-adv-btn'), /flex:none/)
  assert.match(clientSource, /className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-dock-cancel'/)

  // -------------------------------------------------------------------------
  // v1.3.3 follow-up: the small dock rides DSH's conversation.input.dock slot
  // directly above the input card, centred in the composer stack.
  // -------------------------------------------------------------------------
  const composerDockCss = cssRule('.dsh-adv-dock')
  assert.match(composerDockCss, /width:max-content/)
  assert.match(composerDockCss, /max-width:min\(720px,calc\(100% - 32px\)\)/)
  assert.match(composerDockCss, /margin:0 auto/)
  assert.match(composerDockCss, /box-sizing:border-box/, 'the cap includes the dock padding and border')
  assert.doesNotMatch(composerDockCss, /position:fixed/, 'the dock is in the composer stack, not a viewport overlay')
  assert.ok(!composerDockCss.includes('margin-bottom:8px'), 'the composer stack gap handles the spacing')
  assert.ok(clientSource.includes("ctx.slots.inject('conversation.input.dock'"), 'the dock registers in the slot above the input card (same zone as GoalBar / Todo)')
  assert.ok(!clientSource.includes("ctx.slots.inject('conversation.composer.dock'"), 'the footer dock slot is no longer used')

  // -------------------------------------------------------------------------
  // v1.3.4 (UI-20 / UI-21 / UI-22) static contracts.
  // -------------------------------------------------------------------------
  // UI-20: a 2px semantic stripe, conclusion badge, running spinner/skeleton
  // and actions that are outside the collapsed advice body.
  assert.match(cssRule('.dsh-adv-tool'), /border-left:2px solid var\(--dsw-alias-border-l1\)/, 'advisor cards get a left semantic stripe')
  assert.match(cssRule('.dsh-adv-tool[data-state=running]'), /border-left-color:color-mix\(in srgb,var\(--dsw-alias-state-business-primary\) 55%,var\(--dsw-alias-label-primary\)\)/)
  assert.match(cssRule('.dsh-adv-tool[data-state=blocker],.dsh-adv-tool[data-state=unavailable]'), /border-left-color:color-mix\(in srgb,var\(--dsw-alias-state-error-primary\) 55%,var\(--dsw-alias-label-primary\)\)/)
  assert.match(cssRule('.dsh-adv-tool[data-state=major],.dsh-adv-tool[data-state=minor]'), /border-left-color:color-mix\(in srgb,var\(--dsw-alias-state-warn-primary\) 55%,var\(--dsw-alias-label-primary\)\)/)
  assert.match(cssRule('.dsh-adv-tool[data-state=none]'), /border-left-color:color-mix\(in srgb,var\(--dsw-alias-state-success-primary\) 55%,var\(--dsw-alias-label-primary\)\)/)
  assert.match(cssRule('.dsh-adv-tool-badge'), /min-height:24px/, 'the conclusion badge is a compact pill')
  assert.match(cssRule('.dsh-adv-tool-badge'), /font-size:12px/)
  for (const selector of ['.dsh-adv-tool[data-state=running] .dsh-adv-tool-badge', '.dsh-adv-tool[data-state=blocker] .dsh-adv-tool-badge,.dsh-adv-tool[data-state=unavailable] .dsh-adv-tool-badge', '.dsh-adv-tool[data-state=major] .dsh-adv-tool-badge,.dsh-adv-tool[data-state=minor] .dsh-adv-tool-badge', '.dsh-adv-tool[data-state=none] .dsh-adv-tool-badge']) {
    assert.match(cssRule(selector), /color-mix\(in srgb,var\(--dsw-alias-state-/, `${selector} encodes the conclusion in its text colour`)
  }
  assert.ok(clientSource.includes("'data-state': 'running', 'aria-busy': true"), 'the running card announces its busy state')
  assert.ok(clientSource.includes("h(SpinnerGlyph, { key: 'spinner' })"), 'the running card uses the spinner')
  assert.match(cssRule('.dsh-adv-tool-loading'), /padding:0 12px 12px/)
  assert.match(cssRule('.dsh-adv-tool-skeleton-line'), /height:8px/)
  assert.match(cssRule('.dsh-adv-tool>.dsh-adv-tool-actions'), /padding:0 12px 12px/, 'completed cards surface feedback actions outside the collapsible body')
  assert.ok(clientSource.includes("className: 'dsh-adv-tool-chev'") && clientSource.includes('transition:transform .12s'), 'the chevron transition moved into a class that reduced-motion can switch off')

  // UI-20 chat: soft blue / grey bubbles, 12px radius + role label, auto-grow
  // 2–5 lines, a persistent key hint, ghost clear and primary send.
  assert.match(cssRule('.dsh-adv-chat-msg'), /border-radius:var\(--dsw-radius-md\)/, 'bubbles stay on the shared 12px radius token')
  assert.match(cssRule('.dsh-adv-chat-msg[data-role=user]'), /background:color-mix\(in srgb,var\(--dsw-alias-state-business-primary\) 12%,var\(--dsw-alias-bg-base\)\)/, 'the user bubble is softly blue in both themes')
  assert.match(cssRule('.dsh-adv-chat-msg[data-role=assistant]'), /background:var\(--dsw-alias-bg-module-platform\)/, 'the advisor bubble is a quiet grey card')
  assert.match(cssRule('.dsh-adv-chat-role'), /font-weight:600/)
  assert.match(cssRule('.dsh-adv-chat-input'), /min-height:56px/)
  assert.match(cssRule('.dsh-adv-chat-input'), /max-height:120px/)
  assert.match(cssRule('.dsh-adv-chat-input'), /resize:none/)
  assert.ok(clientSource.includes('function fitChatTextarea(el)') && clientSource.includes('Math.max(56, Math.min(120, el.scrollHeight))'), 'auto-grow is clamped to 2–5 lines')
  assert.ok(clientSource.includes('ref: (el) => fitChatTextarea(el)') && clientSource.includes('fitChatTextarea(e.target)'), 'the textarea refits on mount and on every edit')
  assert.ok(clientSource.includes('rows: 2,') && clientSource.includes("'aria-label': copy.chatInputLabel"))
  assert.ok(clientSource.includes("className: 'dsh-adv-hint dsh-adv-chat-keyhint'") && clientSource.includes('copy.chatKeyHint'), 'the Enter / Shift+Enter hint stays visible below the input')
  assert.ok(clientSource.includes("className: 'dsh-adv-btn dsh-adv-ghost dsh-adv-chat-clear'"), 'clear is a ghost action')
  assert.ok(clientSource.includes("className: 'dsh-adv-btn dsh-adv-primary dsh-adv-chat-send'"), 'send stays the primary action')
  assert.match(cssRule('.dsh-adv-chat-keyhint'), /margin-right:auto/)
  assert.ok(clientSource.includes('toolBadgeRunning:') && clientSource.includes('chatKeyHint:'), 'new UI-20 copy exists in both dictionaries')

  // UI-21: every remaining focusable surface has an explicit 2px ring.
  for (const selector of [
    '.dsh-adv-btn:focus-visible',
    '.dsh-adv-primary:focus-visible',
    '.dsh-adv-pill:focus-visible',
    '.dsh-adv-menu-cell:focus-visible',
    '.dsh-adv-status-model:focus-visible',
    '.dsh-adv-switch:focus-visible',
    '.dsh-adv-scope-summary:focus-visible',
    '.dsh-adv-advanced>summary:focus-visible',
    '.dsh-adv-tab:focus-visible',
    '.dsh-adv-model-row:focus-visible',
    '.dsh-adv-mode-card:focus-visible',
    '.dsh-adv-int-input:focus-visible',
    '.dsh-adv-search:focus-visible',
    '.dsh-adv-guidelines-area:focus-visible',
    '.dsh-adv-row:focus-visible',
    '.dsh-adv-tool-head:focus-visible',
    '.dsh-adv-recent summary:focus-visible',
    '.dsh-adv-checkbox input:focus-visible',
    '.dsh-adv-checkbox input:focus-visible+.dsh-adv-checkbox-mark',
  ]) {
    assert.match(cssRule(selector), /outline:2px solid var\(--dsw-alias-state-business-primary\)/, `${selector} has the shared focus ring`)
  }
  assert.ok(!clientSource.includes('.dsh-adv-menu-cell{box-sizing:border-box;border-radius:var(--dsw-radius-md);width:auto;min-width:100%;min-height:36px;color:var(--dsw-alias-label-primary);cursor:pointer;text-align:left;background:transparent;border:none;outline:none'), 'the menu cells no longer suppress focus without a replacement ring')
  assert.match(cssRule('.dsh-adv-btn-sm'), /min-height:32px/)
  assert.match(cssRule('.dsh-adv-icon-sm'), /min-height:32px/)
  assert.ok(cssRule('.dsh-adv-icon-sm').includes('width:32px'))
  assert.match(cssRule('.dsh-adv-pill'), /min-height:32px/)
  assert.match(cssRule('.dsh-adv-int-input'), /height:32px/)
  assert.match(cssRule('.dsh-adv-switch'), /width:44px/)
  assert.match(cssRule('.dsh-adv-switch'), /height:32px/)
  assert.match(cssRule('.dsh-adv-status-model'), /min-height:32px/)
  assert.match(cssRule('.dsh-adv-scope-summary'), /min-height:32px/)
  assert.match(cssRule('.dsh-adv-checklabel'), /min-height:32px/)
  assert.match(cssRule('.dsh-adv-checkbox input'), /width:32px/)
  assert.match(cssRule('.dsh-adv-checkbox input'), /height:32px/)
  assert.match(cssRule('.dsh-adv-checkbox-mark'), /width:16px/)
  assert.match(cssRule('.dsh-adv-checkbox-mark'), /border-radius:calc\(var\(--dsw-radius-sm\) \/ 2\)/, 'the checkbox mark is a 4px rounded square, distinct from the circular radios')
  assert.ok(clientSource.includes("className: 'dsh-adv-checkbox-mark'") && clientSource.includes("className: 'dsh-adv-checkbox'"), 'checkboxes keep a compact visual mark inside a 32px hit target')
  assert.match(cssRule('.dsh-adv-primary:disabled'), /color:var\(--dsw-alias-label-primary\)/, 'disabled primary text stays legible on the dimmed fill in light and dark')
  assert.match(cssRule('.dsh-adv-mode-card-desc'), /overflow-wrap:anywhere/, 'long mode descriptions (e.g. consult_advisor) wrap inside the narrow card')
  assert.match(cssRule('.dsh-adv-switch-label'), /min-height:32px/)
  assert.match(cssRule('.dsh-adv-advanced>summary'), /padding:8px 0/)
  assert.match(cssRule('.dsh-adv-recent summary'), /padding:8px 0/)
  assert.ok(clientSource.includes('@media (prefers-reduced-motion: reduce){.dsh-adv-spinner{animation:none}}'), 'the spinner still respects reduced motion')
  const reducedMotion = '@media (prefers-reduced-motion: reduce){.dsh-adv-pill,.dsh-adv-switch,.dsh-adv-switch-thumb,.dsh-adv-mode-card,.dsh-adv-tool-chev{transition:none}}'
  assert.ok(clientSource.includes(reducedMotion), 'every plugin transition is switched off under reduced motion')
  const reducedMotionAt = clientSource.indexOf(reducedMotion)
  for (const selector of ['.dsh-adv-pill{', '.dsh-adv-switch{', '.dsh-adv-switch-thumb{', '.dsh-adv-mode-card{', '.dsh-adv-tool-chev{']) {
    assert.ok(reducedMotionAt > clientSource.indexOf(selector), `${selector} transition must be declared before the reduced-motion override so the cascade actually disables it`)
  }
  assert.ok(!clientSource.includes('dsh-adv-pulse') && !clientSource.includes('dsh-adv-dot'), 'the old pulsing dot is gone instead of left without a reduced-motion rule')
  assert.ok(clientSource.includes("'aria-label': copy.guidelinesLabel") && clientSource.includes("'aria-label': copy.requirementsLabel"), 'both rules textareas are named by their labels')
  assert.ok(clientSource.includes("'aria-label': copy.intervalLabel") && clientSource.includes("'aria-label': copy.searchPlaceholder"), 'the interval and search inputs keep their accessible names')
  assert.ok(clientSource.includes("'button:not([disabled]),summary,input:not([disabled])"), 'the Tab trap now includes disclosure summaries')

  // UI-22: the IME guard mirrors the search input's proven three-signal form.
  assert.ok(clientSource.includes("if (e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229) return"), 'the follow-up textarea ignores Enter while an IME composition is active')

  // -------------------------------------------------------------------------
  // v1.3.5 (UI-23) static contracts: narrow / short breakpoints, pure CSS.
  // -------------------------------------------------------------------------
  const mediaBlock = (query) => {
    const head = `@media (${query}){`
    const start = clientSource.indexOf(head)
    assert.ok(start >= 0, `missing ${head} breakpoint`)
    let depth = 0
    for (let i = start + head.length - 1; i < clientSource.length; i++) {
      if (clientSource[i] === '{') depth += 1
      else if (clientSource[i] === '}') {
        depth -= 1
        if (depth === 0) return clientSource.slice(start, i + 1)
      }
    }
    throw new Error(`unterminated ${head}`)
  }
  const ruleIn = (block, selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\{([^}]*)\\}`).exec(block)
    assert.ok(match, `missing rule in breakpoint: ${selector}`)
    return match[1]
  }
  const narrowCss = mediaBlock('max-width: 520px')
  const shortCss = mediaBlock('max-height: 560px')
  // Narrow: mode cards stack into one column so titles stay whole and
  // descriptions stop wrapping per character.
  assert.match(ruleIn(narrowCss, '.dsh-adv-mode-cards'), /grid-template-columns:minmax\(0,1fr\)/, 'narrow screens drop the three-column mode cards to a single column')
  // Narrow: the status bar wraps instead of ellipsizing the mode away.
  assert.match(ruleIn(narrowCss, '.dsh-adv-statusbar'), /flex-wrap:wrap/, 'the narrow status bar wraps its main row and control')
  const narrowStatusMain = ruleIn(narrowCss, '.dsh-adv-status-main')
  assert.match(narrowStatusMain, /flex:1 1 0%/, 'the wrapping status summary takes only the width left beside the switch so the switch never wraps')
  assert.match(narrowStatusMain, /flex-wrap:wrap/)
  assert.match(narrowStatusMain, /white-space:normal/, 'the status summary may wrap on narrow screens')
  assert.match(narrowStatusMain, /overflow:visible/)
  assert.doesNotMatch(narrowStatusMain, /white-space:nowrap/)
  const narrowMeta = ruleIn(narrowCss, '.dsh-adv-status-meta')
  assert.match(narrowMeta, /flex:0 1 auto/)
  assert.match(narrowMeta, /overflow:visible/, 'the mode summary is never clipped to "..."; it wraps as a whole')
  assert.doesNotMatch(narrowMeta, /text-overflow:ellipsis/)
  assert.match(ruleIn(narrowCss, '.dsh-adv-status-sep-meta'), /display:none/, 'the second separator is dropped once the row wraps')
  const narrowModel = ruleIn(narrowCss, '.dsh-adv-status-model')
  assert.match(narrowModel, /flex:1 1 100%/, 'the model name gets its own full-width line where it may ellipsize')
  assert.match(narrowModel, /min-width:0/)
  assert.match(cssRule('.dsh-adv-status-model'), /text-overflow:ellipsis/, 'the model name still ellipsizes on its own line')
  // Both breakpoints tighten the dialog frame; the body stays the only scroller.
  for (const [block, selector] of [[narrowCss, '.dsh-adv-foot'], [shortCss, '.dsh-adv-foot']]) {
    assert.match(ruleIn(block, selector), /padding:8px 16px/, `${selector} keeps compact padding`)
  }
  assert.match(ruleIn(shortCss, '.dsh-adv-head'), /padding:8px 16px 4px/, 'short viewports tighten the dialog header')
  assert.match(ruleIn(shortCss, '.dsh-adv-statusbar'), /padding:4px 16px/)
  assert.match(ruleIn(shortCss, '.dsh-adv-tabs'), /padding:4px 16px 0/)
  assert.match(ruleIn(shortCss, '.dsh-adv-tab'), /min-height:32px/, 'short viewports keep the 32px tab hit height')
  assert.match(ruleIn(shortCss, '.dsh-adv-overview'), /padding:12px 16px 12px/)
  assert.match(ruleIn(shortCss, '.dsh-adv-mode-card'), /padding:8px 12px/)
  assert.match(ruleIn(narrowCss, '.dsh-adv-tab'), /min-height:32px/)
  assert.match(ruleIn(narrowCss, '.dsh-adv-overview'), /padding:12px 16px 16px/)
  assert.ok(!/addEventListener\(\s*['"]resize['"]/.test(clientSource), 'the responsive layout is pure CSS, without a JS resize listener')
  assert.doesNotMatch(narrowCss, /overflow-y:auto/)
  assert.doesNotMatch(shortCss, /overflow-y:auto/)
}

// ---------------------------------------------------------------------------
// v1.3.5 (UI-23): the status bar keeps the full model name reachable via title
// and marks the separator that narrow screens drop.
// ---------------------------------------------------------------------------
{
  await primeDockState('active-adv')
  store.openDialog('active-adv', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  const host135 = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
  const panel135 = host135.type(host135.props)
  const statusbar135 = findNode(panel135, n => n.props?.['data-adv-statusbar'] === true)
  const modelBtn135 = findNode(statusbar135, n => n.props?.['data-adv-open-models'] === true)
  assert.equal(modelBtn135.props.title, '顾问模型: M4', 'the status-bar model name exposes its full label via title')
  const seps135 = findNodes(statusbar135, n => typeof n.props?.className === 'string' && n.props.className.split(' ').includes('dsh-adv-status-sep'))
  assert.equal(seps135.length, 2, 'both status separators stay in the DOM')
  assert.ok(seps135.some(s => s.props.className.split(' ').includes('dsh-adv-status-sep-meta')), 'the separator before the mode carries its own class for the narrow-screen override')
  const main135 = findNode(statusbar135, n => n.props?.className === 'dsh-adv-status-main')
  const mainText135 = collectText(main135).join('')
  assert.match(mainText135, /顾问/)
  assert.match(mainText135, /已开启/)
  assert.match(mainText135, /混合/)
  assert.match(mainText135, /每 10 步/)
  store.closeDialog()
}



// ---------------------------------------------------------------------------
// v1.4.0 (UI-24) static contracts: AA text colour and >=3:1 state edges.
// ---------------------------------------------------------------------------
{
  const cssRule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\{([^}]*)\\}`).exec(clientSource)
    assert.ok(match, `missing CSS rule: ${selector}`)
    return match[1]
  }
  const mix = (state, pct = 55) => new RegExp(`color:color-mix\\(in srgb,var\\(--dsw-alias-state-${state}-primary\\) ${pct}%,var\\(--dsw-alias-label-primary\\)\\)`)

  // Weak informational text switches from label-tertiary to label-secondary.
  // Every selector below renders 12–14px text on the dialog surface.
  for (const selector of [
    '.dsh-adv-hint',
    '.dsh-adv-tab-reason',
    '.dsh-adv-model-row-action',
    '.dsh-adv-recent-title',
    '.dsh-adv-search-meta',
    '.dsh-adv-group h3',
    '.dsh-adv-recent',
    '.dsh-adv-recent-meta',
    '.dsh-adv-tool-sec',
    '.dsh-adv-id',
    '.dsh-adv-spend',
    '.dsh-adv-chips-label',
    '.dsh-adv-efforts-lbl',
    '.dsh-adv-chat-role',
    '.dsh-adv-notify-status',
    '.dsh-adv-action-done',
    '.dsh-adv-menu-val',
    '.dsh-adv-status-sep',
  ]) {
    const rule = cssRule(selector)
    assert.match(rule, /color:var\(--dsw-alias-label-secondary\)/, `${selector} uses the AA-safe secondary label color`)
    assert.doesNotMatch(rule, /color:var\(--dsw-alias-label-tertiary\)/, `${selector} no longer uses low-contrast tertiary text`)
  }
  // Only icons and the aria-disabled tab may still use label-tertiary as color.
  const tertiaryText = [...clientSource.matchAll(/^(?!.*aria-disabled.*)\s*([^{}\n]+)\{[^}]*color:var\(--dsw-alias-label-tertiary\)/gm)]
    .map(m => m[1].trim())
    .filter(s => !/icon|vision-mark|empty-icon/.test(s))
  assert.deepEqual(tertiaryText, [], 'no informative text is left on label-tertiary')

  // Semantic text uses the existing 55% state + label-primary mix on light and dark.
  assert.match(cssRule('.dsh-adv-warn'), mix('warn'))
  assert.match(cssRule('.dsh-adv-error'), mix('error'))
  assert.match(cssRule('.dsh-adv-scope-link'), mix('business'))
  assert.match(cssRule('.dsh-adv-statusbar[data-enabled=true] .dsh-adv-status-state'), mix('business'))
  assert.match(cssRule('.dsh-adv-badge[data-warn=true]'), mix('warn', 50), 'the warn badge deepens to 50% so it stays >=4.5:1 on a keyboard-highlighted row')
  assert.match(cssRule('.dsh-adv-chip[aria-pressed=true]'), mix('business'))
  assert.match(cssRule('.dsh-adv-effort-btn[aria-pressed=true]'), mix('business'))
  assert.match(cssRule('.dsh-adv-action-btn[data-kind=adopt]'), mix('success'))

  // No raw state token is used as a text color: raw state colors can be <3:1 on light.
  assert.doesNotMatch(clientSource, /(?:^|[;{])color:var\(--dsw-alias-state-/, 'state text colors always mix with label-primary')
  // Selected chip / effort keep the full business border (>=3:1 on their tint).
  for (const selector of ['.dsh-adv-chip[aria-pressed=true]', '.dsh-adv-effort-btn[aria-pressed=true]']) {
    assert.match(cssRule(selector), /border-color:var\(--dsw-alias-state-business-primary\)/, `${selector} border uses the selected state color`)
  }
  // Other state borders need the opaque 55% mix to clear 3:1 in both themes.
  for (const [selector, state] of [
    ['.dsh-adv-action-btn[data-kind=adopt]', 'success'],
    ['.dsh-adv-badge[data-warn=true]', 'warn'],
    ['.dsh-adv-pill[data-state=on]', 'business'],
  ]) {
    assert.match(cssRule(selector), new RegExp(`border-color:color-mix\\(in srgb,var\\(--dsw-alias-state-${state}-primary\\) 55%,var\\(--dsw-alias-label-primary\\)\\)`), `${selector} border is >=3:1 in both themes`)
  }
  // State borders on the dock are opaque 55% mixes too (not the old faint alpha edge).
  for (const selector of [
    '.dsh-adv-dock[data-state=no_concerns]',
    '.dsh-adv-dock[data-state=unavailable]',
    '.dsh-adv-dock[data-state=advice]',
    '.dsh-adv-dock[data-state=blocker]',
  ]) assert.match(cssRule(selector), /border-color:color-mix\(in srgb,var\(--dsw-alias-state-(?:success|error|warn)-primary\) 55%,var\(--dsw-alias-label-primary\)\)/)
  // Tool-badge borders and the disable-confirm border use the same opaque 55% mix.
  for (const [selector, state] of [
    ['.dsh-adv-tool[data-state=running] .dsh-adv-tool-badge', 'business'],
    ['.dsh-adv-tool[data-state=blocker] .dsh-adv-tool-badge,.dsh-adv-tool[data-state=unavailable] .dsh-adv-tool-badge', 'error'],
    ['.dsh-adv-tool[data-state=major] .dsh-adv-tool-badge,.dsh-adv-tool[data-state=minor] .dsh-adv-tool-badge', 'warn'],
    ['.dsh-adv-tool[data-state=none] .dsh-adv-tool-badge', 'success'],
  ]) {
    assert.match(cssRule(selector), new RegExp(`border-color:color-mix\\(in srgb,var\\(--dsw-alias-state-${state}-primary\\) 55%,var\\(--dsw-alias-label-primary\\)\\)`), `${selector} border is >=3:1 in both themes`)
  }
  assert.match(cssRule('.dsh-adv-disable-confirm'), /border:1px solid color-mix\(in srgb,var\(--dsw-alias-state-warn-primary\) 55%,var\(--dsw-alias-label-primary\)\)/)
}

// ---------------------------------------------------------------------------
// v1.4.1 (UI-25): structured / localized tool body, localized history units,
// and the deduplicated follow-up placeholder.
// ---------------------------------------------------------------------------
{
  const richBody = [
    '先用缓存验证边界，再合并。',
    '',
    '不要当作 HTML：<b>bold</b> & <img src=x onerror=alert(1)>',
    '',
    'Truncated: reached advisor output token limit; showing written part. · Severity: MAJOR — address this before delivering.',
    '',
    'usage: 180 in / 91 out',
    '',
    'advisor so far: 2 call(s), 1.2k in (30% cached), 340 out, 12 thinking, 6.9s, ~$0.01*',
  ].join('\n')
  const richToolEl = toolViewReg.component({
    ...toolViewReg.opts.inject('active-adv'),
    block: {
      kind: 'tool-result',
      call: { argsRaw: '{"question":"检查取消路径"}' },
      content: [{ type: 'text', text: 'Advisor · mock / m4 · round 3 · MAJOR\n\n' + richBody }],
    },
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
  })
  const richTool = richToolEl.type(richToolEl.props)
  assert.equal(richTool.props['data-state'], 'major', 'the header badge still carries the severity')
  const richText = collectText(richTool).join('')
  const richPre = findNodes(richTool, n => n.props?.className === 'dsh-adv-tool-pre').at(-1)
  assert.ok(richPre, 'the advice main text still renders in a pre')
  assert.equal(collectText(richPre).join(''), '先用缓存验证边界，再合并。\n\n不要当作 HTML：<b>bold</b> & <img src=x onerror=alert(1)>\n\nTruncated: reached advisor output token limit; showing written part.', 'the advice and non-whitelist note stay verbatim')
  assert.doesNotMatch(richText, /Severity:|usage:|advisor so far:/, 'no protocol English remains in the Chinese tool card')
  assert.match(richText, /本轮用量: 输入 180 · 输出 91/)
  assert.match(richText, /本任务顾问用量: 2 次调用 · 输入 1\.2k \(30% 缓存\) · 输出 340 · 思考 12 · 耗时 6\.9s · ~\$0\.01\*/)
  assert.equal(findNodes(richTool, n => n.props?.className === 'dsh-adv-tool-usage').length, 2, 'round and task usage become two localized rows')
  assert.equal(findNode(richTool, n => n.type === 'img' || n.type === 'b'), undefined, 'advisor text is never injected as HTML')
  assert.ok(!clientSource.includes('dangerouslySetInnerHTML'), 'the client never uses raw HTML injection')

  // Whitelist only: a non-protocol line that merely mentions usage stays put.
  const whitelistToolEl = toolViewReg.component({
    ...toolViewReg.opts.inject('active-adv'),
    block: {
      kind: 'tool-result',
      call: { argsRaw: '{"question":"?"}' },
      content: [{ type: 'text', text: 'Advisor · mock / m4 · round 4\n\n正文。\n\nliteral usage: 5 in / 6 out\n\nusage: 5 in / 6 out' }],
    },
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
  })
  const whitelistTool = whitelistToolEl.type(whitelistToolEl.props)
  const whitelistPre = collectText(findNodes(whitelistTool, n => n.props?.className === 'dsh-adv-tool-pre').at(-1)).join('')
  assert.match(whitelistPre, /literal usage: 5 in \/ 6 out/, 'a line outside the whitelist is preserved verbatim')
  assert.equal(whitelistPre.includes('\nusage: 5 in / 6 out'), false, 'the bare whitelist protocol line is removed from the pre block')
  assert.match(collectText(whitelistTool).join(''), /本轮用量: 输入 5 · 输出 6/)

  // Malformed protocol-looking text falls back to the raw body, with no rows.
  const fallbackRaw = '原样回退。\n\nusage: 1 in / not-a-number out\n\nadvisor so far: malformed'
  const fallbackEl = toolViewReg.component({
    ...toolViewReg.opts.inject('active-adv'),
    block: { kind: 'tool-result', call: { argsRaw: '{"question":"?"}' }, content: [{ type: 'text', text: 'Advisor · mock / m4 · round 5\n\n' + fallbackRaw }] },
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
  })
  const fallbackTool = fallbackEl.type(fallbackEl.props)
  const fallbackPre = collectText(findNodes(fallbackTool, n => n.props?.className === 'dsh-adv-tool-pre').at(-1)).join('')
  assert.equal(fallbackPre, fallbackRaw, 'an unrecognized usage line is left exactly as-is')
  assert.equal(findNodes(fallbackTool, n => n.props?.className === 'dsh-adv-tool-usage').length, 0)


  // Only the trailing protocol footer is parsed: quoted protocol-looking lines
  // inside advice, followed by more prose, stay verbatim.
  const quotedAdvice = [
    '建议正文。',
    '',
    'These lines are quoted from the transcript:',
    'Severity: MAJOR — address this before delivering.',
    'usage: 180 in / 91 out',
    'advisor so far: 1 call(s), 180 in, 91 out, 6.9s',
    '',
    '更后面的建议正文。',
  ].join('\n')
  const quotedBlock = { kind: 'tool-result', call: { argsRaw: '{"question":"?"}' }, content: [{ type: 'text', text: 'Advisor · mock / m4 · round 9 · MAJOR\n\n' + quotedAdvice }] }
  const quotedToolEl = toolViewReg.component({
    ...toolViewReg.opts.inject('active-adv'),
    block: quotedBlock,
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
  })
  const quotedTool = quotedToolEl.type(quotedToolEl.props)
  assert.equal(collectText(findNodes(quotedTool, n => n.props?.className === 'dsh-adv-tool-pre').at(-1)).join(''), quotedAdvice, 'quoted protocol lines before more prose are never treated as footer')
  assert.equal(findNodes(quotedTool, n => n.props?.className === 'dsh-adv-tool-usage').length, 0, 'quoted protocol lines do not produce usage rows')

  const quotedFooterBlock = { kind: 'tool-result', call: { argsRaw: '{"question":"?"}' }, content: [{ type: 'text', text: 'Advisor · mock / m4 · round 9 · MAJOR\n\n' + quotedAdvice + '\n\nusage: 5 in / 6 out\n\nadvisor so far: 2 call(s), 5 in, 6 out' }] }
  const quotedFooterEl = toolViewReg.component({ ...toolViewReg.opts.inject('active-adv'), block: quotedFooterBlock, useDisclosure: () => ({ expanded: true, toggle: () => {} }) })
  const quotedFooterTool = quotedFooterEl.type(quotedFooterEl.props)
  const quotedFooterText = collectText(findNodes(quotedFooterTool, n => n.props?.className === 'dsh-adv-tool-pre').at(-1)).join('')
  assert.equal(quotedFooterText, quotedAdvice, 'the trailing footer is the only part removed; quoted lines above it survive')
  assert.match(collectText(quotedFooterTool).join(''), /本轮用量: 输入 5 · 输出 6/)

  // A standalone severity note is removed too; only the header badge carries it.
  const severityEl = toolViewReg.component({
    ...toolViewReg.opts.inject('active-adv'),
    block: { kind: 'tool-result', call: { argsRaw: '{"question":"?"}' }, content: [{ type: 'text', text: 'Advisor · mock / m4 · round 6 · BLOCKER\n\n主文。\n\nSeverity: BLOCKER — do not deliver until this is fixed or verified. The user cannot accept delivery while a blocker is unresolved; fix it, then consult the advisor again.\n\nusage: 0 in / 0 out' }] },
    useDisclosure: () => ({ expanded: true, toggle: () => {} }),
  })
  const severityTool = severityEl.type(severityEl.props)
  assert.equal(severityTool.props['data-state'], 'blocker')
  const severityText = collectText(severityTool).join('')
  assert.doesNotMatch(severityText, /Severity:/)
  assert.match(severityText, /本轮用量: 输入 0 · 输出 0/)

  // A bare, malformed Severity note is not whitelisted and stays untouched.
  const badSeverityEl = toolViewReg.component({ ...toolViewReg.opts.inject('active-adv'), block: { kind: 'tool-result', call: { argsRaw: '{"question":"?"}' }, content: [{ type: 'text', text: 'Advisor · mock / m4 · round 7\n\n正文。\n\nSeverity: something else' }] }, useDisclosure: () => ({ expanded: true, toggle: () => {} }) })
  const badSeverityPre = collectText(findNodes(badSeverityEl.type(badSeverityEl.props), n => n.props?.className === 'dsh-adv-tool-pre').at(-1)).join('')
  assert.match(badSeverityPre, /Severity: something else/)

  // Chinese placeholder no longer repeats the keys; the footer hint stays.
  assert.equal(clientSource.includes("chatPlaceholder: '向顾问提问…（Enter 发送"), false)
  assert.ok(clientSource.includes("chatPlaceholder: '向顾问提问…'"))

  // English: natural labels and the same structured rows; history uses in/out.
  localeActive = 'en-US'
  for (const listener of localeListeners) listener()
  try {
    const enToolEl = toolViewReg.component({
      ...toolViewReg.opts.inject('active-adv'),
      block: { kind: 'tool-result', call: { argsRaw: '{"question":"?"}' }, content: [{ type: 'text', text: 'Advisor · mock / m4 · round 8 · MAJOR\n\nAdvice.\n\nSeverity: MAJOR — address this before delivering.\n\nusage: 180 in / 91 out\n\nadvisor so far: 2 call(s), 1.2k in (30% cached), 340 out, 12 thinking, 6.9s, ~$0.01*' }] },
      useDisclosure: () => ({ expanded: true, toggle: () => {} }),
    })
    const enToolText = collectText(enToolEl.type(enToolEl.props)).join('')
    assert.match(enToolText, /Round usage: in 180 · out 91/)
    assert.match(enToolText, /Advisor spend \(this task\): 2 calls · in 1\.2k \(30% cached\) · out 340 · thinking 12 · took 6\.9s · ~\$0\.01\*/)
    assert.doesNotMatch(enToolText, /本轮用量|次调用|缓存|耗时/)
    assert.doesNotMatch(enToolText, /Severity:|advisor so far:|usage: 180 in \/ 91 out/)

    // English review history keeps the natural in/out units.
    await primeDockState('active-adv')
    const enPillTree = headerReg.component({ ...headerReg.opts.inject('active-adv') })
    enPillTree.children[0].type(enPillTree.children[0].props).props.onClick()
    await new Promise(resolve => setTimeout(resolve, 0))
    const enDialogHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
    const enDialogPanel = enDialogHost.type(enDialogHost.props)
    const enDialogText = collectText(enDialogPanel).join('|')
    assert.match(enDialogText, /in 900 · out 120/)
    assert.doesNotMatch(enDialogText, /输入 900/)

    // English placeholder is deduped and the footer still carries the key hint.
    store.setDialogTab('chat')
    const enChatHost = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
    const enChatPanel = enChatHost.type(enChatHost.props)
    const enChatInput = findNode(enChatPanel, n => n.type === 'textarea' && n.props?.className?.includes?.('dsh-adv-chat-input'))
    assert.ok(enChatInput)
    assert.equal(enChatInput.props.placeholder, 'Ask the advisor…')
    assert.doesNotMatch(enChatInput.props.placeholder, /Enter|Shift\+Enter/)
    assert.match(collectText(enChatPanel).join('|'), /Enter sends · Shift\+Enter adds a line/)
  } finally {
    localeActive = 'zh-CN'
    for (const listener of localeListeners) listener()
    store.closeDialog()
  }
}

// ---------------------------------------------------------------------------
// v1.4.3 (UI-27, UI-28): dialog tab / tabpanel semantics, roving tabindex,
// arrow / Home / End navigation, and alert roles on the async error nodes.
// ---------------------------------------------------------------------------
{
  // UI-28: exactly the two asynchronous error containers are alerts; both stay
  // conditional and keep the existing `${copy.error}: ...` text.
  assert.equal((clientSource.match(/className: 'dsh-adv-error'/g) ?? []).length, 2, 'only the two error containers use .dsh-adv-error')
  assert.equal((clientSource.match(/role: 'alert'/g) ?? []).length, 2, 'only chatError and the dialog error are alerts')
  assert.ok(clientSource.includes("chatError === undefined ? null : h('div', { className: 'dsh-adv-error', key: 'err', role: 'alert', 'aria-atomic': true }, `${copy.error}: ${chatError}`)"), 'chatError stays conditional and is an atomic alert with unchanged copy')
  assert.ok(clientSource.includes("error === undefined ? null : h('div', { className: 'dsh-adv-error', key: 'err', role: 'alert', 'aria-atomic': true }, `${copy.error}: ${error}`)"), 'the dialog error stays conditional and is an atomic alert with unchanged copy')
  assert.equal((clientSource.match(/role: 'tabpanel'/g) ?? []).length, 3, 'overview, models and chat panes carry the tabpanel role')
  assert.ok(clientSource.includes(")).filter(el => typeof el.tabIndex !== 'number' || el.tabIndex >= 0)"), 'UI-27: the Tab trap ignores tabindex=-1 entries')
  assert.ok(clientSource.includes("      // v1.4.3 (UI-28): an error belongs to the pane that showed it; clear it\n      // when the tab changes so returning cannot re-announce the old alert.\n      useEffect(() => {\n        setError(undefined)\n        setChatError(undefined)\n      }, [dialogTab])"), 'UI-28: switching tabs clears stale errors')
  assert.ok(clientSource.includes("          setError(undefined)\n          setChatError(undefined)\n          return\n        }\n        if (lastDialogOpenRef.current) return"), 'UI-28: closing the dialog clears stale errors before the next opening')

  const renderDialogPanel = () => {
    const hostEl = heroReg.component({ ...heroReg.opts.inject('blank-adv') }).children[1]
    return hostEl.type(hostEl.props)
  }
  const tabById = (panel, id) => findNode(panel, n => n.props?.role === 'tab' && n.props.id === id)
  const tabPanelOf = (panel) => findNode(panel, n => n.props?.role === 'tabpanel')
  const pressTabKey = (node, key) => {
    let prevented = false
    node.props.onKeyDown({ key, preventDefault: () => { prevented = true } })
    return prevented
  }
  const withFocusSpy = (fn) => {
    const previous = document.getElementById
    const focused = []
    document.getElementById = (id) => ({ focus: () => { focused.push(id) } })
    try {
      fn(focused)
    } finally {
      if (previous === undefined) delete document.getElementById
      else document.getElementById = previous
    }
  }

  // --- chat available: roving tabindex across settings <-> chat ------------
  await primeDockState('active-adv')
  store.setDialogTab('settings')
  store.openDialog('active-adv', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  let panel = renderDialogPanel()
  assert.ok(findNode(panel, n => n.props?.role === 'tablist'), 'the two tabs stay inside a tablist')
  let settingsTab = tabById(panel, 'dsh-adv-tab-settings')
  let chatTab = tabById(panel, 'dsh-adv-tab-chat')
  assert.ok(settingsTab && chatTab, 'both tabs expose stable ids')
  assert.equal(collectText(settingsTab).join(''), '设置', 'the settings tab label is unchanged')
  assert.equal(collectText(chatTab).join(''), '追问顾问', 'the chat tab label is unchanged')
  assert.equal(settingsTab.props['aria-controls'], 'dsh-adv-tabpanel')
  assert.equal(chatTab.props['aria-controls'], 'dsh-adv-tabpanel')
  let tabpanel = tabPanelOf(panel)
  assert.ok(tabpanel, 'the settings pane is a tabpanel')
  assert.equal(tabpanel.props.id, 'dsh-adv-tabpanel', 'the tabpanel id matches aria-controls')
  assert.equal(tabpanel.props['aria-labelledby'], 'dsh-adv-tab-settings', 'the settings tabpanel is labelled by the settings tab')
  assert.equal(settingsTab.props['aria-selected'], true)
  assert.equal(settingsTab.props.tabIndex, 0, 'the selected settings tab is in the Tab order')
  assert.equal(chatTab.props['aria-selected'], false)
  assert.equal(chatTab.props.tabIndex, -1, 'an unselected enabled tab is not in the Tab order')
  assert.equal(chatTab.props['aria-disabled'], undefined, 'the enabled chat tab is not aria-disabled')

  // The model-picker view stays inside the same tabpanel contract.
  findNode(panel, n => n.props?.className === 'dsh-adv-model-row').props.onClick()
  assert.equal(store.getDialogView(), 'models')
  panel = renderDialogPanel()
  tabpanel = tabPanelOf(panel)
  assert.ok(tabpanel && tabpanel.props['data-adv-view'] === 'models', 'the model view is still the settings tabpanel')
  assert.equal(tabpanel.props.id, 'dsh-adv-tabpanel')
  assert.equal(tabpanel.props['aria-labelledby'], 'dsh-adv-tab-settings')
  findNode(panel, n => n.props?.['data-adv-back'] === true).props.onClick()
  assert.equal(store.getDialogView(), 'overview')
  panel = renderDialogPanel()

  // ArrowRight: settings -> chat, focus follows to the chat tab.
  settingsTab = tabById(panel, 'dsh-adv-tab-settings')
  withFocusSpy((focused) => {
    assert.equal(pressTabKey(settingsTab, 'ArrowRight'), true, 'ArrowRight is consumed on the tab')
    assert.equal(store.getDialogTab(), 'chat', 'ArrowRight selects the chat tab when it is available')
    assert.deepEqual([...focused], ['dsh-adv-tab-chat'], 'focus moves to the target tab')
  })
  panel = renderDialogPanel()
  settingsTab = tabById(panel, 'dsh-adv-tab-settings')
  chatTab = tabById(panel, 'dsh-adv-tab-chat')
  tabpanel = tabPanelOf(panel)
  assert.equal(settingsTab.props['aria-selected'], false)
  assert.equal(settingsTab.props.tabIndex, -1, 'the unselected settings tab leaves the Tab order')
  assert.equal(chatTab.props['aria-selected'], true)
  assert.equal(chatTab.props.tabIndex, 0, 'the selected chat tab enters the Tab order')
  assert.match(tabpanel.props.className, /dsh-adv-chat/, 'the chat pane itself is the tabpanel')
  assert.equal(tabpanel.props.id, 'dsh-adv-tabpanel')
  assert.equal(tabpanel.props['aria-labelledby'], 'dsh-adv-tab-chat', 'the panel is labelled by the currently selected tab')

  // ArrowRight from the last available tab wraps to settings.
  withFocusSpy((focused) => {
    assert.equal(pressTabKey(chatTab, 'ArrowRight'), true)
    assert.equal(store.getDialogTab(), 'settings', 'ArrowRight wraps from chat to settings')
    assert.deepEqual([...focused], ['dsh-adv-tab-settings'])
  })
  panel = renderDialogPanel()

  // ArrowLeft from the first available tab wraps back to chat.
  withFocusSpy((focused) => {
    assert.equal(pressTabKey(tabById(panel, 'dsh-adv-tab-settings'), 'ArrowLeft'), true)
    assert.equal(store.getDialogTab(), 'chat', 'ArrowLeft wraps from settings to chat')
    assert.deepEqual([...focused], ['dsh-adv-tab-chat'])
  })
  panel = renderDialogPanel()

  // ArrowLeft from chat moves to settings.
  withFocusSpy((focused) => {
    assert.equal(pressTabKey(tabById(panel, 'dsh-adv-tab-chat'), 'ArrowLeft'), true)
    assert.equal(store.getDialogTab(), 'settings', 'ArrowLeft moves from chat back to settings')
    assert.deepEqual([...focused], ['dsh-adv-tab-settings'])
  })
  panel = renderDialogPanel()

  // End: settings -> chat; Home: chat -> settings.
  withFocusSpy((focused) => {
    assert.equal(pressTabKey(tabById(panel, 'dsh-adv-tab-settings'), 'End'), true)
    assert.equal(store.getDialogTab(), 'chat', 'End selects the last available tab')
    assert.deepEqual([...focused], ['dsh-adv-tab-chat'])
  })
  panel = renderDialogPanel()
  withFocusSpy((focused) => {
    assert.equal(pressTabKey(tabById(panel, 'dsh-adv-tab-chat'), 'Home'), true)
    assert.equal(store.getDialogTab(), 'settings', 'Home selects the first available tab')
    assert.deepEqual([...focused], ['dsh-adv-tab-settings'])
  })
  panel = renderDialogPanel()

  // Home on the first tab and End on the last tab are no-ops for the store.
  assert.equal(pressTabKey(tabById(panel, 'dsh-adv-tab-settings'), 'Home'), true)
  assert.equal(store.getDialogTab(), 'settings', 'Home on settings keeps settings')
  assert.equal(pressTabKey(tabById(panel, 'dsh-adv-tab-settings'), 'End'), true)
  assert.equal(store.getDialogTab(), 'chat')
  panel = renderDialogPanel()
  assert.equal(pressTabKey(tabById(panel, 'dsh-adv-tab-chat'), 'End'), true)
  assert.equal(store.getDialogTab(), 'chat', 'End on chat keeps chat')

  // Existing click behaviour is unchanged for both tabs.
  panel = renderDialogPanel()
  tabById(panel, 'dsh-adv-tab-settings').props.onClick()
  assert.equal(store.getDialogTab(), 'settings', 'clicking the settings tab still switches')
  panel = renderDialogPanel()
  tabById(panel, 'dsh-adv-tab-chat').props.onClick()
  assert.equal(store.getDialogTab(), 'chat', 'clicking the enabled chat tab still switches')
  store.closeDialog()
  store.setDialogTab('settings')

  // --- chat unavailable: arrow keys only move among usable tabs ------------
  await primeDockState('disabled-adv')
  store.openDialog('disabled-adv', null)
  await new Promise(resolve => setTimeout(resolve, 0))
  panel = renderDialogPanel()
  settingsTab = tabById(panel, 'dsh-adv-tab-settings')
  chatTab = tabById(panel, 'dsh-adv-tab-chat')
  assert.equal(chatTab.props.tabIndex, -1, 'the unavailable chat tab is never in the Tab order')
  assert.equal(chatTab.props['aria-disabled'], 'true', 'the unavailable chat tab keeps aria-disabled')
  assert.equal(chatTab.props['aria-describedby'], 'dsh-adv-chat-tab-reason', 'the unavailable chat tab keeps its visible reason')
  assert.equal(chatTab.props['aria-selected'], false)
  assert.equal(settingsTab.props.tabIndex, 0, 'settings stays the only tabbable tab')
  assert.equal(settingsTab.props['aria-controls'], 'dsh-adv-tabpanel')
  assert.equal(chatTab.props['aria-controls'], 'dsh-adv-tabpanel')
  assert.equal(tabPanelOf(panel).props['aria-labelledby'], 'dsh-adv-tab-settings')
  assert.ok(findNode(panel, n => n.props?.id === 'dsh-adv-chat-tab-reason'), 'the reason node still exists')

  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    withFocusSpy((focused) => {
      assert.equal(pressTabKey(settingsTab, key), true, `${key} is still handled on the usable settings tab`)
      assert.equal(store.getDialogTab(), 'settings', `${key} skips the unavailable chat tab`)
      assert.deepEqual([...focused], ['dsh-adv-tab-settings'], `${key} keeps focus on the only usable tab`)
    })
  }
  // UI-27 follow-up: a stale chat selection is rendered as settings while chat
  // is unavailable, so aria-selected / tabIndex / pane / panel label agree.
  let chatMousePrevented = false
  chatTab.props.onMouseDown({ preventDefault: () => { chatMousePrevented = true } })
  assert.equal(chatMousePrevented, true, 'mousedown on the unavailable chat tab is cancelled so it cannot take focus')
  store.setDialogTab('chat')
  panel = renderDialogPanel()
  assert.equal(store.getDialogTab(), 'chat', 'the store can still hold a stale chat selection')
  assert.equal(tabById(panel, 'dsh-adv-tab-settings').props['aria-selected'], true, 'a stale chat selection falls back to selected settings')
  assert.equal(tabById(panel, 'dsh-adv-tab-settings').props.tabIndex, 0, 'settings stays tabbable for a stale selection')
  assert.equal(tabById(panel, 'dsh-adv-tab-chat').props['aria-selected'], false, 'the unavailable chat tab never claims selection')
  assert.equal(tabById(panel, 'dsh-adv-tab-chat').props.tabIndex, -1, 'the unavailable chat tab never enters the Tab order')
  assert.equal(tabPanelOf(panel).props['data-adv-view'], 'overview', 'a stale chat selection still renders the settings overview')
  assert.equal(tabPanelOf(panel).props['aria-labelledby'], 'dsh-adv-tab-settings', 'the panel label follows the effective tab')
  store.setDialogTab('settings')
  panel = renderDialogPanel()
  // Even a synthetic key event on the unavailable tab cannot move selection.
  let disabledPrevented = false
  chatTab.props.onKeyDown({ key: 'ArrowLeft', preventDefault: () => { disabledPrevented = true } })
  assert.equal(disabledPrevented, false, 'the unavailable tab does not claim arrow keys')
  assert.equal(store.getDialogTab(), 'settings', 'the unavailable tab cannot be selected by keyboard')
  chatTab.props.onClick()
  assert.equal(store.getDialogTab(), 'settings', 'clicking the unavailable tab still does not switch')
  store.closeDialog()
  store.setDialogTab('settings')
  await new Promise(resolve => setTimeout(resolve, 0))
}

console.log('advisor-mode client tests passed')
