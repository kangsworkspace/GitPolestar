// Stash · Pop against real git in throwaway repositories: some files · staged only · message · branch ·
// one file out of a stash · pop on top of other changes · conflicts · Undo.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Hub } from '../src/main/git/hub'
import { readCommit, readDiff, readRefs } from '../src/main/git/repo'
import { commandLines, type WriteAction } from '../src/shared/commands'
import { formatCommand } from '../src/shared/gitParse'
import { filesName, nextName, pushedDown, renamed, stashParts, stashTitle } from '../src/shared/stash'
import type { RepoState, StashEntry } from '../src/shared/types'
import { cleanup, commit, git, repo, write } from './helpers/repo'

const hubs: Hub[] = []
function hubFor() {
  const states: RepoState[] = []
  const hub = new Hub({ changed: () => undefined, state: (_r, s) => states.push(s) })
  hubs.push(hub)
  return { hub, states }
}
afterEach(async () => {
  await Promise.all(hubs.splice(0).map((h) => h.closeAll()))
  cleanup()
})

const stashes = async (r: string): Promise<StashEntry[]> => {
  const x = await readRefs(r)
  return x.ok ? (x.value.stashes ?? []) : []
}
const status = (r: string) => git(r, 'status', '--porcelain').split('\n').filter(Boolean)
const read = (r: string, f: string) => readFileSync(join(r, f), 'utf8')
const files = async (r: string, hash: string) => {
  const d = await readCommit(r, hash)
  return d.ok ? d.value.files : []
}
/** README.md · a.ts · b.ts committed */
function three(): string {
  const r = repo()
  commit(r, 'a.ts', 'a1')
  commit(r, 'b.ts', 'b1')
  return r
}

describe('words', () => {
  const s = (raw: string, message: string, branch?: string): StashEntry => ({ hash: 'h', base: 'b', ref: 'stash@{0}', time: 1, raw, message, branch })

  it('a stash is called by its message, or by git’s own line', () => {
    expect(stashTitle(s('On main: 환불 실험', '환불 실험', 'main'))).toBe('환불 실험')
    expect(stashTitle(s('WIP on main: 1234567 feat: a', '1234567 feat: a', 'main'))).toBe('WIP on main: 1234567 feat: a')
    expect(renamed(s('WIP on main: 1 x', '1 x', 'main'), ' 새 이름 ')).toBe('On main: 새 이름')
    expect(renamed(s('On (no branch): x', 'x'), 'y')).toBe('On (no branch): y')
    expect(nextName({ branch: 'main', hash: '1234567890' }, 'feat: a')).toBe('WIP on main: 1234567 feat: a')
    expect([filesName(['src/pay.ts']), filesName(['src/pay.ts', 'b.ts', 'c.ts'])]).toEqual(['pay.ts', 'pay.ts +2'])
    expect([pushedDown(), pushedDown('stash@{2}')]).toEqual(['stash@{1}', 'stash@{3}'])
  })

  it('what there is to stash', () => {
    const f = (x: string, y: string, kind: 'changed' | 'untracked' | 'unmerged' | 'ignored') => ({ x, y, kind, path: `${x}${y}${kind}` })
    expect(stashParts({ files: [f('M', '.', 'changed'), f('.', 'M', 'changed'), f('?', '?', 'untracked'), f('!', '!', 'ignored')] })).toEqual({ files: 3, untracked: 1, staged: 1, mixed: false, unmerged: false })
    expect(stashParts({ files: [f('M', 'M', 'changed'), f('U', 'U', 'unmerged')] })).toMatchObject({ staged: 1, mixed: true, unmerged: true })
    expect(stashParts(undefined).files).toBe(0)
  })

  it('previews show every command that runs', () => {
    const show = (a: WriteAction) => commandLines(a).map((x) => formatCommand(x))
    expect(show({ kind: 'stash-push', message: '', tracked: true })).toEqual(['git stash push'])
    expect(show({ kind: 'stash-push', message: '', staged: true })).toEqual(['git stash push --staged'])
    expect(show({ kind: 'stash-push', message: 'x', paths: ['app/[id].ts'] })).toEqual(["git stash push -u -m x -- ':(literal)app/[id].ts'"])
    expect(show({ kind: 'stash-push', message: 'x', paths: ['a.ts'], aside: true })).toEqual([
      'git write-tree', 'git restore --staged -- :/', 'git stash push -u -m x -- a.ts', 'git read-tree <담은 상태>', 'git reset -q -- a.ts'
    ])
    const h = 'a'.repeat(40)
    expect(show({ kind: 'stash-rename', hash: h, message: 'On main: 새', above: [] })).toEqual(['git stash drop stash@{0}', `git stash store -m 'On main: 새' ${h}`])
    expect(show({ kind: 'stash-branch', name: 'feature/x', ref: 'stash@{1}' })).toEqual(['git stash branch feature/x stash@{1}'])
    expect(() => show({ kind: 'stash-branch', name: 'a b', ref: 'stash@{1}' })).toThrow()
    expect(() => show({ kind: 'stash-push', message: '', paths: [] })).toThrow()
  })
})

