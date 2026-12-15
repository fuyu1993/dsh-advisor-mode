/*
 * Advisor mode — review-quality signals.
 *
 * Three small, independent extractors that make a review better informed
 * without asking the advisor to guess:
 *
 *   - NEXT-4: a verification evidence card. The transcript is scanned for the
 *     latest test / lint / typecheck / build commands, and their exit code and
 *     tail output are presented as a card next to the diff, together with
 *     whether verification ran after the most recent change.
 *   - NEXT-5: change-type focus. The changed paths are mapped to review focus
 *     points (UI, migrations, auth/security, CI/deploy, dependency manifests).
 *   - NEXT-8: early risk signals. Repeated edits to the same file (thrash),
 *     repeated identical commands, a large deletion in one edit, and edits to
 *     critical paths feed the existing `stuck` review channel.
 *
 * Everything here is pure and dependency-free.
 *
 * @module dsh-advisor-mode/signals
 */

import { clip } from './shared.js'

// ---------------------------------------------------------------------------
// NEXT-4: verification evidence card
// ---------------------------------------------------------------------------

/** Tools whose arguments carry a shell command. */
const SHELL_TOOL_NAMES = new Set(['bash', 'pwsh', 'terminal_send'])
/** Tools that change files, so verification before them says little. */
export const MUTATING_TOOL_NAMES = new Set([
  'write', 'edit', 'apply_patch', 'str_replace_editor',
  'document_render', 'document_convert', 'document_recalculate',
  'office_write', 'office_edit', 'office_render', 'office_convert', 'office_recalculate',
])

/**
 * Command shapes that verify the work. Ordered most specific first: the first
 * match decides the category.
 */
const VERIFICATION_PATTERNS = [
  { category: 'typecheck', re: /\b(?:tsc\b|mypy\b|pyright\b|flow\s+check\b|vue-tsc\b|svelte-check\b)/i },
  { category: 'lint', re: /\b(?:eslint\b|biome\s+(?:check|lint)\b|ruff\s+check\b|flake8\b|shellcheck\b|stylelint\b|prettier\s+--check\b|golangci-lint\b|clippy\b|lint\b)/i },
  // `test` is only a verification run as a run subcommand (`npm test`) or a
  // known runner (`pytest`, `cargo test`, `node --test`, …). A bare word such as
  // `cat test.txt` or `rm -rf test/` is not a test run.
  { category: 'test', re: /\b(?:npm (?:run )?test|pnpm (?:run )?test|yarn (?:run )?test|bun (?:run )?test|node --test|vitest\b|jest\b|pytest\b|python3? -m (?:pytest|unittest)\b|unittest\b|cargo test\b|go test\b|dotnet test\b|mvn (?:test|verify)\b|gradle\w* test\b|rspec\b|phpunit\b|bats\b)/i },
  { category: 'build', re: /\b(?:npm run build|pnpm (?:run )?build|yarn build|vite build|cargo build\b|go build\b|make\b|tsc\s+-p\b|webpack\b|rollup\b)/i },
]

/**
 * Classify one command as a verification run, or return undefined for an
 * ordinary command (`ls`, `cat`, a dev server, a deploy).
 */
export function verificationCategory(command) {
  if (typeof command !== 'string' || command.trim().length === 0) return undefined
  const text = command.trim()
  // A long-running or interactive command is not a verification pass.
  if (/\b(?:--watch|-w\b|--inspect|--ui\b|dev\b|serve\b|start\b)\b/.test(text) && !/\btest\b/.test(text)) return undefined
  for (const pattern of VERIFICATION_PATTERNS) {
    if (pattern.re.test(text)) return pattern.category
  }
  return undefined
}

/** Parse an exit code out of a tool result text or its error flag. */
export function parseExitCode(text, isError = false) {
  const match = typeof text === 'string'
    ? text.match(/(?:exit\s*code|exit\s*status|exited\s+with\s+code|Exit\s+code)\s*[:=]?\s*(-?\d+)/i)
    : null
  if (match !== null) return Number(match[1])
  if (isError === true) return 1
  return 0
}

/** The last non-empty lines of one tool output, clipped. */
function tailOf(text, lines = 12, limit = 1_200) {
  const source = typeof text === 'string' ? text : ''
  const kept = source.split('\n').map(line => line.trimEnd()).filter(line => line.trim().length > 0).slice(-lines)
  return clip(kept.join('\n'), limit)
}

