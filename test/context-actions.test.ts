// What the right-click menus added (12-16), through the Hub on real temp repositories: tags, the tracked
// branch, pull of another branch, one file stashed, .gitignore, a file from a commit — and reading a
// file's history, blame, a comparison, and a graph that leaves branches out.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Hub } from '../src/main/git/hub'
import { readBlame, readCompare, readDiff, readFileLog, readRefs, readStatus } from '../src/main/git/repo'
import { commandFor } from '../src/shared/commands'
import type { GraphView, RepoRules, Result } from '../src/shared/types'
import { cleanup, commit, git, repo, repoWithOrigin, write } from './helpers/repo'

afterAll(cleanup)

let rules: RepoRules | undefined
let hub: Hub
beforeEach(() => {
  rules = undefined
  hub = new Hub({ changed: () => undefined, state: () => undefined }, async () => rules)
})

const head = (r: string, ref = 'HEAD') => git(r, 'rev-parse', ref).trim()
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.error)
  return r.value
}
const files = async (r: string) => value(await readStatus(r)).files.map((f) => `${f.x}${f.y} ${f.path}`)

describe('tags', () => {
  it('makes a light and an annotated one; Undo of a deleted tag brings the same object back', async () => {
    const r = repo()
    expect((await hub.write(r, { kind: 'tag-create', name: 'v1', hash: head(r) })).ok).toBe(true)
    expect(git(r, 'cat-file', '-t', 'v1').trim()).toBe('commit')
    expect((await hub.undo(r)).ok).toBe(true)
    expect(git(r, 'tag').trim()).toBe('')

    await hub.write(r, { kind: 'tag-create', name: 'v2', hash: head(r), message: '첫 릴리스' })
    const obj = head(r, 'v2')
    expect(git(r, 'cat-file', '-t', 'v2').trim()).toBe('tag')
    await hub.write(r, { kind: 'tag-delete', name: 'v2' })
    expect(git(r, 'tag').trim()).toBe('')
    expect((await hub.undo(r)).ok).toBe(true)
    expect(head(r, 'v2')).toBe(obj)
    expect(git(r, 'for-each-ref', '--format=%(contents:subject)', 'refs/tags/v2').trim()).toBe('첫 릴리스')
  })

  it('goes to the remote and is deleted there; 「올리기 금지」 stops both', async () => {
    const { work, bare } = repoWithOrigin()
    git(work, 'tag', 'v1')
    expect((await hub.write(work, { kind: 'tag-push', remote: 'origin', name: 'v1' })).ok).toBe(true)
    expect(git(bare, 'tag').trim()).toBe('v1')
    rules = { push: false }
    expect((await hub.write(work, { kind: 'tag-push-delete', remote: 'origin', name: 'v1' })).failure?.kind).toBe('blocked')
    expect(git(bare, 'tag').trim()).toBe('v1')
    rules = undefined
    expect((await hub.write(work, { kind: 'tag-push-delete', remote: 'origin', name: 'v1' })).ok).toBe(true)
    expect(git(bare, 'tag').trim()).toBe('')
    expect(git(work, 'tag').trim()).toBe('v1')
  })

  it('a bad name never reaches git', () => {
    expect(() => commandFor({ kind: 'tag-create', name: '-d', hash: 'a'.repeat(40) })).toThrow('태그 이름')
    expect(() => commandFor({ kind: 'tag-create', name: 'v 1', hash: 'a'.repeat(40) })).toThrow('태그 이름')
  })

  it('everything that loses something asks first', () => {
    const h = 'a'.repeat(40)
    const asks = [
      commandFor({ kind: 'tag-delete', name: 'v1' }),
      commandFor({ kind: 'tag-push-delete', remote: 'origin', name: 'v1' }),
      commandFor({ kind: 'untrack', pattern: '/a', path: 'a' }),
      commandFor({ kind: 'restore-file', hash: h, path: 'a' }),
      commandFor({ kind: 'push-force', remote: 'origin', branch: 'main' }),
      commandFor({ kind: 'push-delete', remote: 'origin', branch: 'main' }),
      commandFor({ kind: 'reset', mode: 'hard', hash: h })
    ]
    expect(asks.map((c) => !!c.danger)).toEqual(asks.map(() => true))
    // A file with changes of its own: the strong warning, like throwing changes away.
    expect([commandFor({ kind: 'restore-file', hash: h, path: 'a', dirty: true }).severe, commandFor({ kind: 'restore-file', hash: h, path: 'a' }).severe]).toEqual([true, undefined])
  })
})

