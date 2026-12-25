#!/usr/bin/env node
/*
 * Host mount & DSH 0.4 contract check (v1.2.0 / DECOUPLE-6).
 *
 * v1.1.0 moved the advisor runtime to the Host level and v1.2.0 removed the
 * default `advisor` agent preset (with its copy of Standard's 24 plugin rows).
 * This script therefore no longer compares a preset inventory against
 * Standard's. Instead it verifies:
 *
 *   1. the default `cordis.patch.yml` mounts exactly the Host-level runtime
 *      (`advisor-core`) and UI (`advisor-mode-api`) rows — no agent preset;
 *   2. the optional `legacy-preset.patch.yml` still declares `advisor` for old
 *      sessions, carries plugin rows but no advisor runtime row of its own;
 *   3. package exports / published `files` include both patch files and point
 *      at existing entry points, and `dsh.bundle.patch` auto-loads only the
 *      default Host patch;
 *   4. the DSH 0.4 core services the Host runtime relies on resolve and expose
 *      the primitives it uses (`tools`, `AgentToolRegistry`, `systemPrompt`
 *      dynamic sections with retirement, and the preset loader).
 *
 *   npm run check:preset                    # the Desktop app on this machine
 *   DSH_INSTALL_DIR=/path/to/dsh npm run check:preset
 *
 * Desktop ships DSH inside `app.asar`, which only an asar-aware runtime can
 * read: run it through `DSH_NODE_EXECUTABLE` (the packaged Electron binary)
 * with `ELECTRON_RUN_AS_NODE=1`, as `npm run check:preset` does.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = '@fuyu1993/dsh-advisor-mode'
const INSTALL_DIR = process.env.DSH_INSTALL_DIR
  ?? '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh'

let failures = 0

/**
 * Read the `- id:` rows directly under the top-level `- insert:` list of a
 * patch file (rows indented 4 spaces) with their full indented block text.
 * @param {string} text patch YAML
 * @returns {{ id: string, name: string | undefined, block: string }[]}
 */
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
    if (/^\S/.test(line)) {
      current = undefined
      continue
    }
    if (current === undefined) continue
    current.block += `${line}\n`
    if (current.name === undefined) {
      const name = /^\s+name:\s*'?([^'\s]+)'?\s*$/.exec(line)
      if (name !== null) current.name = name[1]
    }
  }
  return rows
}

/**
 * Read the `plugins:` entries of one preset block (same simple YAML subset the
 * plugin files use: `- id:` at pluginsIndent + 2 and `name:` deeper).
 * @param {string} block preset row block text
 * @returns {{ id: string, name: string }[]}
 */
function pluginRows(block) {
  const rows = []
  let pluginsIndent = -1
  let row
  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim()
    const indent = line.length - line.trimStart().length
    if (/^plugins:\s*$/.test(trimmed)) {
      pluginsIndent = indent
      continue
    }
    if (pluginsIndent < 0) continue
    if (trimmed !== '' && indent <= pluginsIndent) {
      pluginsIndent = -1
      continue
    }
    const idMatch = /^-\s*id:\s*'?([^'\s]+)'?\s*$/.exec(trimmed)
    if (idMatch !== null && indent === pluginsIndent + 2) {
      row = { id: idMatch[1], name: '' }
      rows.push(row)
      continue
    }
    const nameMatch = /^name:\s*'?([^'\s]+)'?\s*$/.exec(trimmed)
    // Only fill an unset row name: nested `cordis:group` child `name:` lines
    // are deeper and must not overwrite the parent row's name.
    if (nameMatch !== null && row !== undefined && row.name === '' && indent > pluginsIndent + 2) row.name = nameMatch[1]
  }
  return rows
}

