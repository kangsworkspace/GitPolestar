// Stream paging (M2 deep scroll): one `git log` per repository, read page by page.
import { afterAll, describe, expect, it } from 'vitest'
import { LogReader } from '../src/main/git/logStream'
import { readLog } from '../src/main/git/repo'
import { cleanup, commit, git, repo, sleep, tmp } from './helpers/repo'

afterAll(cleanup)

/** A history with branches and merges: 3 × (branch, 4 commits, merge) + 10 on main. */
function history(): string {
  const r = repo()
  for (let b = 0; b < 3; b++) {
    git(r, 'switch', '-q', '-c', `feature/${b}`)
    for (let i = 0; i < 4; i++) commit(r, `f${b}.ts`, `feat ${b}.${i}`)
    git(r, 'switch', '-q', 'main')
    commit(r, 'main.ts', `main ${b}`)
    git(r, 'merge', '-q', '--no-ff', '-m', `merge ${b}`, `feature/${b}`)
  }
  for (let i = 0; i < 10; i++) commit(r, 'tail.ts', `tail ${i}`)
  return r
}

describe('LogReader', () => {
  const r = history()

  it('pages from one stream equal one big read, with one git process', async () => {
    const all = await readLog(r, 0, 1000)
    if (!all.ok) throw new Error(all.error)
    const total = all.value.commits.length
    expect(total).toBe(1 + 3 * 6 + 10)

    const lr = new LogReader()
    const got: string[] = []
    let skip = 0
    let end = false
    let pages = 0
    while (!end) {
      const p = await lr.page(r, skip, 4)
      if (!p.ok) throw new Error(p.error)
      got.push(...p.value.commits.map((c) => c.hash))
      skip += p.value.commits.length
      end = p.value.end
      pages++
    }
    expect(got).toEqual(all.value.commits.map((c) => c.hash))
    expect(pages).toBeGreaterThanOrEqual(Math.ceil(total / 4))
    expect(lr.spawned).toBe(1)
    expect(lr.isOpen(r)).toBe(false) // closed at the end
    // Decorations and subjects survive chunk boundaries.
    expect((await lr.page(r, 0, 1)).ok).toBe(true)
    lr.closeAll()
  })

  it('a request that does not continue the stream restarts it at that position (--skip)', async () => {
    const all = await readLog(r, 0, 1000)
    if (!all.ok) throw new Error()
    const lr = new LogReader()
    const a = await lr.page(r, 0, 5)
    const b = await lr.page(r, 5, 5) // continues
    expect(lr.spawned).toBe(1)
    const again = await lr.page(r, 0, 5) // reload → new stream
    const jump = await lr.page(r, 20, 5) // elsewhere → new stream with --skip 20
    expect(lr.spawned).toBe(3)
    if (!a.ok || !b.ok || !again.ok || !jump.ok) throw new Error()
    const h = all.value.commits.map((c) => c.hash)
    expect(a.value.commits.map((c) => c.hash)).toEqual(h.slice(0, 5))
    expect(b.value.commits.map((c) => c.hash)).toEqual(h.slice(5, 10))
    expect(again.value.commits.map((c) => c.hash)).toEqual(h.slice(0, 5))
    expect(jump.value.commits.map((c) => c.hash)).toEqual(h.slice(20, 25))
    lr.closeAll()
    expect(lr.isOpen(r)).toBe(false)
  })

  it('concurrent page requests are served in order', async () => {
    const lr = new LogReader()
    const [p1, p2, p3] = await Promise.all([lr.page(r, 0, 3), lr.page(r, 3, 3), lr.page(r, 6, 3)])
    const all = await readLog(r, 0, 9)
    if (!p1.ok || !p2.ok || !p3.ok || !all.ok) throw new Error()
    expect([...p1.value.commits, ...p2.value.commits, ...p3.value.commits].map((c) => c.hash)).toEqual(all.value.commits.map((c) => c.hash))
    expect(lr.spawned).toBe(1)
    lr.closeAll()
  })

  it('an idle stream is closed; the next page reopens it where it was', async () => {
    const lr = new LogReader({ idleMs: 100 })
    const a = await lr.page(r, 0, 3)
    expect(lr.isOpen(r)).toBe(true)
    await sleep(250)
    expect(lr.isOpen(r)).toBe(false)
    const b = await lr.page(r, 3, 3)
    const all = await readLog(r, 0, 6)
    if (!a.ok || !b.ok || !all.ok) throw new Error()
    expect([...a.value.commits, ...b.value.commits].map((c) => c.hash)).toEqual(all.value.commits.map((c) => c.hash))
    expect(lr.spawned).toBe(2)
    lr.closeAll()
  })

  it('empty repository and non-repository', async () => {
    const lr = new LogReader()
    const empty = tmp()
    git(empty, 'init', '-q', '-b', 'main')
    expect(await lr.page(empty, 0, 500)).toEqual({ ok: true, value: { commits: [], end: true } })
    const notRepo = await lr.page(tmp(), 0, 500)
    expect(notRepo.ok).toBe(false)
    lr.closeAll()
  })

  it('a page bigger than the history ends right away', async () => {
    const lr = new LogReader()
    const p = await lr.page(r, 0, 500)
    expect(p.ok && p.value.end).toBe(true)
    expect(p.ok && p.value.commits.length).toBe(29)
    lr.closeAll()
  })
})
