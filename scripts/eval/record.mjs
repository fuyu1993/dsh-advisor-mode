#!/usr/bin/env node
/*
 * Offline evaluation — record a session transcript into a redacted fixture (NEXT-23).
 *
 * Usage:
 *   node scripts/eval/record.mjs --input <session-export.json|jsonl> --out <fixture.json> \
 *     --id <fixture-id> --consent [--keep-images]
 *
 * The input is an export of a session: either a JSON object with `messages`
 * (DSH deriveMessages shape), a JSON array of message objects, or JSONL with
 * one message per line. Recording REQUIRES explicit user consent (`--consent`):
 * real conversations may contain secrets and personal data, so every string is
 * passed through `redactSecrets`, local home paths are normalized to
 * `/workspace`, and images are removed unless `--keep-images` is given.
 * The produced fixture's `expected` block is a template the annotator fills in
 * by hand (shouldFlag, minSeverity, mustMention, expectedChecks, notes).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { sanitizeFixture, validateFixture, FIXTURE_SCHEMA_VERSION } from './schema.mjs'

function parseArgs(argv) {
  const args = { consent: false, keepImages: false }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--consent') args.consent = true
    else if (token === '--keep-images') args.keepImages = true
    else if (token === '--input' || token === '--out' || token === '--id') {
      args[token.slice(2)] = argv[index + 1]
      index += 1
    }
  }
  return args
}

function readMessages(path) {
  const raw = readFileSync(path, 'utf8').trim()
  if (raw.length === 0) throw new Error('input is empty')
  if (raw.startsWith('[') || raw.startsWith('{')) {
    let parsed
    try { parsed = JSON.parse(raw) } catch { /* fall through to JSONL */ }
    if (parsed !== undefined) {
      if (Array.isArray(parsed)) return parsed
      if (Array.isArray(parsed.messages)) return parsed.messages
      if (Array.isArray(parsed.entries)) return parsed.entries
      throw new Error('JSON input must be an array of messages or an object with a `messages` array')
    }
  }
  return raw.split(/\r?\n/).filter(line => line.trim().length > 0).map((line, index) => {
    try { return JSON.parse(line) } catch { throw new Error(`invalid JSON on line ${index + 1}`) }
  })
}

const args = parseArgs(process.argv.slice(2))
if (!args.consent) {
  console.error('record: refusing to record without explicit user consent; pass --consent once the user agreed to record and share this redacted session.')
  process.exit(2)
}
if (!args.input || !args.out || !args.id) {
  console.error('usage: node scripts/eval/record.mjs --input <export> --out <fixture.json> --id <id> --consent [--keep-images]')
  process.exit(2)
}

try {
  const messages = readMessages(resolve(args.input))
  const fixture = sanitizeFixture({
    id: String(args.id),
    schemaVersion: FIXTURE_SCHEMA_VERSION,
    recordedAt: new Date().toISOString(),
    messages,
    expected: {
      shouldFlag: false,
      minSeverity: 'major',
      mustMention: [],
      expectedChecks: [],
      notes: 'TODO: annotate — set shouldFlag=true and minSeverity/mustMention for a case the advisor should flag.',
    },
  }, { keepImages: args.keepImages === true })
  const check = validateFixture(fixture)
  if (!check.ok) throw new Error(`recorded fixture is invalid: ${check.errors.join('; ')}`)
  const target = resolve(args.out)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8')
  console.log(`record: wrote ${target} (${messages.length} messages, redacted${args.keepImages ? ', images kept' : ', images removed'})`)
  console.log('record: remember to fill in the expected annotation and review the redacted fixture before committing it.')
} catch (error) {
  console.error(`record: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
