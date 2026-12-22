// Branches checked out in another folder (git worktree): read, kept fresh, and what going there means.
// Through the app: test/e2e-worktree.test.ts.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { readRefs } from '../src/main/git/repo'
import { isInteresting, RepoWatcher } from '../src/main/git/watch'
import { worktreeOf } from '../src/renderer/src/actions'
import { parseWorktrees } from '../src/shared/gitParse'
import type { RefList } from '../src/shared/types'
import { cleanup, git, repo, sleep } from './helpers/repo'

const spare = realpathSync(mkdtempSync(join(tmpdir(), 'tail-wt-')))
afterAll(() => {
  cleanup()
  rmSync(spare, { recursive: true, force: true })
})

const trees = async (r: string) => {
  const x = await readRefs(r)
  return x.ok ? x.value.worktrees : x.error
}

describe('git worktree list', () => {
  it('folders on a branch; bare and detached ones have none', () => {
    const out = ['worktree /w/bare', 'bare', '', 'worktree /w/a b', 'HEAD 1234', 'branch refs/heads/feature/a', 'locked usb', '', 'worktree /w/c', 'HEAD 1234', 'detached', '', ''].join('\n')
    expect(parseWorktrees(out)).toEqual([{ path: '/w/a b', branch: 'feature/a' }])
    expect(parseWorktrees('')).toEqual([])
  })

  it('names the others, never the folder itself — from either side; a deleted folder is left out', async () => {
    const r = realpathSync(repo())
    const main = git(r, 'branch', '--show-current').trim()
    expect(await trees(r)).toEqual([])
    const a = join(spare, 'shop a')
    const gone = join(spare, 'gone')
    git(r, 'worktree', 'add', '-q', '-b', 'feature/a', a)
    git(r, 'worktree', 'add', '-q', '-b', 'old', gone)
    git(r, 'worktree', 'add', '-q', '--detach', join(spare, 'loose'))
    rmSync(gone, { recursive: true })
    expect(await trees(r)).toEqual([{ path: a, branch: 'feature/a' }])
    expect(await trees(a)).toEqual([{ path: r, branch: main }])
  })
})

describe('worktreeOf', () => {
  const v = {
    refs: {
      head: { branch: 'main', hash: 'h', detached: false },
      remotes: ['origin'],
      refs: ['main', 'a', 'b'].map((name) => ({ kind: 'local', name, full: `refs/heads/${name}`, target: 'h' })),
      worktrees: [{ path: '/w/a', branch: 'a' }]
    } as unknown as RefList
  }
  it('a branch, or the remote twin of one, that is open in another folder', () => {
    expect(worktreeOf(v, { kind: 'local', name: 'a' })?.path).toBe('/w/a')
    expect(worktreeOf(v, { kind: 'remote', name: 'origin/a' })?.path).toBe('/w/a')
    expect(worktreeOf(v, { kind: 'local', name: 'b' })).toBeUndefined()
    expect(worktreeOf(v, { kind: 'local', name: 'main' })).toBeUndefined()
    expect(worktreeOf(v, { kind: 'tag', name: 'a' })).toBeUndefined()
    expect(worktreeOf({}, { kind: 'local', name: 'a' })).toBeUndefined()
  })
})

describe('the watcher', () => {
  it('a folder that comes, goes or switches; not what is done inside it', () => {
    const g = '/r/.git'
    expect(isInteresting(g, g, '/r/.git/worktrees/w/HEAD')).toBe(true)
    expect(isInteresting(g, g, '/r/.git/worktrees/w')).toBe(true)
    expect(isInteresting(g, g, '/r/.git/worktrees/w/index')).toBe(false)
    expect(isInteresting(g, g, '/r/.git/worktrees/w/logs/HEAD')).toBe(false)
    // Its own git dir, when the open folder is such a worktree.
    expect(isInteresting('/r/.git/worktrees/w', g, '/r/.git/worktrees/w/index')).toBe(true)
  })

  it('sees one added on a branch that was already there, and one removed', { timeout: 60_000 }, async () => {
    const r = realpathSync(repo())
    git(r, 'branch', 'b')
    let n = 0
    const w = new RepoWatcher(join(r, '.git'), join(r, '.git'), () => n++, { debounceMs: 300, settleMs: 100 })
    await w.start()
    const until = async (k: number) => {
      for (let i = 0; i < 200 && n < k; i++) await sleep(50)
      await sleep(1000)
      return n
    }
    git(r, 'worktree', 'add', '-q', join(spare, 'later'), 'b')
    const a = await until(1)
    expect(a).toBeGreaterThanOrEqual(1)
    git(r, 'worktree', 'remove', join(spare, 'later'))
    expect(await until(a + 1)).toBeGreaterThan(a)
    await w.close()
  })
})
