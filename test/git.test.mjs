import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  compileGlob,
  compileIgnoreGlobs,
  isIgnoredPath,
  collectRepositoryEvidence,
  collectUntrackedExcerpts,
  prioritizeDiff,
} from '../git.js'

// ---------------------------------------------------------------------------
// Glob matcher
// ---------------------------------------------------------------------------
const ignores = compileIgnoreGlobs(['*.pb.go', 'generated/**', '/dist/', '!keep.pb.go'])
assert.equal(isIgnoredPath('api/service.pb.go', ignores), true)
assert.equal(isIgnoredPath('keep.pb.go', ignores), false, 'a later negation wins')
assert.equal(isIgnoredPath('generated/deep/file.ts', ignores), true)
assert.equal(isIgnoredPath('src/generated.ts', ignores), false, 'a directory glob does not match a file name')
assert.equal(isIgnoredPath('dist/bundle.js', ignores), true, 'a trailing slash matches the directory contents')
assert.equal(isIgnoredPath('foo/dist/bundle.js', ignores), false, 'a root-anchored pattern only matches the root')
assert.equal(isIgnoredPath('src/app.ts', ignores), false)
assert.equal(isIgnoredPath('anything', []), false)
assert.equal(compileGlob('a?c.ts').re.test('abc.ts'), true)
assert.equal(compileGlob('a?c.ts').re.test('a/c.ts'), false)
// A pathological multi-wildcard pattern must stay linear on a NON-matching
// input: a backtracking RegExp translation took seconds (and hung with more
// repeats) on exactly this shape, while a matching input is easy for any engine.
const hostile = compileGlob(`${'**a'.repeat(25)}b`)
const started = Date.now()
assert.equal(hostile.test(`${'a'.repeat(200)}c`), false, 'the adversarial profile does not match')
assert.ok(Date.now() - started < 500, 'glob matching stays linear on adversarial input')
assert.equal(hostile.test(`${'a'.repeat(40)}b`), true)

