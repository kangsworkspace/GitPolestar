// M3: cherry-pick · revert · reset previews, Undo (reflog) on real temp repositories, and the
// 「기록」 history.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { commandFor, type WriteAction } from '../src/shared/commands'
import { formatCommand } from '../src/shared/gitParse'
import { History } from '../src/main/git/history'
import { Hub } from '../src/main/git/hub'
import { onCommand } from '../src/main/git/runGit'
import { undoFor, undoView } from '../src/main/git/undo'
import type { CommandRecord, RepoState } from '../src/shared/types'
import { cleanup, commit, git, repo, repoWithOrigin, sleep } from './helpers/repo'

afterAll(cleanup)

const H = '0123456789abcdef0123456789abcdef01234567'
const pv = (a: WriteAction) => formatCommand(commandFor(a).args)

describe('previews (what the confirm band shows is what runs)', () => {
  it('cherry-pick · revert (merge commits use the first parent)', () => {
    expect(pv({ kind: 'cherry-pick', hash: H, merge: false })).toBe(`git cherry-pick ${H}`)
    expect(pv({ kind: 'cherry-pick', hash: H, merge: true })).toBe(`git cherry-pick -m 1 ${H}`)
    expect(pv({ kind: 'revert', hash: H, merge: false })).toBe(`git revert --no-edit ${H}`)
    expect(pv({ kind: 'revert', hash: H, merge: true })).toBe(`git revert --no-edit -m 1 ${H}`)
  })

  it('reset soft · mixed · hard; hard is a strong warning that counts the files it throws away', () => {
    expect(pv({ kind: 'reset', mode: 'soft', hash: H })).toBe(`git reset --soft ${H}`)
    expect(pv({ kind: 'reset', mode: 'mixed', hash: H })).toBe(`git reset --mixed ${H}`)
    expect(pv({ kind: 'reset', mode: 'hard', hash: H })).toBe(`git reset --hard ${H}`)
    const hard = commandFor({ kind: 'reset', mode: 'hard', hash: H, files: 3 })
    expect(hard.severe).toBe(true)
    expect(hard.danger).toContain('3개 파일')
    expect(commandFor({ kind: 'reset', mode: 'soft', hash: H }).severe).toBeFalsy()
    // Every history edit asks first.
    for (const a of [
      { kind: 'cherry-pick', hash: H, merge: false },
      { kind: 'revert', hash: H, merge: false },
      { kind: 'reset', mode: 'soft', hash: H }
    ] as WriteAction[])
      expect(commandFor(a).danger).toBeTruthy()
  })

  it('hunk / line stage, unstage, discard; whole-file discard and clean', () => {
    const a = (to: 'index' | 'worktree', reverse: boolean): WriteAction => ({ kind: 'apply', patch: 'x', to, reverse, what: 'hunk 1' })
    expect(pv(a('index', false))).toBe('git apply --cached --recount --whitespace=nowarn <패치 파일>')
    expect(pv(a('index', true))).toBe('git apply --cached -R --recount --whitespace=nowarn <패치 파일>')
    expect(pv(a('worktree', true))).toBe('git apply -R --recount --whitespace=nowarn <패치 파일>')
    expect(commandFor(a('worktree', true)).severe).toBe(true)
    expect(commandFor(a('index', false)).danger).toBeUndefined()
    expect(pv({ kind: 'discard', paths: ['src/a.ts'] })).toBe('git restore --worktree -- src/a.ts')
    expect(pv({ kind: 'clean', paths: ['-weird.ts'] })).toBe('git clean -f -q -- -weird.ts')
  })

  it('refuses option-looking or bad hashes', () => {
    expect(() => commandFor({ kind: 'reset', mode: 'hard', hash: '--hard' })).toThrow()
    expect(() => commandFor({ kind: 'cherry-pick', hash: 'HEAD~1', merge: false })).toThrow()
    expect(() => commandFor({ kind: 'apply', patch: ' ', to: 'index', reverse: false, what: '' })).toThrow()
  })
})

