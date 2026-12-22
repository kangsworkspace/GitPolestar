// .git watcher: changes from outside reload once (debounced); the app's own writes don't
// trigger a second reload.
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Hub } from '../src/main/git/hub'
import { isInteresting, RepoWatcher } from '../src/main/git/watch'
import { cleanup, commit, git, repo, sleep, write } from './helpers/repo'

afterAll(cleanup)

// Under load (the whole suite, a build in the background) fs events arrive late and git's own
// steps spread out. M2b saw one time-out here; M4b saw the counts drift: a slow burst outlived
// maxWait (2 s) and fired twice, and late events of the app's own write landed after the settle
// window (600 ms) as an 「external」. The *rules* under test don't depend on those numbers, so the
// test gives them room: debounce 500 ms, maxWait 8 s (one burst = one fire), settle 2 s.
const OPTS = { debounceMs: 500, settleMs: 2000, maxWaitMs: 8000 }

/** Wait until `n()` reaches k (up to 10 s), then long enough that a late second fire would show. */
async function settles(n: () => number, k: number): Promise<number> {
  for (let t = 0; t < 200 && n() < k; t++) await sleep(50)
  await sleep(OPTS.debounceMs + 700)
  return n()
}

/** Wait until no fs event has come for longer than the debounce (up to 10 s); then the count so far. */
async function quiet(events: () => number, n: () => number): Promise<number> {
  for (let t = 0, seen = -1; t < 8 && seen !== events(); t++) {
    seen = events()
    await sleep(OPTS.debounceMs + 700)
  }
  return n()
}

describe('isInteresting', () => {
  it('HEAD · index · packed-refs · refs/** yes; locks, objects, logs no', () => {
    const g = '/r/.git'
    expect(isInteresting(g, g, '/r/.git/HEAD')).toBe(true)
    expect(isInteresting(g, g, '/r/.git/index')).toBe(true)
    expect(isInteresting(g, g, '/r/.git/packed-refs')).toBe(true)
    expect(isInteresting(g, g, '/r/.git/refs/heads/feature/a')).toBe(true)
    expect(isInteresting(g, g, '/r/.git/refs/stash')).toBe(true)
    expect(isInteresting(g, g, '/r/.git/index.lock')).toBe(false)
    expect(isInteresting(g, g, '/r/.git/refs/heads/main.lock')).toBe(false)
    expect(isInteresting(g, g, '/r/.git/objects/ab/cdef')).toBe(false)
    expect(isInteresting(g, g, '/r/.git/logs/HEAD')).toBe(false)
    expect(isInteresting(g, g, '/r/.git/COMMIT_EDITMSG')).toBe(false)
    // Linked worktree: HEAD/index in its own git dir, refs in the common dir.
    expect(isInteresting('/r/.git/worktrees/w', '/r/.git', '/r/.git/worktrees/w/HEAD')).toBe(true)
    expect(isInteresting('/r/.git/worktrees/w', '/r/.git', '/r/.git/refs/heads/x')).toBe(true)
  })
})

describe('RepoWatcher', () => {
  it('one commit in a terminal → one change; a burst of commits → still one', { timeout: 60_000 }, async () => {
    const r = repo()
    let n = 0
    const w = new RepoWatcher(join(r, '.git'), join(r, '.git'), () => n++, OPTS)
    await w.start()
    commit(r, 'a.ts', 'terminal commit')
    expect(await settles(() => n, 1)).toBe(1)
    for (let i = 0; i < 5; i++) commit(r, 'b.ts', `burst ${i}`)
    git(r, 'branch', 'feature/x')
    git(r, 'tag', 'v1')
    expect(await settles(() => n, 2)).toBe(2)
    expect(w.stats.events).toBeGreaterThan(5) // many fs events, two reloads
    await w.close()
  })

  it('switching branches, stash and pack-refs are seen', { timeout: 60_000 }, async () => {
    // What matters here is that each is *seen*; a slow machine may split one git command's
    // writes into two fires, which is harmless (one more reload). So: at least one more each time.
    const r = repo()
    git(r, 'branch', 'other')
    let n = 0
    const w = new RepoWatcher(join(r, '.git'), join(r, '.git'), () => n++, OPTS)
    await w.start()
    git(r, 'switch', '-q', 'other')
    const a = await settles(() => n, 1)
    expect(a).toBeGreaterThanOrEqual(1)
    write(r, 'README.md', 'x\n')
    git(r, 'stash', 'push', '-q')
    const b = await settles(() => n, a + 1)
    expect(b).toBeGreaterThan(a)
    git(r, 'pack-refs', '--all')
    expect(await settles(() => n, b + 1)).toBeGreaterThan(b)
    await w.close()
  })

  it('working-tree edits alone do not fire (the window looks at them itself: follow.test.ts)', async () => {
    const r = repo()
    let n = 0
    const w = new RepoWatcher(join(r, '.git'), join(r, '.git'), () => n++, OPTS)
    await w.start()
    // repo()'s own commits can still be arriving on a slow machine (CI, 0.1.4): count from the quiet after.
    const before = await quiet(() => w.stats.events, () => n)
    write(r, 'README.md', 'edited\n')
    write(r, 'new.ts', 'x\n')
    await sleep(OPTS.debounceMs + 700) // longer than the debounce, or a fire would go unseen
    expect(n).toBe(before)
    await w.close()
  })
})

describe('Hub: own writes reload exactly once', () => {
  it('stage + commit from the app → two 「self」, zero 「external」; then a terminal commit → one 「external」', { timeout: 60_000 }, async () => {
    const r = repo()
    const changed: string[] = []
    const hub = new Hub({ changed: (_root, why) => changed.push(why), state: () => undefined }, undefined, { watch: OPTS })
    await hub.open(r)
    write(r, 'a.ts', '1')
    await hub.write(r, { kind: 'stage-all' })
    await hub.write(r, { kind: 'commit', message: 'from the app', amend: false })
    await hub.write(r, { kind: 'branch-create', name: 'feature/app' })
    await sleep(OPTS.debounceMs + 700)
    expect(changed).toEqual(['self', 'self', 'self'])
    const stats = hub.watcherStats(r)!
    expect(stats.fired).toBe(0)
    expect(stats.dropped).toBeGreaterThan(0)

    // Past the settle window of the app's last write, a terminal commit is 「external」.
    await sleep(OPTS.settleMs)
    commit(r, 'b.ts', 'from a terminal')
    await settles(() => changed.length, 4)
    expect(changed).toEqual(['self', 'self', 'self', 'external'])
    await hub.closeAll()
  })
})