// ---------------------------------------------------------------------------
// 1. Default cordis.patch.yml: Host-level rows only, no agent preset.
// ---------------------------------------------------------------------------
try {
  const patchText = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  const rows = insertRows(patchText)
  // Strip YAML comments so an explanatory comment mentioning a legacy preset
  // never trips the forbidden-rows check.
  const patchCode = patchText.replace(/^[ \t]*#.*$/gm, '')
  if (/@deepseek-ai\/dsh-agent-preset|preset-advisor/.test(patchCode)) {
    console.error('host mount: cordis.patch.yml must not register agent presets; move legacy presets to legacy-preset.patch.yml.')
    failures++
  }
  if (rows.length !== 2 || !rows.some(row => row.id === 'advisor-core') || !rows.some(row => row.id === 'advisor-mode-api')) {
    console.error(`host mount: cordis.patch.yml must contain exactly the two Host rows advisor-core and advisor-mode-api (found: ${rows.map(row => row.id).join(', ') || 'none'}).`)
    failures++
  }
  const coreRow = rows.find(row => row.id === 'advisor-core')
  const apiRow = rows.find(row => row.id === 'advisor-mode-api')
  if (coreRow === undefined) {
    console.error(`host mount: cordis.patch.yml has no top-level advisor-core row (${SELF}/core).`)
    failures++
  } else {
    if (coreRow.name !== `${SELF}/core`) {
      console.error(`host mount: advisor-core must load ${SELF}/core (found ${coreRow.name ?? 'no name'}).`)
      failures++
    }
    if (!/defaultEnabled:\s*false/.test(coreRow.block)) {
      console.error('host mount: the top-level advisor-core row must set defaultEnabled: false.')
      failures++
    }
    if (!/excludedPresets:\s*\[[^\]]*chat/.test(coreRow.block)) {
      console.error('host mount: the top-level advisor-core row must list chat in excludedPresets.')
      failures++
    }
  }
  if (apiRow === undefined || apiRow.name !== SELF || !/hostUi:\s*true/.test(apiRow.block)) {
    console.error(`host mount: cordis.patch.yml has no top-level ${SELF} hostUi: true row.`)
    failures++
  }
} catch (error) {
  console.error(`host mount: cannot read cordis.patch.yml (${error.message}).`)
  failures++
}

// ---------------------------------------------------------------------------
// 2. Optional legacy-preset.patch.yml: old `advisor` sessions only.
// ---------------------------------------------------------------------------
try {
  const legacyText = readFileSync(join(root, 'legacy-preset.patch.yml'), 'utf8')
  const rows = insertRows(legacyText)
  const preset = rows.find(row => row.id === 'preset-advisor')
  if (preset === undefined) {
    console.error('legacy preset: legacy-preset.patch.yml has no preset-advisor row.')
    failures++
  } else {
    if (preset.name !== '@deepseek-ai/dsh-agent-preset') {
      console.error(`legacy preset: preset-advisor must use @deepseek-ai/dsh-agent-preset (found ${preset.name ?? 'no name'}).`)
      failures++
    }
    if (!/^\s{8}id:\s*advisor\s*$/m.test(preset.block)) {
      console.error('legacy preset: preset-advisor must declare config.id: advisor.')
      failures++
    }
    const plugins = pluginRows(preset.block)
    if (plugins.length === 0) {
      console.error('legacy preset: preset-advisor has no plugin rows.')
      failures++
    }
    if (plugins.length > 0 && !plugins.some(row => row.id === 'persona')) {
      console.error('legacy preset: preset-advisor is missing the persona row; it is not a usable Standard-like preset.')
      failures++
    }
    const duplicate = plugins.filter(row => row.name === SELF || row.name === `${SELF}/core`)
    if (duplicate.length > 0) {
      console.error(`legacy preset: preset-advisor must not carry an advisor runtime row (${duplicate.map(row => row.id).join(', ')}); the Host-level advisor-core serves it.`)
      failures++
    }
    if (rows.length !== 1) {
      console.error(`legacy preset: legacy-preset.patch.yml must contain only the preset-advisor row (found: ${rows.map(row => row.id).join(', ')}).`)
      failures++
    }
  }
} catch (error) {
  console.error(`legacy preset: cannot read legacy-preset.patch.yml (${error.message}).`)
  failures++
}

// ---------------------------------------------------------------------------
// 3. Package manifest: exports, published files, bundle patch wiring.
// ---------------------------------------------------------------------------
try {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  for (const key of ['.', './core', './legacy-preset.patch.yml']) {
    const target = manifest.exports?.[key]
    if (typeof target !== 'string') {
      console.error(`package exports: missing "${key}" entry in package.json.`)
      failures++
      continue
    }
    try {
      readFileSync(join(root, target))
    } catch {
      console.error(`package exports: "${key}" points at ${target}, which does not exist.`)
      failures++
    }
  }
  const files = Array.isArray(manifest.files) ? manifest.files : []
  for (const required of ['cordis.patch.yml', 'legacy-preset.patch.yml', 'core.js', 'index.js', 'client.js']) {
    if (!files.includes(required)) {
      console.error(`package files: "${required}" is missing from the published file list.`)
      failures++
    }
  }
  if (manifest.dsh?.bundle?.patch !== './cordis.patch.yml') {
    console.error(`package bundle: dsh.bundle.patch must be "./cordis.patch.yml" (legacy-preset.patch.yml is opt-in); found ${JSON.stringify(manifest.dsh?.bundle?.patch)}.`)
    failures++
  }
} catch (error) {
  console.error(`check:preset: cannot read package.json (${error.message}).`)
  failures++
}

// ---------------------------------------------------------------------------
// 4. DSH 0.4 core services the Host-level runtime depends on.
// ---------------------------------------------------------------------------
let requireFrom
try {
  requireFrom = createRequire(join(INSTALL_DIR, 'package.json'))
} catch (error) {
  console.error(`check:preset: cannot resolve from ${INSTALL_DIR} (${error.message}).`)
  console.error('Run it with ELECTRON_RUN_AS_NODE=1 and the packaged Electron binary when DSH lives in app.asar.')
  process.exit(1)
}

for (const specifier of ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-tools/pipeline', '@deepseek-ai/dsh-system-prompt', '@deepseek-ai/dsh-agent-preset']) {
  try {
    requireFrom.resolve(specifier)
  } catch {
    console.error(`host contract: ${specifier} does not resolve from this DSH installation.`)
    failures++
  }
}
try {
  const toolsEntry = requireFrom.resolve('@deepseek-ai/dsh-tools/pipeline')
  // Resolve the pipeline entry's first static re-export target (whatever the
  // bundler chunk is named in this DSH build) and verify the registry symbol.
  const toolsSource = readFileSync(toolsEntry, 'utf8')
  const target = /from\s+["'](\.\/[^"']+)["']/.exec(toolsSource)?.[1]
  const targetSource = target === undefined ? '' : readFileSync(join(dirname(toolsEntry), target), 'utf8')
  if (!/AgentToolRegistry/.test(toolsSource + targetSource)) {
    console.error('host contract: @deepseek-ai/dsh-tools/pipeline no longer exports AgentToolRegistry.')
    failures++
  }
} catch {}
try {
  const promptEntry = requireFrom.resolve('@deepseek-ai/dsh-system-prompt')
  const promptSource = readFileSync(promptEntry, 'utf8')
  if (!/retirement/.test(promptSource) || !/section\(/.test(promptSource)) {
    console.error('host contract: @deepseek-ai/dsh-system-prompt no longer supports section({ text, retirement }).')
    failures++
  }
} catch {}

if (failures > 0) {
  console.error(`check:preset: ${failures} problem(s) against ${INSTALL_DIR}`)
  process.exit(1)
}
console.log('check:preset: Host-level mount contract (2 rows, no default preset), legacy-preset.patch.yml, package exports/files, and DSH 0.4 core services hold.')