// ---------------------------------------------------------------------------
// prioritizeDiff: ignore globs, preferPaths, honest `kept`
// ---------------------------------------------------------------------------
const chunk = (path, body) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${body}`
const diffText = [
  chunk('src/app.ts', '@@ -1 +1 @@\n-old\n+new\n'),
  chunk('api/service.pb.go', '@@ -1 +1 @@\n-generated\n+regenerated\n'),
].join('')

const withIgnores = prioritizeDiff(diffText, 10_000, { ignoreGlobs: ['*.pb.go'] })
assert.match(withIgnores.diff, /src\/app\.ts/)
assert.doesNotMatch(withIgnores.diff, /service\.pb\.go/, 'an ignored file is not forwarded')
assert.equal(withIgnores.ignored, 1)
assert.deepEqual(withIgnores.kept.map(item => item.path), ['src/app.ts'], 'only shown files are remembered')

// All chunks ignored -> empty diff, never the original text.
assert.equal(prioritizeDiff(chunk('a.pb.go', 'x'), 10_000, { ignoreGlobs: ['*.pb.go'] }).diff, '')

// preferPaths: a changed file is shown before a lockfile even when the budget
// only fits one chunk.
const lockAndSource = chunk('pnpm-lock.yaml', `+${'lock\n'.repeat(400)}`) + chunk('src/new.ts', `+${'src\n'.repeat(400)}`)
const preferred = prioritizeDiff(lockAndSource, 3_000, { preferPaths: new Set(['src/new.ts']) })
assert.equal(preferred.kept[0]?.path, 'src/new.ts', 'a preferred file takes the budget first')

// The credential file keeps its path but hides its body, and is never "kept".
const secretDiff = chunk('.env', '@@ -1 +1 @@\n-SECRET=1\n+SECRET=2\n')
const masked = prioritizeDiff(secretDiff, 10_000)
assert.match(masked.diff, /content withheld/)
assert.equal(masked.kept.length, 0, 'a masked file must not be remembered as shown')

// A clipped first file is reported as truncated and not remembered as shown.
const huge = chunk('src/huge.ts', `+${'x'.repeat(9_000)}\n`) + chunk('src/small.ts', '+ok\n')
const clipped = prioritizeDiff(huge, 1_500)
assert.equal(clipped.kept.length, 0, 'the clipped first file is not fully shown')
assert.equal(clipped.truncated.length, 1)
assert.match(clipped.diff, /first file clipped/)

// ---------------------------------------------------------------------------
// collectRepositoryEvidence: incremental diff across two reviews
// ---------------------------------------------------------------------------
const repo = mkdtempSync(join(tmpdir(), 'advisor-incremental-'))
execFileSync('git', ['init', '-q'], { cwd: repo, stdio: 'ignore' })
execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '--allow-empty', '-m', 'init'], { cwd: repo, stdio: 'ignore' })

const write = (path, content) => {
  mkdirSync(join(repo, path.split('/').slice(0, -1).join('/') || '.'), { recursive: true })
  writeFileSync(join(repo, path), content)
}
write('src/alpha.ts', 'export const alpha = 1\n')
write('src/beta.ts', 'export const beta = 1\n')
// Tracked-but-uncommitted changes: `git diff HEAD` then carries both files, which
// is the incremental scenario (an untracked-only tree has no diff at all).
execFileSync('git', ['add', '-A'], { cwd: repo, stdio: 'ignore' })

const first = await collectRepositoryEvidence(repo, undefined, { charBudget: 40_000 })
assert.ok(first !== undefined)
assert.match(first.text, /src\/alpha\.ts/)
assert.match(first.text, /src\/beta\.ts/)
assert.equal(first.incremental, false)
assert.ok(first.snapshot.files.size >= 2, 'both tracked files enter the snapshot')
assert.ok(!first.snapshot.files.has('untracked:only-key'), 'the snapshot keys tracked paths directly')

// Change only one file; the second review must send the delta and name the
// unchanged file without re-sending its lines.
write('src/alpha.ts', 'export const alpha = 2\n')
execFileSync('git', ['add', '-A'], { cwd: repo, stdio: 'ignore' })
const second = await collectRepositoryEvidence(repo, undefined, {
  charBudget: 40_000,
  previousSnapshot: first.snapshot,
})
assert.equal(second.incremental, true)
assert.match(second.text, /Incremental review:/)
assert.match(second.text, /alpha = 2/, 'the changed line is forwarded')
assert.doesNotMatch(second.text, /beta = 1/, 'an unchanged file body is not forwarded again')
assert.match(second.text, /Unchanged since the previous review/)
assert.match(second.text, /src\/beta\.ts/, 'the unchanged file is still named')
assert.match(second.text, /Diff stat:/, 'the full diff --stat still covers every file')

// A commit moves HEAD: the baseline is dropped and the review is a full one.
execFileSync('git', ['add', '-A'], { cwd: repo, stdio: 'ignore' })
execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-m', 'wip'], { cwd: repo, stdio: 'ignore' })
write('src/beta.ts', 'export const beta = 2\n')
execFileSync('git', ['add', '-A'], { cwd: repo, stdio: 'ignore' })
const third = await collectRepositoryEvidence(repo, undefined, {
  charBudget: 40_000,
  previousSnapshot: second.snapshot,
})
assert.equal(third.incremental, false, 'a new HEAD invalidates the incremental baseline')

// ignoreGlobs filter the evidence and count what was filtered.
write('api/service.pb.go', 'package api\n')
execFileSync('git', ['add', '-A'], { cwd: repo, stdio: 'ignore' })
const filtered = await collectRepositoryEvidence(repo, undefined, {
  charBudget: 40_000,
  ignoreGlobs: ['*.pb.go'],
})
// The diff body and the excerpts skip it; the `Changed files:` list (and the
// diff --stat) still name it, which is the honest behaviour: the reviewer
// learns the file exists without receiving its content.
assert.doesNotMatch(filtered.text, /^\+package api$/m)
assert.match(filtered.text, /skipped by ignoreGlobs/)
assert.match(filtered.text, /skipped by ignoreGlobs/)

// diffBudgetChars is honoured.
const tight = await collectRepositoryEvidence(repo, undefined, { charBudget: 4_000 })
assert.ok(tight.text.length < 12_000, 'a small budget keeps the evidence bounded')

// ---------------------------------------------------------------------------
// collectUntrackedExcerpts: incremental excerpts and ignore globs
// ---------------------------------------------------------------------------
const untrackedRepo = mkdtempSync(join(tmpdir(), 'advisor-untracked-'))
execFileSync('git', ['init', '-q'], { cwd: untrackedRepo, stdio: 'ignore' })
writeFileSync(join(untrackedRepo, 'notes.md'), 'hello\n')
writeFileSync(join(untrackedRepo, 'gen.pb.go'), 'package gen\n')
const entries = [
  { code: '??', path: 'notes.md' },
  { code: '??', path: 'gen.pb.go' },
]
const plain = collectUntrackedExcerpts(untrackedRepo, entries, 10_000)
assert.equal(plain.excerpts.length, 2)
const filteredExcerpts = collectUntrackedExcerpts(untrackedRepo, entries, 10_000, { ignoreGlobs: ['*.pb.go'] })
assert.equal(filteredExcerpts.excerpts.length, 1)
assert.equal(filteredExcerpts.ignored, 1)

// An unchanged excerpt is remembered, not re-sent; its snapshot entry survives.
const again = collectUntrackedExcerpts(untrackedRepo, entries, 10_000, {
  ignoreGlobs: ['*.pb.go'],
  previous: new Map([['untracked:notes.md', filteredExcerpts.shown.get('untracked:notes.md')]]),
})
assert.equal(again.excerpts.length, 0, 'an unchanged untracked file is not sent again')
assert.deepEqual(again.unchanged, ['notes.md'])
assert.equal(again.shown.get('untracked:notes.md'), filteredExcerpts.shown.get('untracked:notes.md'))

// A changed untracked file is sent again.
writeFileSync(join(untrackedRepo, 'notes.md'), 'hello again\n')
const changed = collectUntrackedExcerpts(untrackedRepo, entries, 10_000, {
  ignoreGlobs: ['*.pb.go'],
  previous: again.shown,
})
assert.equal(changed.excerpts.length, 1)
assert.match(changed.excerpts[0], /hello again/)

console.log('advisor-mode evidence tests passed')