describe('stash some of it', () => {
  it('only these files: others stay, staged ones stay exactly as staged and are not in the stash', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'a1\na2\n')
    write(r, 'b.ts', 'b1\nstaged\n')
    git(r, 'add', 'b.ts')
    write(r, 'b.ts', 'b1\nstaged\nand more\n')
    write(r, 'new.ts', 'n\n')
    write(r, 'other.ts', 'o\n')
    const staged = git(r, 'diff', '--cached')
    expect((await hub.write(r, { kind: 'stash-push', message: 'a.ts +1', paths: ['a.ts', 'new.ts'], aside: true })).ok).toBe(true)
    expect(status(r)).toEqual(['MM b.ts', '?? other.ts'])
    expect(git(r, 'diff', '--cached')).toBe(staged)
    const [s] = await stashes(r)
    expect(stashTitle(s)).toBe('a.ts +1')
    expect((await files(r, s.hash)).map((f) => [f.status, f.path])).toEqual([['M', 'a.ts'], ['A', 'new.ts']])
    // The point of it: b.ts moves on and is committed, and the stash still pops cleanly.
    git(r, 'commit', '-q', '-am', 'b2')
    expect((await hub.write(r, { kind: 'stash-pop' })).ok).toBe(true)
    expect(status(r)).toEqual([' M a.ts', '?? new.ts', '?? other.ts'])
  })

  it('a staged file itself, a staged new one, and a name git would read as a pattern', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'a1\na2\n')
    write(r, '[b].ts', 'p\n')
    git(r, 'add', '.')
    expect((await hub.write(r, { kind: 'stash-push', message: 'x', paths: ['[b].ts'], aside: true })).ok).toBe(true)
    expect(status(r)).toEqual(['M  a.ts'])
    expect((await files(r, (await stashes(r))[0].hash)).map((f) => f.path)).toEqual(['[b].ts'])
  })

  it('staged only · without new files', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'a1\na2\n')
    git(r, 'add', 'a.ts')
    write(r, 'b.ts', 'b1\nb2\n')
    write(r, 'new.ts', 'n\n')
    expect((await hub.write(r, { kind: 'stash-push', message: '', staged: true })).ok).toBe(true)
    expect(status(r)).toEqual([' M b.ts', '?? new.ts'])
    expect((await hub.write(r, { kind: 'stash-push', message: '', tracked: true })).ok).toBe(true)
    expect(status(r)).toEqual(['?? new.ts'])
    expect((await stashes(r)).map(stashTitle)).toEqual([expect.stringMatching(/^WIP on main: [0-9a-f]{7,} b1$/), expect.stringMatching(/^On main: |^WIP on main/)])
  })

  it('a failure in the middle puts the staged state back', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'b.ts', 'b1\nb2\n')
    git(r, 'add', 'b.ts')
    write(r, 'a.ts', 'a2\n')
    // Another git holds the list of stashes: `git stash push` fails after the staged files stepped aside.
    const lock = join(r, '.git', 'refs', 'stash.lock')
    write(r, '.git/refs/stash.lock', '')
    expect((await hub.write(r, { kind: 'stash-push', message: 'x', paths: ['a.ts'], aside: true })).ok).toBe(false)
    expect(status(r)).toEqual([' M a.ts', 'M  b.ts'])
    rmSync(lock)
    expect(await stashes(r)).toEqual([])
  })
})

describe('what is in a stash', () => {
  it('new files are listed, with their diff', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'a1\na2\n')
    write(r, 'new.ts', 'one\ntwo\n')
    await hub.write(r, { kind: 'stash-push', message: 'x' })
    const [s] = await stashes(r)
    const list = await files(r, s.hash)
    expect(list).toMatchObject([{ status: 'M', path: 'a.ts', adds: 1 }, { status: 'A', path: 'new.ts', adds: 2 }])
    expect(list[0].at).toBeUndefined()
    const d = await readDiff(r, { kind: 'commit', hash: s.hash, path: 'new.ts', at: list[1].at })
    expect(d.ok && d.value.file?.hunks[0].lines.map((l) => l.text)).toEqual(['one', 'two'])
  })

  it('one file out of it: changed · new · deleted · binary; the stash stays', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'a1\na2\n')
    write(r, 'new.ts', 'n\n')
    write(r, 'pic.bin', '\0\x01\x02')
    rmSync(join(r, 'b.ts'))
    await hub.write(r, { kind: 'stash-push', message: 'x' })
    const [s] = await stashes(r)
    const list = await files(r, s.hash)
    const take = (path: string) => hub.write(r, { kind: 'stash-file', hash: s.hash, path, at: list.find((f) => f.path === path)!.at })
    expect((await take('new.ts')).ok).toBe(true)
    expect(status(r)).toEqual(['?? new.ts'])
    expect((await take('b.ts')).ok).toBe(true)
    expect((await take('pic.bin')).ok).toBe(true)
    expect(status(r)).toEqual([' D b.ts', '?? new.ts', '?? pic.bin'])
    // Other edits of the same file are never overwritten: git refuses, nothing changes.
    write(r, 'a.ts', 'mine\n')
    expect((await take('a.ts')).ok).toBe(false)
    expect(read(r, 'a.ts')).toBe('mine\n')
    expect(await stashes(r)).toHaveLength(1)
  })
})