describe('undoFor (pure)', () => {
  const b = { head: 'a'.repeat(40), branch: 'main' }
  const after = { head: 'b'.repeat(40), branch: 'main' }
  it('neutral writes keep the previous slot; push / discard turn it off with a reason', () => {
    expect(undoFor({ kind: 'stage-all' }, b, b)).toBe('neutral')
    expect(undoFor({ kind: 'fetch' }, b, b)).toBe('neutral')
    expect(undoFor({ kind: 'push', remote: 'origin', branch: 'main', setUpstream: false }, b, b)).toEqual({
      off: '올리기 · 이미 원격에'
    })
    expect(undoFor({ kind: 'discard', paths: ['a'] }, b, b)).toHaveProperty('off')
    expect(undoFor({ kind: 'commit', message: 'x', amend: false }, { head: null, branch: 'main' }, after)).toHaveProperty('off')
  })
  it('commit → reset --soft to HEAD@{1}; hard reset → reset --keep', () => {
    const c = undoFor({ kind: 'commit', message: 'x', amend: false }, b, after)
    expect(undoView(c as never).steps).toEqual([`git reset --soft ${'a'.repeat(40)}`])
    const r = undoFor({ kind: 'reset', mode: 'hard', hash: 'a'.repeat(40) }, after, b)
    expect(undoView(r as never).steps).toEqual([`git reset --keep ${'b'.repeat(40)}`])
  })
})

function hubFor(): { hub: Hub; states: RepoState[] } {
  const states: RepoState[] = []
  const hub = new Hub({ changed: () => undefined, state: (_r, s) => states.push(s) })
  return { hub, states }
}
const head = (r: string) => git(r, 'rev-parse', 'HEAD').trim()
const branch = (r: string) => git(r, 'symbolic-ref', '--short', 'HEAD').trim()

