#!/usr/bin/env node
/*
 * Preset drift check.
 *
 * `advisor` restates Standard's complete plugin inventory because an override
 * replaces the whole `config.plugins` list. That copy silently rots: DSH renamed
 * `@deepseek-ai/dsh-tool-office` to `@deepseek-ai/dsh-tool-document` in
 * 0.2.3-alpha.2, and a row naming the old package breaks the preset.
 *
 * This script compares the inventory in `cordis.patch.yml` with the Standard
 * preset of one DSH installation and resolves every named package, so a rename
 * or a removed row fails here instead of inside a session.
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
// v1.0.0 (NEXT-21): the runtime is also exported as the standalone subpath
// `@fuyu1993/dsh-advisor-mode/core`, which is what the preset row mounts.
const SELF_NAMES = new Set([SELF, `${SELF}/core`])
const INSTALL_DIR = process.env.DSH_INSTALL_DIR
  ?? '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh'

/**
 * Read the `plugins:` rows of the preset defined by a patch file.
 * @param {string} text patch YAML
 * @param {string} presetId preset id whose `plugins` list to read
 * @returns {{ id: string, name: string }[]}
 */
function presetRows(text, presetId) {
  const lines = text.split(/\r?\n/)
  const rows = []
  let inPreset = false
  let presetIndent = -1
  let pluginsIndent = -1
  let row = undefined
  for (const line of lines) {
    const trimmed = line.trim()
    const indent = line.length - line.trimStart().length
    if (/^- insert:/.test(trimmed)) continue
    const idMatch = /^-?\s*id:\s*'?([^'\s]+)'?$/.exec(trimmed)
    if (idMatch && indent <= 4 && idMatch[1] === presetId) {
      inPreset = true
      presetIndent = indent
      continue
    }
    if (!inPreset) continue
    if (trimmed !== '' && indent <= presetIndent) {
      inPreset = false
      continue
    }
    if (/^-?\s*plugins:\s*$/.test(trimmed) || /^plugins:\s*$/.test(trimmed)) {
      pluginsIndent = indent
      continue
    }
    if (pluginsIndent < 0) continue
    const nameMatch = /^-?\s*name:\s*'?([^'\s]+)'?$/.exec(trimmed)
    const rowIdMatch = idMatch
    if (rowIdMatch && indent === pluginsIndent + 2) {
      row = { id: rowIdMatch[1], name: '' }
      rows.push(row)
    } else if (nameMatch && row !== undefined && indent > pluginsIndent + 2) {
      row.name = nameMatch[1]
    }
  }
  return rows.filter(entry => entry.name !== '' && !entry.name.startsWith('cordis:'))
}

