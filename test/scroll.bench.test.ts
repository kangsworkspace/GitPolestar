// Opt-in: deep-scroll cost on a big real history (M2 「깊은 스크롤 비용」). Not part of the normal run.
//   git clone --filter=tree:0 --no-checkout https://github.com/git/git.git /tmp/…/gitgit
//   TAIL_BENCH_REPO=/tmp/…/gitgit npx vitest run test/scroll.bench.test.ts
// Compares M1 (`git log -n 500 --skip N` per page) with M2 (one stream, paused per page).
import { expect, it } from 'vitest'
import { LogReader } from '../src/main/git/logStream'
import { readLog } from '../src/main/git/repo'

const repo = process.env.TAIL_BENCH_REPO
const PAGES = Number(process.env.TAIL_BENCH_PAGES ?? 20)
const PAGE = 500

const stats = (ms: number[]) => ({
  first: Math.round(ms[0]),
  restAvg: Math.round(ms.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, ms.length - 1)),
  restMax: Math.round(Math.max(...ms.slice(1))),
  total: Math.round(ms.reduce((a, b) => a + b, 0))
})

it.skipIf(!repo)(
  'per-page cost: --skip pages vs one stream',
  async () => {
    const old: number[] = []
    const oldHashes: string[] = []
    for (let p = 0; p < PAGES; p++) {
      const t = performance.now()
      const r = await readLog(repo!, p * PAGE, PAGE)
      old.push(performance.now() - t)
      if (!r.ok) throw new Error(r.error)
      oldHashes.push(...r.value.commits.map((c) => c.hash))
    }

    const lr = new LogReader()
    const neu: number[] = []
    const newHashes: string[] = []
    for (let p = 0; p < PAGES; p++) {
      const t = performance.now()
      const r = await lr.page(repo!, p * PAGE, PAGE)
      neu.push(performance.now() - t)
      if (!r.ok) throw new Error(r.error)
      newHashes.push(...r.value.commits.map((c) => c.hash))
    }

    // A reload that keeps the scroll depth: one stream read of everything loaded so far.
    const t = performance.now()
    const all = await lr.page(repo!, 0, PAGES * PAGE)
    const reloadMs = Math.round(performance.now() - t)
    lr.closeAll()

    console.log(
      JSON.stringify({
        pages: PAGES,
        commits: PAGES * PAGE,
        skipPages: stats(old),
        stream: stats(neu),
        spawned: lr.spawned,
        reloadAllMs: reloadMs
      })
    )
    expect(newHashes).toEqual(oldHashes)
    expect(all.ok && all.value.commits.length).toBe(oldHashes.length)
  },
  600_000
)
