// Stash · Pop against real git in throwaway repositories: some files · staged only · message · branch ·
// one file out of a stash · pop on top of other changes · conflicts · Undo.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Hub } from '../src/main/git/hub'
import { readStashFiles } from '../src/main/git/stash'
import { readCommit, readDiff, readRefs, readStatus } from '../src/main/git/repo'
import { commandFor, commandLines, type WriteAction } from '../src/shared/commands'
import { formatCommand } from '../src/shared/gitParse'
import { filesName, needsAside, nextName, pushedDown, renamed, stashParts, stashTitle } from '../src/shared/stash'
import { stashFileItems, stashFilesAction } from '../src/renderer/src/stash'
import type { Tab } from '../src/renderer/src/store'
import type { RepoState, StashEntry, WorkStatus } from '../src/shared/types'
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

  it('a staged rename · deletion: git alone would stash it, fail, and leave the files', async () => {
    const r = three()
    const { hub } = hubFor()
    git(r, 'mv', 'a.ts', 'c.ts')
    git(r, 'rm', '-q', 'b.ts')
    const st = async () => { const x = await readStatus(r); return x.ok ? x.value : undefined }
    const push = async (paths: string[]): Promise<WriteAction> => ({ kind: 'stash-push', message: 'x', paths, ...(needsAside(await st(), paths) ? { aside: true } : {}) })
    expect((await hub.write(r, await push(['c.ts', 'a.ts']))).ok).toBe(true)
    expect(status(r)).toEqual(['D  b.ts'])
    expect((await hub.write(r, await push(['b.ts']))).ok).toBe(true)
    expect(status(r)).toEqual([])
    expect(await stashes(r)).toHaveLength(2)
    // Nothing staged but the file itself: no need for it.
    write(r, 'a.ts', 'x\n')
    git(r, 'add', 'a.ts')
    expect([needsAside(await st(), ['a.ts']), needsAside(await st(), ['b.ts'])]).toEqual([false, true])
  })

  describe('one file in every state, as the menu does it', () => {
    const long = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n') + '\n'
    const renamedFile = (r: string) => git(r, 'mv', 'old.ts', 'new.ts')
    const fresh = (r: string) => (write(r, 'new.ts', 'n\n'), git(r, 'add', 'new.ts'))
    const states: Record<string, (r: string) => void> = {
      R: renamedFile,
      RM: (r) => (renamedFile(r), write(r, 'new.ts', `${long}more\n`)),
      '.R': (r) => (renamedFile(r), git(r, 'reset', '-q'), git(r, 'add', '-N', 'new.ts')),
      '.A': (r) => (write(r, 'new.ts', 'n\n'), git(r, 'add', '-N', 'new.ts')),
      AM: (r) => (fresh(r), write(r, 'new.ts', 'n2\n'))
    }
    const work = async (r: string): Promise<WorkStatus> => { const x = await readStatus(r); if (!x.ok) throw new Error('status'); return x.value }
    const tabOf = (status: WorkStatus) => ({ root: 'r', status, repo: {}, refs: { head: { hash: 'h' } } }) as unknown as Tab
    const seen = (r: string) => ['old.ts', 'new.ts', 'other.ts'].map((f) => existsSync(join(r, f)) && read(r, f))
    const two = () => { const r = repo(); commit(r, 'old.ts', long); commit(r, 'other.ts', 'o'); return r }

    for (const [name, make] of Object.entries(states)) for (const staged of [false, true]) {
      it(`${name}${staged ? ' · another one staged' : ''}: stashed, and Pop brings it back`, async () => {
        const r = two()
        const { hub } = hubFor()
        make(r)
        write(r, 'other.ts', 'changed\n')
        if (staged) git(r, 'add', 'other.ts')
        const [st, before] = [await work(r), seen(r)]
        expect((await hub.write(r, stashFilesAction(tabOf(st), st.files.filter((f) => f.path !== 'other.ts')))).ok).toBe(true)
        expect([status(r), (await stashes(r)).length]).toEqual([[staged ? 'M  other.ts' : ' M other.ts'], 1])
        expect((await hub.write(r, { kind: 'stash-pop' })).ok).toBe(true)
        expect([seen(r), await stashes(r)]).toEqual([before, []])
      })
    }

    it('staged, then deleted (AD · RD): only the index has it and no stash can hold that — it is left alone', async () => {
      for (const make of [fresh, renamedFile]) {
        const r = two()
        const { hub } = hubFor()
        make(r)
        rmSync(join(r, 'new.ts'))
        const gone = await work(r)
        expect(stashFileItems(tabOf(gone), gone.files).map((x) => 'enabled' in x && x.enabled)).toEqual([false])
        // Picked with another one: that one goes, this one stays staged.
        write(r, 'other.ts', 'changed\n')
        const was = status(r).filter((x) => !x.includes('other.ts'))
        const st = await work(r)
        expect(stashFileItems(tabOf(st), st.files).map((x) => 'enabled' in x && x.enabled)).toEqual([true])
        expect((await hub.write(r, stashFilesAction(tabOf(st), st.files))).ok).toBe(true)
        expect([status(r), (await stashes(r)).map(stashTitle)]).toEqual([was, ['other.ts']])
      }
    })

    it('the window had not seen the rename yet: git stashes, then fails — no stash is left behind', async () => {
      const r = two()
      const { hub } = hubFor()
      renamedFile(r)
      const was = [status(r), seen(r)]
      expect((await hub.write(r, { kind: 'stash-push', message: 'x', paths: ['new.ts', 'old.ts'] })).ok).toBe(false)
      expect([status(r), seen(r)]).toEqual(was)
      expect(await stashes(r)).toEqual([])
    })

    it('… but when git already took the files away, the stash is the only copy and stays', async () => {
      const r = two()
      const { hub } = hubFor()
      fresh(r)
      rmSync(join(r, 'new.ts'))
      expect((await hub.write(r, { kind: 'stash-push', message: 'x', paths: ['new.ts'] })).ok).toBe(false)
      expect([status(r), (await stashes(r)).length]).toEqual([[], 1])
    })

    it('nothing to stash after all: what is staged stays staged', async () => {
      const r = two()
      const { hub } = hubFor()
      fresh(r)
      rmSync(join(r, 'new.ts'))
      const was = status(r)
      await hub.write(r, { kind: 'stash-push', message: 'x', paths: ['new.ts'], aside: true })
      expect([status(r), await stashes(r)]).toEqual([was, []])
    })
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

  it('given up: what was staged before the pop is staged again, unstaged work stays', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'stashed\n')
    await hub.write(r, { kind: 'stash-push', message: 'x' })
    write(r, 'a.ts', 'committed\n')
    git(r, 'commit', '-q', '-am', 'a2')
    const head = git(r, 'rev-parse', 'HEAD')
    write(r, 'b.ts', 'staged\n')
    write(r, 'n.ts', 'new\n')
    git(r, 'add', 'b.ts', 'n.ts')
    write(r, 'n.ts', 'new\nmore\n')
    write(r, 'README.md', 'unstaged\n')
    const before = [status(r), git(r, 'diff'), git(r, 'diff', '--cached')]
    for (const kind of ['stash-pop', 'stash-apply'] as const) {
      expect((await hub.write(r, { kind, ref: 'stash@{0}' })).failure?.kind).toBe('conflict')
      const keep = (await hub.conflict(r))?.keep
      expect(keep?.head).toBe(head.trim())
      expect((await hub.write(r, { kind: 'reset-merge', keep })).ok).toBe(true)
      expect([status(r), git(r, 'diff'), git(r, 'diff', '--cached')]).toEqual(before)
      expect(git(r, 'rev-parse', 'HEAD')).toBe(head)
      expect(git(r, 'branch', '--show-current').trim()).toBe('main')
      expect(await hub.conflict(r)).toBeNull()
      expect(await stashes(r)).toHaveLength(1)
    }
    // HEAD moved in a terminal while it was stopped: never pull the branch back.
    expect((await hub.write(r, { kind: 'stash-pop', ref: 'stash@{0}' })).ok).toBe(false)
    const keep = (await hub.conflict(r))!.keep
    const next = git(r, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'outside').trim()
    git(r, 'update-ref', 'HEAD', next)
    expect((await hub.write(r, { kind: 'reset-merge', keep })).ok).toBe(false)
    expect((await hub.conflict(r))!.keep).toBeUndefined()
    expect(git(r, 'rev-parse', 'HEAD').trim()).toBe(next)
    // Not known to the app (popped in a terminal): the question says the staged changes go.
    expect(commandFor({ kind: 'reset-merge' }).danger).toContain('담은 변경은 사라짐')
  })

  it('an ignored file in the way: trying again never takes another stash instead', async () => {
    const r = three()
    const { hub } = hubFor()
    write(r, 'a.ts', 'other\n')
    await hub.write(r, { kind: 'stash-push', message: 'other' })
    write(r, 'n.log', 'stashed\n')
    await hub.write(r, { kind: 'stash-push', message: 'mine' })
    write(r, '.git/info/exclude', 'n.log\n')
    write(r, 'n.log', 'local\n')
    const top = (await stashes(r))[0]
    expect((await hub.write(r, { kind: 'stash-pop', ref: top.ref, hash: top.hash })).failure?.kind).toBe('dirty')
    // 「임시 보관 후 다시」: there is nothing to stash, so nothing moved down.
    expect((await hub.write(r, { kind: 'stash-push', message: 'aside' })).notice).toBeTruthy()
    expect((await hub.write(r, { kind: 'stash-pop', ref: pushedDown(top.ref), hash: top.hash })).failure?.kind).toBe('dirty')
    expect((await stashes(r)).map(stashTitle)).toEqual(['mine', 'other'])
    expect(read(r, 'n.log')).toBe('local\n')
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

it('how many files each one holds, new ones too', async () => {
  const r = three()
  const { hub } = hubFor()
  expect(await readStashFiles(r)).toEqual({})
  write(r, 'a.ts', 'one\n')
  await hub.write(r, { kind: 'stash-push', message: '하나' })
  write(r, 'a.ts', 'two\n')
  write(r, '새 파일.ts', 'new\n')
  write(r, 'b c.ts', 'new\n')
  await hub.write(r, { kind: 'stash-push', message: '셋' })
  write(r, 'only new.ts', 'new\n')
  await hub.write(r, { kind: 'stash-push', message: '새것만' })
  const n = await readStashFiles(r)
  expect((await stashes(r)).map((s) => n[s.hash])).toEqual([1, 3, 1])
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