describe('message · branch', () => {
  async function pile(r: string, hub: Hub) {
    for (const n of ['하나', '둘', '셋']) {
      write(r, 'a.ts', `${n}\n`)
      await hub.write(r, { kind: 'stash-push', message: n })
    }
    return stashes(r)
  }
  const rename = (list: StashEntry[], i: number, to: string): WriteAction => ({
    kind: 'stash-rename', hash: list[i].hash, message: renamed(list[i], to), above: list.slice(0, i).map((s) => ({ hash: s.hash, message: s.raw }))
  })

  it('a new message keeps the place in the list, so Pop still takes the same one; Undo puts the old one back', async () => {
    const r = three()
    const { hub } = hubFor()
    const list = await pile(r, hub)
    expect(list.map(stashTitle)).toEqual(['셋', '둘', '하나'])
    expect((await hub.write(r, rename(list, 1, '두 번째'))).ok).toBe(true)
    const after = await stashes(r)
    expect(after.map(stashTitle)).toEqual(['셋', '두 번째', '하나'])
    expect(after.map((s) => s.hash)).toEqual(list.map((s) => s.hash))
    expect(after[1].branch).toBe('main')
    expect((await hub.undo(r)).ok).toBe(true)
    expect((await stashes(r)).map((s) => s.raw)).toEqual(list.map((s) => s.raw))
  })

  it('dropping a renamed one and undoing keeps the new message', async () => {
    const r = three()
    const { hub } = hubFor()
    const list = await pile(r, hub)
    await hub.write(r, rename(list, 0, '새 이름'))
    await hub.write(r, { kind: 'stash-drop', ref: 'stash@{0}', hash: list[0].hash })
    expect((await hub.undo(r)).ok).toBe(true)
    expect(stashTitle((await stashes(r))[0])).toBe('새 이름')
  })

  it('the list changed in a terminal meanwhile: a rename does nothing, a drop still finds its own stash', async () => {
    const r = three()
    const { hub } = hubFor()
    const list = await pile(r, hub)
    write(r, 'b.ts', 'terminal\n')
    git(r, 'stash', 'push', '-q', '-m', '터미널')
    expect((await hub.write(r, rename(list, 1, 'x'))).failure?.title).toBe('임시 보관 목록이 바뀜')
    expect(await stashes(r)).toHaveLength(4)
    // stash@{0} is the terminal's now.
    const res = await hub.write(r, { kind: 'stash-drop', ref: 'stash@{0}', hash: list[0].hash })
    expect(res.args).toEqual(['stash', 'drop', 'stash@{1}'])
    expect((await stashes(r)).map(stashTitle)).toEqual(['터미널', '둘', '하나'])
    expect((await hub.write(r, { kind: 'stash-pop', ref: 'stash@{0}', hash: list[0].hash })).ok).toBe(false)
    expect(await stashes(r)).toHaveLength(3)
  })

  it('a branch from a stash, and back', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'a1\na2\n')
    write(r, 'new.ts', 'n\n')
    await hub.write(r, { kind: 'stash-push', message: '실험' })
    commit(r, 'a.ts', 'moved on')
    const [s] = await stashes(r)
    expect((await hub.write(r, { kind: 'stash-branch', name: 'feature/try', ref: s.ref, hash: s.hash })).ok).toBe(true)
    expect(git(r, 'branch', '--show-current').trim()).toBe('feature/try')
    expect(status(r)).toEqual([' M a.ts', '?? new.ts'])
    expect(await stashes(r)).toEqual([])
    expect((await hub.undo(r)).ok).toBe(true)
    expect(git(r, 'branch', '--format=%(refname:short)').trim()).toBe('main')
    expect(status(r)).toEqual([])
    expect((await stashes(r)).map(stashTitle)).toEqual(['실험'])
  })
})

