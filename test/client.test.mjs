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
globalThis.fetch = async (url) => ({
  ok: true,
  status: 200,
  json: async () => ({
    active: !String(url).includes('std-1'),
    isBlank: String(url).includes('blank'),
    selection: { provider: 'mock', model: 'm4', reasoningEffort: 'high' },
    intervention: 'on_demand',
    reviewEverySteps: 10,
    providers: [{ provider: 'mock', name: 'Mock', models: [{ model: 'm4', name: 'M4', efforts: ['low', 'high'] }] }],
  }),
})

vm.runInThisContext(clientSource, { filename: 'client.js' })
assert.ok(registeredModule && registeredModule.id === '@fuyu1993/dsh-advisor-mode')

const ReactStub = {
  Fragment: Symbol('Fragment'),
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  useEffect: () => {},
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
    if (service === 'sessions') {
      return {
        list: {
          getSnapshot: () => ({ byId: sessionsMap }),
          subscribe: () => () => {},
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

console.log('advisor-mode client tests passed')
