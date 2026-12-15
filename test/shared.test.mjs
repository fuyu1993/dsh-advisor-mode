import assert from 'node:assert/strict'
import { readModelCatalogue, rootSessionIdOf, withTimeout, mapLimit, clip, routeIdentity } from '../shared.js'

// 1. rootSessionIdOf walks parentSession links with a cycle guard.
const sessions = new Map([
  ['root', { header: { id: 'root' } }],
  ['child', { header: { id: 'child', parentSession: 'root' } }],
])
const ctx = { get: (name) => (name === 'sessions' ? sessions : undefined) }
assert.equal(rootSessionIdOf(ctx, sessions.get('child')), 'root')
assert.equal(rootSessionIdOf(ctx, sessions.get('root')), 'root')
assert.equal(rootSessionIdOf(ctx, undefined), undefined)
// A broken chain (parent missing from the registry) returns the parent id.
assert.equal(rootSessionIdOf(ctx, { header: { id: 'orphan', parentSession: 'gone' } }), 'gone')
// A cycle terminates instead of looping forever.
const cyc = new Map([['a', { header: { id: 'a', parentSession: 'b' } }], ['b', { header: { id: 'b', parentSession: 'a' } }]])
assert.equal(rootSessionIdOf({ get: () => cyc }, cyc.get('a')), 'b')

// 2. withTimeout resolves the promise or undefined when the bound expires.
assert.equal(await withTimeout(Promise.resolve(7), 50), 7)
let aborted = false
const controller = { abort() { aborted = true } }
// The timeout timer is unref'd (it must not keep a Host alive), so hold the loop open here.
const keepAlive = new Promise(resolve => setTimeout(resolve, 40))
assert.equal(await withTimeout(new Promise(() => {}), 10, controller), undefined)
await keepAlive
assert.equal(aborted, true)

// 3. mapLimit keeps order and respects the limit.
let inFlight = 0
let peak = 0
const out = await mapLimit([1, 2, 3, 4, 5], 2, async (item) => {
  inFlight += 1
  peak = Math.max(peak, inFlight)
  await new Promise(resolve => setTimeout(resolve, 5))
  inFlight -= 1
  return item * 2
})
assert.deepEqual(out, [2, 4, 6, 8, 10])
assert.ok(peak <= 2, `at most 2 workers in flight (peak ${peak})`)

// 4. clip and routeIdentity keep their old semantics.
assert.equal(clip('abcdef', 3), 'abc\n…[truncated 3 chars]')
assert.equal(routeIdentity(null), 'none')
assert.equal(routeIdentity(undefined), 'unset')
assert.equal(routeIdentity({ provider: 'p', model: 'm', reasoningEffort: 'low' }), 'p\u0000m\u0000low')

// 5. readModelCatalogue caches per llm instance for 60s, shares one in-flight build,
//    and forceRefresh bypasses the cache.
let listCalls = 0
let infoCalls = 0
const fakeLlm = {
  listProviders: () => [{ id: 'mock', name: 'Mock' }],
  listModels: async () => { listCalls += 1; return [{ id: 'reviewer', name: 'Reviewer', inputModalities: ['text', 'image'] }] },
  resolveModelInfo: async (provider, model) => { infoCalls += 1; return { context: { contextWindow: 32000 }, reasoning: { efforts: [{ id: 'low' }] }, inputModalities: ['text', 'image'] } },
}
const [first, second] = await Promise.all([readModelCatalogue(fakeLlm), readModelCatalogue(fakeLlm)])
assert.equal(first, second, 'concurrent readers share one build')
assert.equal(listCalls, 1, 'single-flight listModels')
assert.equal(infoCalls, 1)
const again = await readModelCatalogue(fakeLlm)
assert.equal(listCalls, 1, 'a fresh cache is reused')
assert.equal(again.providers[0].models[0].efforts[0], 'low')
assert.equal(again.providers[0].models[0].supportsImages, true)
await readModelCatalogue(fakeLlm, { forceRefresh: true })
assert.equal(listCalls, 2, 'forceRefresh bypasses the cache')

// 6. Distinct llm instances are isolated (tests with mock services stay independent).
const otherLlm = {
  listProviders: () => [{ id: 'other', name: 'Other' }],
  listModels: async () => [{ id: 'm', name: 'M' }],
}
const other = await readModelCatalogue(otherLlm)
assert.equal(other.providers[0].provider, 'other')

console.log('advisor-mode shared tests passed')