/** Read tool-call arguments: a pre-parsed object or a JSON string. */
function parseArguments(raw) {
  if (raw !== null && typeof raw === 'object') return raw
  if (typeof raw !== 'string') return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** Text of a tool result message. */
function resultText(message) {
  return (message?.content ?? [])
    .filter(block => block?.type === 'text')
    .map(block => block.text)
    .join('\n')
}

/**
 * Scan the transcript for recent verification runs.
 *
 * @param messages - the session's derived messages (assistant tool-call blocks
 *   and `role: 'tool'` results).
 * @returns `{ latest: VerificationEntry[], ranAfterLastChange: boolean, lastChangeIndex: number }`
 *   where `latest` holds up to 3 most recent distinct-category runs.
 */
export function extractVerificationCard(messages) {
  const calls = new Map()
  const runs = []
  let lastChangeIndex = -1
  let lastVerificationIndex = -1
  let imageIndex = -1

  for (let index = 0; index < (messages?.length ?? 0); index += 1) {
    const message = messages[index]
    if (message === undefined || message === null) continue
    if (message.role === 'assistant') {
      for (const block of message.content ?? []) {
        if (block?.type !== 'tool-call') continue
        const name = block.name ?? ''
        const args = parseArguments(block.arguments)
        const command = typeof args.command === 'string' ? args.command : (typeof args.cmd === 'string' ? args.cmd : undefined)
        calls.set(block.id, { name, command })
        if (MUTATING_TOOL_NAMES.has(name)) lastChangeIndex = index
        if (name === 'write' || name === 'edit' || name === 'apply_patch') {
          const path = args.path ?? args.file_path ?? args.file
          if (typeof path === 'string' && /\.(?:png|jpe?g|webp|gif)$/i.test(path)) imageIndex = index
        }
      }
    } else if (message.role === 'tool') {
      const callId = message.source?.callId
      const call = calls.get(callId)
      if (call === undefined || !SHELL_TOOL_NAMES.has(call.name) || typeof call.command !== 'string') continue
      const category = verificationCategory(call.command)
      if (category === undefined) continue
      const text = resultText(message)
      const isError = message.isError === true || message.source?.isError === true
      const exitCode = parseExitCode(text, isError)
      lastVerificationIndex = index
      runs.push({
        command: clip(call.command.trim(), 200),
        category,
        exitCode,
        passed: exitCode === 0,
        tail: tailOf(text),
        messageIndex: index,
      })
    }
  }

  // Keep the most recent run per (category, command), newest first, max 3.
  const seen = new Set()
  const latest = []
  for (let index = runs.length - 1; index >= 0 && latest.length < 3; index -= 1) {
    const run = runs[index]
    const key = `${run.category}\u0000${run.command}`
    if (seen.has(key)) continue
    seen.add(key)
    latest.push(run)
  }
  return {
    latest,
    lastChangeIndex,
    ranAfterLastChange: latest.length > 0 && lastVerificationIndex > lastChangeIndex,
    ...(imageIndex > lastVerificationIndex && imageIndex > lastChangeIndex ? { pendingImageReview: true } : {}),
  }
}

/** Format a verification card as a block appended to the advisor request. */
export function formatVerificationCard(card) {
  if (card === undefined || card === null || !Array.isArray(card.latest) || card.latest.length === 0) return ''
  const lines = [
    '',
    '[verification evidence extracted by the runtime from the transcript]',
    card.ranAfterLastChange
      ? 'Latest verification ran AFTER the most recent file change: YES.'
      : 'Latest verification ran AFTER the most recent file change: NO — the changes since the last run have not been verified.',
  ]
  for (const run of card.latest) {
    lines.push('', `- [${run.category}] \`${run.command}\` → exit ${run.exitCode} (${run.passed ? 'PASS' : 'FAIL'})`)
    if (typeof run.tail === 'string' && run.tail.length > 0) {
      lines.push('  tail:', ...run.tail.split('\n').slice(-12).map(line => `    ${line}`))
    }
  }
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// NEXT-5: change-type review focus
// ---------------------------------------------------------------------------

const FOCUS_RULES = [
  {
    id: 'frontend_ui',
    label: 'frontend UI',
    re: /\.(?:tsx|jsx|vue|svelte|css|scss|sass|less|html|astro|mdx)$|(?:^|\/)(?:components|pages|views|ui|client)\//i,
    rule: 'Frontend/UI files changed: check the latest rendered screenshot or DOM evidence before delivering; verify responsive and accessibility states.',
  },
  {
    id: 'migrations',
    label: 'migrations',
    re: /(?:^|\/)(?:migrations?|db\/migrate|schema)\/|\.sql$|migration/i,
    rule: 'Database/migration files changed: check whether the migration can be rolled back safely, locking/downtime risk, and existing data compatibility.',
  },
  {
    id: 'auth_security',
    label: 'auth/security',
    re: /(?:^|\/)(?:auth|authn|authz|oauth|oauth2|jwt|session|security|crypto|credentials?|permissions?)(?:\/|[._-]|$)/i,
    rule: 'Authentication, authorization or crypto code changed: check the security boundary (privilege checks, token validation, secret handling, injection risks).',
  },
  {
    id: 'ci_deploy',
    label: 'CI/deploy',
    re: /(?:^|\/)\.github\/|(?:^|\/)(?:Dockerfile|docker-compose[\w.-]*\.ya?ml|\.gitlab-ci\.ya?ml|Jenkinsfile|Makefile|Procfile)$|(?:^|\/)(?:deploy|k8s|helm|terraform)\//i,
    rule: 'CI/deployment configuration changed: check the impact on pipelines, environments, permissions and release/reproducibility.',
  },
  {
    id: 'deps',
    label: 'dependencies',
    re: /(?:^|\/)(?:package\.json|Cargo\.toml|go\.mod|pyproject\.toml|requirements[\w.-]*\.txt|Gemfile|pom\.xml|build\.gradle(?:\.kts)?|composer\.json)$/i,
    rule: 'Dependency manifests changed: check version pinning, lockfile consistency, license/compatibility impact and unrelated bumps.',
  },
]

/**
 * Infer review focus points from the paths a change touches.
 *
 * @param paths - changed paths (relative or absolute).
 * @returns `[{ id, label, rule, matchedPaths }]`, one per matched category.
 */
export function detectChangeFocus(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return []
  const normalized = paths.filter(path => typeof path === 'string' && path.length > 0).map(path => path.replace(/\\/g, '/').replace(/^\.\//, ''))
  const focus = []
  for (const rule of FOCUS_RULES) {
    const matched = normalized.filter(path => rule.re.test(path)).slice(0, 3)
    if (matched.length > 0) focus.push({ id: rule.id, label: rule.label, rule: rule.rule, matchedPaths: matched })
  }
  return focus
}

/** Format the automatic focus block appended to the advisor request. */
export function formatChangeFocusBlock(items) {
  if (!Array.isArray(items) || items.length === 0) return ''
  return [
    '',
    'Automatic review focus inferred from the changed paths:',
    ...items.map(item => `- [${item.label}] (${item.matchedPaths.join(', ')}): ${item.rule}`),
  ].join('\n')
}

// ---------------------------------------------------------------------------
// NEXT-8: early risk signals
// ---------------------------------------------------------------------------

const TEN_MINUTES = 10 * 60 * 1000

/** A fresh risk-signal state for one task. */
export function createRiskSignalState() {
  return {
    recentEdits: [],
    recentCommands: [],
    pendingTriggers: [],
    firedCriticalPaths: new Set(),
  }
}

/** Normalize the `riskSignals` config (object of per-signal switches, or false). */
export function normalizeRiskSignalConfig(raw, thresholds = {}) {
  const off = raw === false
  const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const flag = (key) => (off ? false : source[key] !== false)
  const clamp = (value, fallback, min, max) => (Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback)
  return {
    thrash: flag('thrash'),
    repeatedCommand: flag('repeatedCommand'),
    largeDeletion: flag('largeDeletion'),
    criticalPath: flag('criticalPath'),
    thrashEdits: clamp(thresholds.thrashEdits, 3, 2, 10),
    repeatedCommands: clamp(thresholds.repeatedCommands, 3, 2, 10),
    largeDeletionLines: clamp(thresholds.largeDeletionLines, 80, 20, 2_000),
  }
}

/** Critical paths whose modification deserves an early review. */
export function isCriticalPath(path) {
  if (typeof path !== 'string' || path.length === 0) return false
  const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '')
  if (/(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum)$/i.test(normalized)) return false
  if (/(?:^|\/)\.github\//.test(normalized)) return true
  if (/(?:^|\/)migrations?\//i.test(normalized) || /\.sql$/i.test(normalized)) return true
  if (/(?:^|\/)(?:auth|authn|authz|oauth2?|jwt|session|security|crypto)(?:[._-]|\/|$)/i.test(normalized)) return true
  if (/(?:^|\/)(?:package\.json|Cargo\.toml|go\.mod|pyproject\.toml|requirements[\w.-]*\.txt|Gemfile|pom\.xml|build\.gradle(?:\.kts)?)$/i.test(normalized)) return true
  return false
}

/** Commands that are too trivial to count as a "repeated command" signal. */
const TRIVIAL_COMMAND_RE = /^(?:git\s+status\b|git\s+diff\b|git\s+log\b|ls\b|pwd\b|cd\b|clear\b|which\b|echo\b|cat\b|head\b|tail\b|grep\b|rg\b|find\b)/i

/** Normalize a shell command for repetition counting. */
export function normalizeCommand(command) {
  return String(command ?? '').trim().replace(/\s+/g, ' ')
}

/** Net deleted lines one edit produces (old text lines minus new text lines). */
function deletedLines(args) {
  const oldText = typeof args.old_string === 'string' ? args.old_string
    : typeof args.oldText === 'string' ? args.oldText
      : typeof args.old_str === 'string' ? args.old_str
        : undefined
  if (oldText !== undefined) {
    const newText = typeof args.new_string === 'string' ? args.new_string
      : typeof args.newText === 'string' ? args.newText
        : typeof args.new_str === 'string' ? args.new_str
          : ''
    const oldCount = oldText.split('\n').length
    const newCount = newText.split('\n').length
    return Math.max(0, oldCount - newCount)
  }
  // apply_patch style: count removed lines in the patch text.
  const patch = typeof args.patch === 'string' ? args.patch : typeof args.input === 'string' ? args.input : undefined
  if (patch !== undefined) {
    const removed = patch.split('\n').filter(line => line.startsWith('-') && !line.startsWith('---')).length
    const added = patch.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++')).length
    return Math.max(0, removed - added)
  }
  return 0
}

/**
 * Observe one completed tool call and record any risk signal it triggers.
 *
 * @param risk - the task's risk-signal state (created by createRiskSignalState).
 * @param config - normalized config from normalizeRiskSignalConfig.
 * @param observation - `{ name, arguments, isError, at }`.
 * @returns newly triggered `{ kind, detail }` entries (also queued in `pendingTriggers`).
 */
export function observeRiskSignal(risk, config, observation) {
  if (risk === undefined || config === undefined || observation === undefined) return []
  const args = observation.arguments !== null && typeof observation.arguments === 'object' ? observation.arguments : {}
  const now = observation.at ?? Date.now()
  const name = String(observation.name ?? '')
  const triggered = []
  const trigger = (kind, detail) => {
    if (risk.pendingTriggers.some(item => item.kind === kind && item.detail === detail)) return
    risk.pendingTriggers.push({ kind, detail })
    triggered.push({ kind, detail })
  }

  // Drop entries older than the window.
  risk.recentEdits = risk.recentEdits.filter(entry => now - entry.at <= TEN_MINUTES)
  risk.recentCommands = risk.recentCommands.filter(entry => now - entry.at <= TEN_MINUTES)

  if (MUTATING_TOOL_NAMES.has(name)) {
    const path = args.path ?? args.file_path ?? args.file ?? args.filename
    if (typeof path === 'string' && path.length > 0) {
        risk.recentEdits.push({ path, at: now })
      const count = risk.recentEdits.filter(entry => entry.path === path).length
      if (config.thrash && count >= config.thrashEdits) {
        trigger('thrash', `${path} edited ${count} times within 10 minutes`)
      }
      if (config.criticalPath && isCriticalPath(path) && !risk.firedCriticalPaths.has(path)) {
        risk.firedCriticalPaths.add(path)
        trigger('critical_path', `critical path modified: ${path}`)
      }
    }
    if (config.largeDeletion) {
      const removed = deletedLines(args)
      if (removed >= config.largeDeletionLines) {
        trigger('large_deletion', `${removed} net lines deleted in one edit`)
      }
    }
  } else if (SHELL_TOOL_NAMES.has(name)) {
    const command = typeof args.command === 'string' ? args.command : (typeof args.cmd === 'string' ? args.cmd : undefined)
    if (config.repeatedCommand && typeof command === 'string') {
      const normalized = normalizeCommand(command)
      if (normalized.length > 0 && !TRIVIAL_COMMAND_RE.test(normalized)) {
        risk.recentCommands.push({ key: normalized, at: now })
        const count = risk.recentCommands.filter(entry => entry.key === normalized).length
        if (count >= config.repeatedCommands) trigger('repeated_command', `\`${clip(normalized, 80)}\` ran ${count} times within 10 minutes`)
      }
    }
  }
  // Cap the history so a long task stays bounded.
  while (risk.recentEdits.length > 30) risk.recentEdits.shift()
  while (risk.recentCommands.length > 20) risk.recentCommands.shift()
  return triggered
}

/** Reset the transient risk state after a real review verdict. */
export function clearRiskSignals(risk) {
  if (risk === undefined) return
  risk.recentEdits = []
  risk.recentCommands = []
  risk.pendingTriggers = []
  risk.firedCriticalPaths.clear()
}

/** Format pending triggers for the tail of a stuck review request. */
export function formatRiskTriggers(triggers) {
  if (!Array.isArray(triggers) || triggers.length === 0) return ''
  return `Early-review triggers detected by the runtime: ${triggers.map(item => `${item.kind} (${item.detail})`).join('; ')}.`
}
