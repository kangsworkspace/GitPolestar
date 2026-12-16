// Opt-in benchmark on a big real history (plan: 「성능」). Not part of the normal run.
//   git -C <big repo> log --exclude=refs/stash --all --topo-order --decorate=full \
//     --format='%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1e' > /tmp/big.log
//   TAIL_BENCH_LOG=/tmp/big.log npx vitest run test/bench.test.ts
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { parseLog } from '../src/shared/gitParse'
import { layoutCommits, maxWidth, type LayoutState } from '../src/renderer/src/graph/layout'
import { checkInvariants } from './helpers/ascii'

const file = process.env.TAIL_BENCH_LOG

it.skipIf(!file)('big history: parse, layout in 500-commit pages, invariants', () => {
  const t0 = performance.now()
  const cs = parseLog(readFileSync(file!, 'utf8'))
  const t1 = performance.now()
  let state: LayoutState | undefined
  const pageMs: number[] = []
  const rows = []
  for (let i = 0; i < cs.length; i += 500) {
    const s = performance.now()
    const r = layoutCommits(cs.slice(i, i + 500), state)
    pageMs.push(performance.now() - s)
    state = r.state
    rows.push(...r.rows)
  }
  const first10k = pageMs.slice(0, 20).reduce((a, b) => a + b, 0)
  const all = pageMs.reduce((a, b) => a + b, 0)
  const report = {
    commits: cs.length,
    parseMs: Math.round(t1 - t0),
    first10kMs: +first10k.toFixed(1),
    allMs: Math.round(all),
    worstPageMs: +Math.max(...pageMs).toFixed(1),
    maxLanes: maxWidth(rows),
    maxLanesFirst500: maxWidth(rows.slice(0, 500))
  }
  console.log(JSON.stringify(report))
  expect(checkInvariants(rows, cs)).toEqual([])
}, 120_000)