describe('Undo on real repositories (reflog)', () => {
  it('commit → undo: the commit is gone, its change is staged again', async () => {
    const r = repo()
    const { hub } = hubFor()
    const before = head(r)
    writeFileSync(join(r, 'a.ts'), 'a\n')
    await hub.write(r, { kind: 'stage-all' })
    expect((await hub.write(r, { kind: 'commit', message: 'feat: a', amend: false })).ok).toBe(true)
    // HEAD@{1} in the reflog is where the undo goes.
    expect(git(r, 'rev-parse', 'HEAD@{1}').trim()).toBe(before)
    const slot = hub.undoState(r)
    expect(slot && 'entry' in slot && slot.entry.reflog).toMatch(/^HEAD@\{0\}: commit: feat: a/)
    const u = await hub.undo(r)
    expect(u.ok, u.stderr).toBe(true)
    expect(head(r)).toBe(before)
    expect(git(r, 'diff', '--cached', '--name-only').trim()).toBe('a.ts')
    // One level only.
    expect(hub.undoState(r)).toHaveProperty('off')
    expect((await hub.undo(r)).ok).toBe(false)
  })

  it('amend → undo: back to the commit before the amend', async () => {
    const r = repo()
    const { hub } = hubFor()
    const orig = head(r)
    await hub.write(r, { kind: 'commit', message: 'init (고침)', amend: true })
    expect(head(r)).not.toBe(orig)
    expect((await hub.undo(r)).ok).toBe(true)
    expect(head(r)).toBe(orig)
  })

  it('reset --hard → undo: the commits come back (reset --keep)', async () => {
    const r = repo()
    commit(r, 'b.ts', 'feat: b')
    commit(r, 'c.ts', 'feat: c')
    const top = head(r)
    const base = git(r, 'rev-parse', 'HEAD~2').trim()
    const { hub } = hubFor()
    expect((await hub.write(r, { kind: 'reset', mode: 'hard', hash: base })).ok).toBe(true)
    expect(head(r)).toBe(base)
    const v = undoView(hub.undoState(r))
    expect(v.steps).toEqual([`git reset --keep ${top}`])
    expect((await hub.undo(r)).ok).toBe(true)
    expect(head(r)).toBe(top)
    expect(readFileSync(join(r, 'c.ts'), 'utf8')).toBe('feat: c\n')
  })

  it('reset --mixed → undo keeps the work tree', async () => {
    const r = repo()
    commit(r, 'b.ts', 'feat: b')
    const top = head(r)
    const { hub } = hubFor()
    await hub.write(r, { kind: 'reset', mode: 'mixed', hash: git(r, 'rev-parse', 'HEAD~1').trim() })
    expect(git(r, 'status', '--porcelain').trim()).toBe('?? b.ts')
    expect((await hub.undo(r)).ok).toBe(true)
    expect(head(r)).toBe(top)
    expect(git(r, 'status', '--porcelain').trim()).toBe('')
  })

  it('cherry-pick and revert → undo removes the new commit', async () => {
    const r = repo()
    git(r, 'switch', '-q', '-c', 'feature')
    commit(r, 'f.ts', 'feat: f')
    const pick = head(r)
    git(r, 'switch', '-q', 'main')
    const { hub } = hubFor()
    const main0 = head(r)
    expect((await hub.write(r, { kind: 'cherry-pick', hash: pick, merge: false })).ok).toBe(true)
    expect(head(r)).not.toBe(main0)
    expect((await hub.undo(r)).ok).toBe(true)
    expect(head(r)).toBe(main0)
    expect((await hub.write(r, { kind: 'revert', hash: main0, merge: false })).ok).toBe(true)
    expect(git(r, 'log', '-1', '--format=%s')).toMatch(/^Revert "init"/)
    expect((await hub.undo(r)).ok).toBe(true)
    expect(head(r)).toBe(main0)
  })

  it('checkout and branch create → undo goes back (and deletes the new branch)', async () => {
    const r = repo()
    git(r, 'branch', 'other')
    const { hub } = hubFor()
    await hub.write(r, { kind: 'switch', name: 'other' })
    expect(branch(r)).toBe('other')
    expect((await hub.undo(r)).ok).toBe(true)
    expect(branch(r)).toBe('main')
    await hub.write(r, { kind: 'branch-create', name: 'feature/x' })
    expect(branch(r)).toBe('feature/x')
    expect((await hub.undo(r)).ok).toBe(true)
    expect(branch(r)).toBe('main')
    expect(git(r, 'branch', '--list', 'feature/x').trim()).toBe('')
  })

  it('branch delete → undo brings it back at the same commit; stash push / drop → undo', async () => {
    const r = repo()
    git(r, 'switch', '-q', '-c', 'feature/y')
    commit(r, 'y.ts', 'feat: y')
    const y = head(r)
    git(r, 'switch', '-q', 'main')
    const { hub } = hubFor()
    expect((await hub.write(r, { kind: 'branch-delete', name: 'feature/y', force: true })).ok).toBe(true)
    expect((await hub.undo(r)).ok).toBe(true)
    expect(git(r, 'rev-parse', 'feature/y').trim()).toBe(y)

    writeFileSync(join(r, 'README.md'), 'changed\n')
    await hub.write(r, { kind: 'stash-push', message: '치워 둠' })
    expect(git(r, 'status', '--porcelain').trim()).toBe('')
    expect((await hub.undo(r)).ok).toBe(true)
    expect(readFileSync(join(r, 'README.md'), 'utf8')).toBe('changed\n')

    await hub.write(r, { kind: 'stash-push', message: '버릴 것' })
    const s0 = git(r, 'rev-parse', 'stash@{0}').trim()
    await hub.write(r, { kind: 'stash-drop', ref: 'stash@{0}' })
    expect(git(r, 'stash', 'list').trim()).toBe('')
    expect((await hub.undo(r)).ok).toBe(true)
    expect(git(r, 'rev-parse', 'stash@{0}').trim()).toBe(s0)
    expect(git(r, 'stash', 'list')).toContain('버릴 것')
  })

  it('stage after a commit does not take the commit undo away', async () => {
    const r = repo()
    const { hub } = hubFor()
    await hub.write(r, { kind: 'commit', message: 'x', amend: true })
    writeFileSync(join(r, 'z.ts'), 'z\n')
    await hub.write(r, { kind: 'stage', paths: ['z.ts'] })
    expect(undoView(hub.undoState(r)).label).toBe('마지막 커밋 고치기')
  })

  it('push turns Undo off with the reason; a terminal commit invalidates a commit undo', async () => {
    const { work } = repoWithOrigin()
    const { hub, states } = hubFor()
    writeFileSync(join(work, 'p.ts'), 'p\n')
    await hub.write(work, { kind: 'stage-all' })
    await hub.write(work, { kind: 'commit', message: 'feat: p', amend: false })
    expect(states.at(-1)?.undo?.label).toBe('커밋')
    await hub.write(work, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })
    expect(states.at(-1)?.undo?.off).toMatch(/올리기 · 이미 원격에/)

    const r = repo()
    await hub.write(r, { kind: 'commit', message: 'again', amend: true })
    commit(r, 'q.ts', 'from a terminal')
    await hub.recheckUndo(r)
    expect(states.at(-1)?.undo?.off).toMatch(/HEAD 바뀜/)
    const u = await hub.undo(r)
    expect(u.ok).toBe(false)
    expect(git(r, 'log', '-1', '--format=%s').trim()).toBe('from a terminal')
  })
})