/** Resolve one package name to its package directory, or throw. */
function resolvePackage(requireFrom, name) {
  const candidates = [name + '/package.json', name]
  let lastError
  for (const specifier of candidates) {
    try {
      let file = requireFrom.resolve(specifier)
      if (specifier !== name + '/package.json') {
        // Walk up to the owning package.json of the resolved entry point.
        for (let dir = dirname(file); ; dir = dirname(dir)) {
          try {
            const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
            if (manifest.name === name) file = join(dir, 'package.json')
            break
          } catch {
            if (dirname(dir) === dir) break
          }
        }
        if (file === specifier) return dirname(file)
      }
      return dirname(file)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

const ours = presetRows(readFileSync(join(root, 'cordis.patch.yml'), 'utf8'), 'preset-advisor')
if (ours.length === 0) {
  console.error('check:preset: no rows found for preset-advisor in cordis.patch.yml')
  process.exit(1)
}

let standard = []
try {
  const standardPath = join(dirname(INSTALL_DIR), 'dsh-web-app', 'presets', 'standard.patch.yml')
  standard = presetRows(readFileSync(standardPath, 'utf8'), 'preset-standard')
} catch (error) {
  console.warn(`check:preset: cannot read Standard's preset (${error.message}); comparing row names only.`)
}

let failures = 0
const standardById = new Map(standard.map(entry => [entry.id, entry]))
const oursById = new Map(ours.map(entry => [entry.id, entry]))
for (const entry of standard) {
  if (!oursById.has(entry.id)) {
    console.error(`missing row: Standard has id "${entry.id}" (${entry.name}), advisor does not.`)
    failures++
  }
}
for (const entry of ours) {
  // The advisor row is the one intentional addition to Standard's inventory.
  if (SELF_NAMES.has(entry.name)) continue
  const twin = standardById.get(entry.id)
  if (standard.length > 0 && twin === undefined) {
    console.error(`extra row: advisor has id "${entry.id}" (${entry.name}), Standard does not.`)
    failures++
  } else if (twin !== undefined && twin.name !== entry.name) {
    console.error(`renamed package: row "${entry.id}" is ${twin.name} in Standard, ${entry.name} in advisor.`)
    failures++
  }
}

let requireFrom
try {
  requireFrom = createRequire(join(INSTALL_DIR, 'package.json'))
} catch (error) {
  console.error(`check:preset: cannot resolve from ${INSTALL_DIR} (${error.message}).`)
  console.error('Run it with ELECTRON_RUN_AS_NODE=1 and the packaged Electron binary when DSH lives in app.asar.')
  process.exit(1)
}

for (const entry of ours) {
  if (SELF_NAMES.has(entry.name)) continue
  try {
    resolvePackage(requireFrom, entry.name)
  } catch {
    console.error(`unresolved package: row "${entry.id}" names ${entry.name}, which this DSH installation does not ship.`)
    failures++
  }
}

// v1.0.0: the package's own exports must point at existing files, so a rename
// of the core / UI entry points cannot silently break the preset row.
try {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  for (const key of ['./core', '.']) {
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
} catch (error) {
  console.error(`check:preset: cannot read package.json (${error.message}).`)
  failures++
}

// ---------------------------------------------------------------------------
// v1.1.0 (DECOUPLE-6): Host-level mount contract.
// The runtime is mounted ONCE at the top level of the profile (cross-preset),
// the compatibility preset must NOT carry a duplicate advisor row, and the Host
// services the runtime relies on must exist in the installed DSH.
// ---------------------------------------------------------------------------
try {
  const patchText = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  // Top-level rows are the `- id:` lines indented 4 spaces (children of `- insert:`).
  const topRows = []
  let current = undefined
  for (const line of patchText.split(/\r?\n/)) {
    const top = /^    - id:\s*'?([^'\s]+)'?\s*$/.exec(line)
    if (top) {
      current = { id: top[1], name: undefined, block: [] }
      topRows.push(current)
      continue
    }
    if (/^\S/.test(line)) {
      current = undefined
      continue
    }
    if (current === undefined) continue
    current.block.push(line)
    const name = /^\s+name:\s*'?([^'\s]+)'?\s*$/.exec(line)
    if (name !== undefined && current.name === undefined) current.name = name[1]
  }
  const coreRow = topRows.find(row => row.name === `${SELF}/core`)
  const apiRow = topRows.find(row => row.name === SELF)
  if (coreRow === undefined) {
    console.error(`host mount: cordis.patch.yml has no top-level "${SELF}/core" row.`)
    failures++
  } else {
    const coreText = coreRow.block.join('\n')
    if (!/defaultEnabled:\s*false/.test(coreText)) {
      console.error('host mount: the top-level advisor-core row must set defaultEnabled: false.')
      failures++
    }
    if (!/excludedPresets:\s*\[[^\]]*chat/.test(coreText)) {
      console.error('host mount: the top-level advisor-core row must list chat in excludedPresets.')
      failures++
    }
  }
  if (apiRow === undefined || !/hostUi:\s*true/.test(apiRow.block.join('\n'))) {
    console.error(`host mount: cordis.patch.yml has no top-level "${SELF}" hostUi: true row.`)
    failures++
  }
  const duplicated = ours.filter(entry => SELF_NAMES.has(entry.name))
  if (duplicated.length > 0) {
    console.error(`host mount: preset-advisor still carries ${duplicated.length} advisor row(s); the Host-level runtime already serves it.`)
    failures++
  }
} catch (error) {
  console.error(`host mount: cannot read cordis.patch.yml (${error.message}).`)
  failures++
}

// DSH 0.3 services / primitives the Host-level runtime depends on.
for (const specifier of ['@deepseek-ai/dsh-tools/pipeline', '@deepseek-ai/dsh-system-prompt']) {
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
} catch {
  // Resolution failure above is already reported; a bundler layout change only
  // loses this extra symbol check.
}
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
console.log(`check:preset: ${ours.length} rows match Standard${standard.length > 0 ? ` (${standard.length} rows)` : ''}, every package resolves, and the Host-level advisor mount contract holds.`)