describe('a branch and its remote', () => {
  it('follows another remote branch, or none, and Undo puts back what it followed', async () => {
    const { work } = repoWithOrigin()
    const up = () => git(work, 'for-each-ref', '--format=%(upstream:short)', 'refs/heads/main').trim()
    git(work, 'push', '-q', 'origin', 'main:refs/heads/side')
    git(work, 'fetch', '-q')
    expect((await hub.write(work, { kind: 'upstream', branch: 'main', to: 'origin/side' })).ok).toBe(true)
    expect(up()).toBe('origin/side')
    expect((await hub.undo(work)).ok).toBe(true)
    expect(up()).toBe('origin/main')
    await hub.write(work, { kind: 'upstream', branch: 'main', to: null })
    expect(up()).toBe('')
    await hub.undo(work)
    expect(up()).toBe('origin/main')
  })

  it('pulls a branch that is not checked out — fast-forward only, HEAD and files stay', async () => {
    const { work } = repoWithOrigin()
    git(work, 'switch', '-q', '-c', 'side')
    commit(work, 'side.ts', 'side 1')
    git(work, 'push', '-q', '-u', 'origin', 'side')
    const ahead = head(work)
    git(work, 'switch', '-q', 'main')
    git(work, 'branch', '-q', '-f', 'side', 'side~1')
    const r = await hub.write(work, { kind: 'pull-into', remote: 'origin', from: 'side', branch: 'side' })
    expect([r.ok, head(work, 'side'), git(work, 'branch', '--show-current').trim(), existsSync(join(work, 'side.ts'))]).toEqual([true, ahead, 'main', false])

    // Went its own way: refused, nothing moved, and told as 「갈라짐」 (not as a rejected push).
    const own = git(work, 'commit-tree', '-p', 'side~1', '-m', 'mine', 'side^{tree}').trim()
    git(work, 'update-ref', 'refs/heads/side', own)
    const no = await hub.write(work, { kind: 'pull-into', remote: 'origin', from: 'side', branch: 'side' })
    expect([no.ok, no.failure?.kind, head(work, 'side')]).toEqual([false, 'diverged', own])
  })
})

describe('one file', () => {
  it('stash: only that file goes, a new one too, and Undo brings it back', async () => {
    const r = repo()
    commit(r, 'a.ts', 'a')
    commit(r, 'b.ts', 'b')
    write(r, 'a.ts', 'A\n')
    write(r, 'b.ts', 'B\n')
    write(r, '새 파일.ts', 'new\n')
    await hub.write(r, { kind: 'stash-push', paths: ['a.ts'], message: 'a.ts' })
    expect(await files(r)).toEqual(['.M b.ts', '?? 새 파일.ts'])
    expect(git(r, 'stash', 'list', '--format=%gs').trim()).toBe('On main: a.ts')
    expect((await hub.undo(r)).ok).toBe(true)
    expect(await files(r)).toEqual(['.M a.ts', '.M b.ts', '?? 새 파일.ts'])
    await hub.write(r, { kind: 'stash-push', paths: ['새 파일.ts'], message: '' })
    expect(await files(r)).toEqual(['.M a.ts', '.M b.ts'])
  })

  it('.gitignore: the line works, is written once, and keeps what was there', async () => {
    const r = repo()
    write(r, '.gitignore', 'dist')
    mkdirSync(join(r, 'logs'))
    write(r, 'logs/app.log', 'x')
    write(r, 'logs/b.txt', 'x')
    expect((await hub.write(r, { kind: 'ignore', pattern: '*.log', path: 'logs/app.log' })).ok).toBe(true)
    await hub.write(r, { kind: 'ignore', pattern: '*.log', path: 'logs/app.log' })
    expect(readFileSync(join(r, '.gitignore'), 'utf8')).toBe('dist\n*.log\n')
    expect(await files(r)).toEqual(['?? .gitignore', '?? logs/b.txt'])
    // A name full of characters .gitignore would read as a pattern.
    write(r, '[a]*.txt', 'x')
    write(r, 'a1.txt', 'x')
    const { ignoreChoices } = await import('../src/shared/ignore')
    expect((await hub.write(r, { kind: 'ignore', pattern: ignoreChoices('[a]*.txt')[0].pattern, path: '[a]*.txt' })).ok).toBe(true)
    expect(await files(r)).toEqual(['?? .gitignore', '?? a1.txt', '?? logs/b.txt'])
  })

  it('a tracked file leaves git but stays on disk; when git refuses, .gitignore is untouched', async () => {
    const r = repo()
    commit(r, 'secret.env', 'x')
    expect((await hub.write(r, { kind: 'untrack', pattern: '/secret.env', path: 'secret.env' })).ok).toBe(true)
    expect(existsSync(join(r, 'secret.env'))).toBe(true)
    expect(await files(r)).toEqual(['D. secret.env', '?? .gitignore'])
    const r2 = repo()
    expect((await hub.write(r2, { kind: 'untrack', pattern: '/nope', path: 'nope' })).ok).toBe(false)
    expect(existsSync(join(r2, '.gitignore'))).toBe(false)
  })

  it('takes the file from a commit', async () => {
    const r = repo()
    write(r, 'a.ts', 'one\n')
    git(r, 'add', '.')
    git(r, 'commit', '-q', '-m', 'one')
    const old = head(r)
    write(r, 'a.ts', 'two\n')
    git(r, 'commit', '-q', '-am', 'two')
    expect((await hub.write(r, { kind: 'restore-file', hash: old, path: 'a.ts' })).ok).toBe(true)
    expect(readFileSync(join(r, 'a.ts'), 'utf8')).toBe('one\n')
    expect(await files(r)).toEqual(['.M a.ts'])
  })
})