describe('기록 (History)', () => {
  it('keeps every command per repository, newest first; running writes are replaced in place', () => {
    const h = new History(3)
    const rec = (id: number, repo: string, extra: Partial<CommandRecord> = {}): CommandRecord => ({
      id, repo, args: ['status'], code: 0, ms: 1, startedAt: id, ...extra
    })
    h.add(rec(1, '/a'))
    h.add(rec(2, '/a', { write: true, running: true, code: null }))
    h.add(rec(3, '/b'))
    h.add(rec(2, '/a', { write: true, code: 0 }))
    expect(h.list('/a').map((r) => [r.id, r.running ?? false])).toEqual([[2, false], [1, false]])
    expect(h.list('/a', { writes: true }).map((r) => r.id)).toEqual([2])
    expect(h.list('/b').map((r) => r.id)).toEqual([3])
    for (let i = 4; i < 9; i++) h.add(rec(i, '/a'))
    expect(h.list('/a').map((r) => r.id)).toEqual([8, 7, 6]) // capped per repository
  })

  it('records what the hub ran: args, exit code, duration, blocked writes', async () => {
    const r = repo()
    const h = new History()
    const off = onCommand((rec) => h.add(rec))
    const hub = new Hub({ changed: () => undefined, state: () => undefined }, async () => ({ push: false }))
    writeFileSync(join(r, 'h.ts'), 'h\n')
    await hub.write(r, { kind: 'stage-all' })
    await hub.write(r, { kind: 'commit', message: 'feat: h', amend: false })
    await hub.write(r, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })
    await hub.write(r, { kind: 'switch', name: 'nope' })
    await sleep(10)
    off()
    const w = h.list(r, { writes: true })
    expect(w.map((x) => formatCommand(x.args).replace(/\S*tail-msg-\S*/, '<f>'))).toEqual([
      'git switch nope',
      'git push --progress origin main',
      'git commit -F <f>',
      'git add -A'
    ])
    expect(w[0].code).not.toBe(0)
    expect(w[0].stderr).toMatch(/nope/)
    expect(w[1].blocked).toBe('올리기 금지 저장소')
    expect(w[2].code).toBe(0)
    expect(w.every((x) => typeof x.ms === 'number' && x.startedAt > 0)).toBe(true)
  })
})