describe('pop', () => {
  it('Undo stashes it again, edits made since included; not when other work was there', async () => {
    const r = three()
    const { hub, states } = hubFor()
    write(r, 'a.ts', 'a1\na2\n')
    await hub.write(r, { kind: 'stash-push', message: '실험' })
    await hub.write(r, { kind: 'stash-pop' })
    write(r, 'a.ts', 'a1\na2\nlater\n')
    expect(states.at(-1)?.undo?.steps).toEqual(["git stash push -u -m 실험".replace('실험', "'실험'")])
    expect((await hub.undo(r)).ok).toBe(true)
    expect(status(r)).toEqual([])
    expect((await stashes(r)).map(stashTitle)).toEqual(['실험'])
    write(r, 'b.ts', 'mine\n')
    await hub.write(r, { kind: 'stash-pop' })
    expect(states.at(-1)?.undo?.off).toBe('임시 보관 꺼내기 · 작업 폴더에 섞임')
    expect(read(r, 'a.ts')).toContain('later')
  })

  it('over overlapping changes: stashing those first, the one asked for is one further down', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'wanted\n')
    await hub.write(r, { kind: 'stash-push', message: 'wanted' })
    write(r, 'a.ts', 'in the way\n')
    expect((await hub.write(r, { kind: 'stash-pop' })).failure?.kind).toBe('dirty')
    await hub.write(r, { kind: 'stash-push', message: 'set aside' })
    expect((await hub.write(r, { kind: 'stash-pop', ref: pushedDown() })).ok).toBe(true)
    expect(read(r, 'a.ts')).toBe('wanted\n')
    expect((await stashes(r)).map(stashTitle)).toEqual(['set aside'])
  })

  it('a new file is in the way: said as an overlap, not as 「name already exists」', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'new.ts', 'stashed\n')
    await hub.write(r, { kind: 'stash-push', message: 'x' })
    write(r, 'new.ts', 'mine\n')
    expect((await hub.write(r, { kind: 'stash-pop' })).failure?.kind).toBe('dirty')
    expect(read(r, 'new.ts')).toBe('mine\n')
  })

  async function conflicted(action: WriteAction) {
    const r = three()
    const h = hubFor()
    write(r, 'a.ts', 'stashed\n')
    await h.hub.write(r, { kind: 'stash-push', message: 'x' })
    write(r, 'a.ts', 'committed\n')
    git(r, 'commit', '-q', '-am', 'a2')
    const hash = (await stashes(r))[0].hash
    expect((await h.hub.write(r, action)).failure?.kind).toBe('conflict')
    expect((await h.hub.conflict(r))?.op).toBe('stash')
    const left = () => h.states.flatMap((s) => (s.stashLeft ? [s.stashLeft] : []))
    return { r, ...h, hash, left }
  }

  it('conflicts resolved: says once that the stash is still there', async () => {
    const { r, hub, hash, left } = await conflicted({ kind: 'stash-pop' })
    write(r, 'a.ts', 'both\n')
    await hub.write(r, { kind: 'stage', paths: ['a.ts'] })
    expect(await hub.conflict(r)).toBeNull()
    await hub.conflict(r)
    expect(left()).toEqual([{ ref: 'stash@{0}', hash }])
    expect(await stashes(r)).toHaveLength(1)
  })

  it('given up, or only applied: nothing to say', async () => {
    const a = await conflicted({ kind: 'stash-pop' })
    await a.hub.write(a.r, { kind: 'reset-merge' })
    expect(await a.hub.conflict(a.r)).toBeNull()
    // Given up in a terminal.
    const b = await conflicted({ kind: 'stash-pop' })
    git(b.r, 'reset', '-q', '--merge')
    expect(await b.hub.conflict(b.r)).toBeNull()
    const c = await conflicted({ kind: 'stash-apply', ref: 'stash@{0}' })
    await c.hub.write(c.r, { kind: 'stage', paths: ['a.ts'] })
    expect(await c.hub.conflict(c.r)).toBeNull()
    expect([a.left(), b.left(), c.left()]).toEqual([[], [], []])
  })
})

it('folders: a file in one, stashed alone and applied alone', async () => {
  const r = three()
  const { hub } = hubFor()
  mkdirSync(join(r, 'src'))
  write(r, 'src/x.ts', 'x\n')
  expect((await hub.write(r, { kind: 'stash-push', message: 'x.ts', paths: ['src/x.ts'] })).ok).toBe(true)
  expect(existsSync(join(r, 'src/x.ts'))).toBe(false)
  const [s] = await stashes(r)
  const [f] = await files(r, s.hash)
  expect((await hub.write(r, { kind: 'stash-file', hash: s.hash, path: f.path, at: f.at })).ok).toBe(true)
  expect(read(r, 'src/x.ts')).toBe('x\n')
})