describe('only the file that was meant', () => {
  it('a name git would read as a pattern: discard · delete · take back · stage touch no other file', async () => {
    const r = repo()
    for (const f of ['[id].ts', 'i.ts', 'd.ts']) commit(r, f, 'one')
    const old = head(r)
    const work = () => ['[id].ts', 'i.ts', 'd.ts'].forEach((f) => write(r, f, 'work\n'))
    work()
    expect((await hub.write(r, { kind: 'discard', paths: ['[id].ts'] })).ok).toBe(true)
    expect(await files(r)).toEqual(['.M d.ts', '.M i.ts'])
    work()
    expect((await hub.write(r, { kind: 'restore-file', hash: old, path: '[id].ts', dirty: true })).ok).toBe(true)
    expect(await files(r)).toEqual(['.M d.ts', '.M i.ts'])
    work()
    await hub.write(r, { kind: 'stage', paths: ['[id].ts'] })
    expect(await files(r)).toEqual(['M. [id].ts', '.M d.ts', '.M i.ts'])
    git(r, 'add', '.')
    await hub.write(r, { kind: 'unstage', paths: ['[id].ts'], unborn: false })
    expect(await files(r)).toEqual(['.M [id].ts', 'M. d.ts', 'M. i.ts'])
    const r2 = repo()
    for (const f of ['[id].ts', 'i.ts']) write(r2, f, 'new\n')
    expect((await hub.write(r2, { kind: 'clean', paths: ['[id].ts'] })).ok).toBe(true)
    expect(await files(r2)).toEqual(['?? i.ts'])
  })

  it('「이 커밋의 내용으로」 over a file git ignores, or one changed meanwhile: stops and says so first', async () => {
    const r = repo()
    commit(r, 'local.conf', 'old')
    const old = head(r)
    git(r, 'rm', '-q', '--cached', 'local.conf')
    write(r, '.gitignore', 'local.conf\n')
    git(r, 'add', '.gitignore')
    git(r, 'commit', '-q', '-m', 'untrack')
    write(r, 'local.conf', 'mine\n')
    const take = (path: string, dirty?: boolean) => hub.write(r, { kind: 'restore-file', hash: old, path, ...(dirty ? { dirty } : {}) })
    expect((await take('local.conf')).failure?.kind).toBe('dirty')
    expect(readFileSync(join(r, 'local.conf'), 'utf8')).toBe('mine\n')
    write(r, 'README.md', 'edited\n')
    expect((await take('README.md')).failure?.kind).toBe('dirty')
    expect((await take('local.conf', true)).ok).toBe(true)
    expect(readFileSync(join(r, 'local.conf'), 'utf8')).toBe('old\n')
  })
})

