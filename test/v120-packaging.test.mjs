import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// ===========================================================================
// v1.2.0 packaging & migration invariants (DECOUPLE-6 / 7 / 8):
// the default bundle patch mounts only Host-level rows, the legacy `advisor`
// preset is an opt-in patch file, package exports/files carry both, and the
// rewritten check-preset script validates the Host contract without Standard.
// ===========================================================================
const root = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const defaultPatch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
const legacyPatch = readFileSync(join(root, 'legacy-preset.patch.yml'), 'utf8')

/** Top-level `- insert:` rows: `    - id:` followed by their indented block. */
function insertRows(text) {
  const rows = []
  let current
  for (const line of text.split(/\r?\n/)) {
    const top = /^    - id:\s*'?([^'\s]+)'?\s*$/.exec(line)
    if (top !== null) {
      current = { id: top[1], name: undefined, block: '' }
      rows.push(current)
      continue
    }
    if (/^\S/.test(line)) { current = undefined; continue }
    if (current === undefined) continue
    current.block += `${line}\n`
    if (current.name === undefined) {
      const name = /^\s+name:\s*'?([^'\s]+)'?\s*$/.exec(line)
      if (name !== null) current.name = name[1]
    }
  }
  return rows
}

// ---- 1. default cordis.patch.yml is Host-only ------------------------------
assert.equal(manifest.version, '1.4.3')
assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml', 'bundle auto-loads only the Host patch')
assert.ok(!defaultPatch.includes('preset-advisor'), 'default patch must not register preset-advisor')
assert.ok(!defaultPatch.includes('@deepseek-ai/dsh-agent-preset'), 'default patch must not register any agent preset')
const defaultRows = insertRows(defaultPatch)
assert.deepEqual(defaultRows.map(row => row.id), ['advisor-mode-api', 'advisor-core'], 'default patch has exactly the two Host rows')
const apiRow = defaultRows.find(row => row.id === 'advisor-mode-api')
const coreRow = defaultRows.find(row => row.id === 'advisor-core')
assert.equal(apiRow.name, '@fuyu1993/dsh-advisor-mode')
assert.match(apiRow.block, /hostUi:\s*true/)
assert.equal(coreRow.name, '@fuyu1993/dsh-advisor-mode/core')
assert.match(coreRow.block, /defaultEnabled:\s*false/)
assert.match(coreRow.block, /excludedPresets:\s*\[[^\]]*chat/)
// The old 24-row Standard copy must be gone from the default patch.
assert.ok(!/name:\s*'@deepseek-ai\/dsh-tool-fs'/.test(defaultPatch), 'no Standard tool inventory remains in the default patch')
assert.ok(defaultPatch.split(/\r?\n/).length < 90, 'default patch is just the Host configuration')

// ---- 2. legacy-preset.patch.yml is the opt-in compatibility file -----------
const legacyRows = insertRows(legacyPatch)
assert.equal(legacyRows.length, 1)
const legacyPreset = legacyRows[0]
assert.equal(legacyPreset.id, 'preset-advisor')
assert.equal(legacyPreset.name, '@deepseek-ai/dsh-agent-preset')
assert.match(legacyPreset.block, /^\s{8}id:\s*advisor\s*$/m, 'legacy preset config.id is advisor')
assert.match(legacyPreset.block, /^\s{8}name:/m)
assert.match(legacyPreset.block, /^\s{8}order:\s*\d+/m)
assert.match(legacyPreset.block, /plugins:\s*$/m)
assert.ok(!/@fuyu1993\/dsh-advisor-mode/.test(legacyPreset.block), 'legacy preset must not mount an advisor runtime row')
// The legacy plugin inventory is moved (not deleted): key rows survived.
for (const rowId of ['persona', 'tool-fs', 'tool-bash', 'tool-cordis', 'tool-document']) {
  assert.match(legacyPreset.block, new RegExp(`^\\s+- id:\\s*${rowId}\\s*$`, 'm'), `legacy preset keeps ${rowId}`)
}
const legacyPluginRows = [...legacyPreset.block.matchAll(/^          - id:\s*'?([^'\s]+)'?\s*$/gm)].map(m => m[1])
assert.equal(legacyPluginRows.length, 24, 'legacy preset preserves the full Standard plugin inventory')
assert.ok(!legacyPluginRows.includes('advisor'), 'legacy preset has no advisor plugin row')
// The opt-in file is not referenced by the default assembly.
assert.ok(!defaultPatch.includes('legacy-preset.patch.yml') || !/- insert:\s*\n\s+- id: preset-advisor/.test(defaultPatch))
// Legacy overlay mounts no Host runtime of its own (check parsed rows, not
// header comments).
assert.deepEqual(legacyRows.map(row => row.name), ['@deepseek-ai/dsh-agent-preset'])
assert.ok(!legacyRows.some(row => ['advisor-mode-api', 'advisor-core'].includes(row.id)))
assert.ok(!/hostUi:\s*true/.test(legacyRows[0].block))