describe('reading a file back', () => {
  it('history goes through renames, newest first, each with the name it had', async () => {
    const r = repo()
    write(r, 'old name.ts', '1\n2\n3\n4\n5\n')
    git(r, 'add', '.')
    git(r, 'commit', '-q', '-m', '만들기')
    git(r, 'mv', 'old name.ts', '새 이름.ts')
    git(r, 'commit', '-q', '-m', '이름 바꾸기')
    write(r, '새 이름.ts', '1\n2\n3\n4\n5\n6\n')
    git(r, 'commit', '-q', '-am', '한 줄 더')
    const log = value(await readFileLog(r, '새 이름.ts'))
    expect(log.map((x) => [x.subject, x.status, x.path, x.from])).toEqual([
      ['한 줄 더', 'M', '새 이름.ts', undefined],
      ['이름 바꾸기', 'R', '새 이름.ts', 'old name.ts'],
      ['만들기', 'A', 'old name.ts', undefined]
    ])
    expect(value(await readFileLog(r, '새 이름.ts', log[1].hash)).length).toBe(2)
    expect((await readFileLog(r, '새 이름.ts', '--all')).ok).toBe(false)
  })

  it('blame: every line with its commit, uncommitted ones with none', async () => {
    const r = repo()
    write(r, 'a.ts', 'one\n\ttwo\n')
    git(r, 'add', '.')
    git(r, 'commit', '-q', '-m', 'first')
    const h = head(r)
    write(r, 'a.ts', 'one\n\ttwo\nthree\n')
    const now = value(await readBlame(r, 'a.ts'))
    expect(now.map((l) => [l.line, l.text, l.hash, l.subject && l.hash ? l.subject : ''])).toEqual([
      [1, 'one', h, 'first'],
      [2, '\ttwo', h, 'first'],
      [3, 'three', null, '']
    ])
    expect([now[0].author, now[0].email]).toEqual(['mina', 'mina@shop-web.test'])
    expect(value(await readBlame(r, 'a.ts', h)).length).toBe(2)
  })

  it('a commit against the files on disk: staged, unstaged and later commits together', async () => {
    const r = repo()
    commit(r, 'a.ts', 'a')
    const base = head(r)
    commit(r, 'b.ts', 'b')
    write(r, 'a.ts', 'A\n')
    git(r, 'add', 'a.ts')
    expect(value(await readCompare(r, base)).map((f) => [f.status, f.path, f.adds, f.dels])).toEqual([
      ['M', 'a.ts', 1, 1],
      ['A', 'b.ts', 1, 0]
    ])
    const d = value(await readDiff(r, { kind: 'against', hash: base, path: 'a.ts' }))
    expect([d.file?.adds, d.file?.dels]).toEqual([1, 1])
  })
})

describe('숨기기 · 이것만 보기', () => {
  const graph = async (r: string, view?: GraphView) => value(await hub.log.page(r, 0, 100, view)).commits
  const subjects = async (r: string, view?: GraphView) => (await graph(r, view)).map((c) => c.subject).sort()

  it('leaves out a branch and its label; HEAD stays labelled; the repository is not touched', async () => {
    const r = repo()
    git(r, 'switch', '-q', '-c', 'feature/x')
    commit(r, 'x.ts', 'x')
    git(r, 'switch', '-q', 'main')
    commit(r, 'm.ts', 'm')
    const before = git(r, 'for-each-ref')
    expect(await subjects(r)).toEqual(['init', 'm', 'x'])
    expect(await subjects(r, { hide: ['refs/heads/feature/x'] })).toEqual(['init', 'm'])
    expect(await subjects(r, { only: ['refs/heads/feature/x'] })).toEqual(['init', 'x'])
    // Hidden, but its commit is in another branch: the commit stays, the label goes.
    git(r, 'tag', 'v1')
    const labels = async (view?: GraphView) => (await graph(r, view)).flatMap((c) => c.refs.map((x) => x.full)).sort()
    expect(await labels()).toEqual(['refs/heads/feature/x', 'refs/heads/main', 'refs/tags/v1'])
    expect(await labels({ hide: ['refs/tags/v1'] })).toEqual(['refs/heads/feature/x', 'refs/heads/main'])
    expect(await labels({ only: ['refs/tags/v1'] })).toEqual(['refs/heads/main', 'refs/tags/v1'])
    // A shown-alone branch that is gone does not break the reading.
    expect(await subjects(r, { only: ['refs/heads/gone', 'refs/heads/feature/x'] })).toEqual(['init', 'x'])
    git(r, 'tag', '-d', 'v1')
    expect(git(r, 'for-each-ref')).toBe(before)
  })

  it('the next page is of the same graph', async () => {
    const r = repo()
    for (let i = 1; i < 6; i++) commit(r, 'm.ts', `m${i}`)
    git(r, 'switch', '-q', '-c', 'x')
    commit(r, 'x.ts', 'x')
    const view = { hide: ['refs/heads/x'] }
    git(r, 'switch', '-q', 'main')
    const a = value(await hub.log.page(r, 0, 3, view)).commits
    const b = value(await hub.log.page(r, 3, 10, view)).commits
    expect([...a, ...b].map((c) => c.subject)).toEqual(['m5', 'm4', 'm3', 'm2', 'm1', 'init'])
    expect(hub.log.spawned).toBe(1)
    expect((await graph(r)).length).toBe(7)
    expect((await readRefs(r)).ok).toBe(true)
  })
})