// ---- 3. package manifest exports/files -------------------------------------
assert.equal(manifest.dependencies, undefined, 'zero runtime dependencies')
assert.ok(manifest.files.includes('cordis.patch.yml'))
assert.ok(manifest.files.includes('legacy-preset.patch.yml'))
assert.ok(manifest.files.includes('core.js'))
assert.ok(manifest.files.includes('index.js'))
assert.ok(manifest.files.includes('client.js'))
assert.equal(manifest.exports['./legacy-preset.patch.yml'], './legacy-preset.patch.yml')
for (const key of ['.', './core', './legacy-preset.patch.yml']) {
  const target = manifest.exports[key]
  assert.equal(typeof target, 'string', `exports[${key}] is a string`)
  assert.ok(existsSync(join(root, target)), `exports[${key}] -> ${target} exists`)
}

// ---- 4. rewritten check-preset.mjs: positive + negative fake DSH fixtures --
// No YAML parser and no real DSH install are needed: the fake DSH exposes the
// same minimal module layout check-preset inspects. `standard.patch.yml` is
// deliberately absent, proving the Standard comparison is gone.
function makeFakeDsh(overrides = {}) {
  const base = mkdtempSync(join(tmpdir(), 'advisor-v120-fake-dsh-'))
  const mods = join(base, 'node_modules', '@deepseek-ai')
  const write = (path, text) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text) }
  write(join(mods, 'dsh', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.3.0' }))
  const pkg = (name, exports) => JSON.stringify({ name, version: '0.3.0', type: 'module', ...(exports === undefined ? {} : { exports }) })
  write(join(mods, 'dsh-tools', 'package.json'), pkg('@deepseek-ai/dsh-tools', { '.': './lib/index.js', './pipeline': './lib/pipeline.js' }))
  write(join(mods, 'dsh-tools', 'lib', 'index.js'), 'export const tools = {}\n')
  write(join(mods, 'dsh-tools', 'lib', 'pipeline.js'), "export { AgentToolRegistry } from './shared-chunk.js'\n")
  write(join(mods, 'dsh-tools', 'lib', 'shared-chunk.js'), 'export class AgentToolRegistry {}\n')
  write(join(mods, 'dsh-system-prompt', 'package.json'), pkg('@deepseek-ai/dsh-system-prompt', { '.': './lib/index.js' }))
  write(join(mods, 'dsh-system-prompt', 'lib', 'index.js'), 'export function section(spec) { return spec?.retirement }\n')
  write(join(mods, 'dsh-agent-preset', 'package.json'), pkg('@deepseek-ai/dsh-agent-preset', { '.': './lib/index.js' }))
  write(join(mods, 'dsh-agent-preset', 'lib', 'index.js'), 'export default {}\n')
  for (const [file, text] of Object.entries(overrides)) write(join(base, file), text)
  return { base, dsh: join(mods, 'dsh') }
}

const scriptPath = join(root, 'scripts', 'check-preset.mjs')
const runCheck = (dsh) => execFileSync(process.execPath, [scriptPath], {
  env: { ...process.env, DSH_INSTALL_DIR: dsh },
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
})

{
  const fake = makeFakeDsh()
  try {
    // The fake installation has NO dsh-web-app / standard.patch.yml: a passing
    // run proves the checker no longer depends on Standard's preset inventory.
    const out = runCheck(fake.dsh)
    assert.match(out, /Host-level mount contract \(2 rows, no default preset\)/)
    assert.match(out, /legacy-preset\.patch\.yml/)
  } finally {
    rmSync(fake.base, { recursive: true, force: true })
  }
}

{
  // Negative: the pipeline no longer exports AgentToolRegistry -> non-zero and
  // a host contract diagnostic (not a crash).
  const fake = makeFakeDsh({
    'node_modules/@deepseek-ai/dsh-tools/lib/pipeline.js': 'export const somethingElse = 1\n',
    'node_modules/@deepseek-ai/dsh-tools/lib/shared-chunk.js': 'export const noRegistry = 2\n',
  })
  try {
    let error
    try { runCheck(fake.dsh) } catch (cause) { error = cause }
    assert.ok(error, 'missing AgentToolRegistry fails the check')
    assert.notEqual(error.status, 0)
    assert.match(String(error.stderr), /no longer exports AgentToolRegistry/)
  } finally {
    rmSync(fake.base, { recursive: true, force: true })
  }
}

{
  // Negative: systemPrompt without section({ retirement }) support -> reported.
  const fake = makeFakeDsh({
    'node_modules/@deepseek-ai/dsh-system-prompt/lib/index.js': 'export const nothing = 1\n',
  })
  try {
    let error
    try { runCheck(fake.dsh) } catch (cause) { error = cause }
    assert.ok(error, 'missing section({retirement}) support fails the check')
    assert.notEqual(error.status, 0)
    assert.match(String(error.stderr), /no longer supports section/)
  } finally {
    rmSync(fake.base, { recursive: true, force: true })
  }
}

// ---- 5. behaviour of the legacy preset default-enable stays intact ---------
// (When users opt into legacy-preset.patch.yml, old advisor sessions are
// enabled for the advisor by default; this is covered by host-decouple tests
// for presetId 'advisor'. Here we only assert the legacy file's presence of
// `advisor` config id matches that expectation path.)
assert.match(legacyPreset.block, /^\s{8}id:\s*advisor\s*$/m)

console.log('advisor-mode v1.4.3 packaging & migration tests passed')
