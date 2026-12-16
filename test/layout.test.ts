import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseLog } from '../src/shared/gitParse'
import { initialState, layoutCommits, passEdges, type LayoutInput } from '../src/renderer/src/graph/layout'
import { ascii, checkInvariants } from './helpers/ascii'

const fixture = (name: string) => parseLog(readFileSync(join(__dirname, 'fixtures', `${name}.log`), 'utf8'))
const FIXTURES = ['shop-web', 'octopus', 'orphans', 'fanout']

describe('layout — fixtures from real git (scripts/make-fixtures.sh)', () => {
  for (const name of FIXTURES) {
    it(`${name}: snapshot`, async () => {
      const commits = fixture(name)
      const { rows } = layoutCommits(commits)
      await expect(ascii(rows, commits) + '\n').toMatchFileSnapshot(`__snapshots__/layout-${name}.txt`)
    })
    it(`${name}: invariants`, () => {
      const commits = fixture(name)
      expect(checkInvariants(layoutCommits(commits).rows, commits)).toEqual([])
    })
    it(`${name}: paging gives the same rows (resumable state)`, () => {
      const commits = fixture(name)
      const whole = layoutCommits(commits).rows
      for (let cut = 1; cut < commits.length; cut++) {
        const a = layoutCommits(commits.slice(0, cut))
        const b = layoutCommits(commits.slice(cut), a.state)
        expect([...a.rows, ...b.rows]).toEqual(whole)
      }
    })
  }

  it('octopus: the four-parent merge opens one lane per extra parent', () => {
    const commits = fixture('octopus')
    const rows = layoutCommits(commits).rows
    const i = commits.findIndex((c) => c.parents.length === 4)
    expect(rows[i].outs).toHaveLength(4)
    expect(new Set(rows[i].outs.map((o) => o.lane)).size).toBe(4)
  })

  it('orphans: every root frees its lane', () => {
    const commits = fixture('orphans')
    const { rows, state } = layoutCommits(commits)
    commits.forEach((c, i) => {
      if (c.parents.length === 0) expect(rows[i].outs).toEqual([])
    })
    expect(state.lanes).toEqual([])
  })
})

describe('layout — synthetic edge cases', () => {
  const L = (hash: string, ...parents: string[]): LayoutInput => ({ hash, parents })

  it('same parent listed twice gives one edge', () => {
    const cs = [L('m', 'a', 'a'), L('a')]
    const { rows } = layoutCommits(cs)
    expect(rows[0].outs).toHaveLength(1)
    expect(checkInvariants(rows, cs)).toEqual([])
  })

  it('several lanes waiting for the same commit all join it', () => {
    const cs = [L('x', 'base'), L('y', 'base'), L('z', 'base'), L('base')]
    const { rows } = layoutCommits(cs)
    expect(rows[3].ins.map((e) => e.lane)).toEqual([0, 1, 2])
    expect(rows[3].col).toBe(0)
  })

  it('a merge whose second parent is already awaited joins that lane instead of opening one', () => {
    const cs = [L('tip', 'p'), L('m', 'q', 'p'), L('q', 'p'), L('p')]
    const { rows } = layoutCommits(cs)
    expect(rows[1].outs.map((o) => o.lane)).toEqual([1, 0])
    expect(checkInvariants(rows, cs)).toEqual([])
  })

  it('parents outside the loaded page keep their lanes open', () => {
    const { rows, state } = layoutCommits([L('a', 'zzz'), L('b', 'yyy')])
    expect(passEdges(rows[1]).map((e) => e.lane)).toEqual([0])
    expect(state.lanes).toEqual(['zzz', 'yyy'])
  })

  it('WIP row is muted but HEAD keeps a real colour', () => {
    const { rows } = layoutCommits([{ hash: 'WIP', parents: ['h'], wip: true }, L('h', 'g'), L('g')])
    expect(rows[0].color).toBe(-1)
    expect(rows[0].outs[0].color).toBe(-1)
    expect(rows[1].color).toBeGreaterThanOrEqual(0)
    expect(rows[2].color).toBe(rows[1].color)
  })

  it('a branch keeps its colour down its lane; a new branch gets a new colour', () => {
    const cs = [L('m', 'a', 'f'), L('f', 'a'), L('a', 'r'), L('r')]
    const { rows } = layoutCommits(cs)
    expect(rows[2].color).toBe(rows[0].color) // main line
    expect(rows[1].color).not.toBe(rows[0].color) // feature
  })

  it('freed trailing lanes are dropped so the graph narrows', () => {
    const { state } = layoutCommits([L('m', 'a', 'b'), L('b', 'a'), L('a')])
    expect(state.lanes).toEqual([])
    expect(initialState().lanes).toEqual([])
  })

  it('10 000 commits lay out fast (plan target: 50 ms)', () => {
    // A busy synthetic history: a main line with a short branch merged every 7 commits.
    const cs: LayoutInput[] = []
    let n = 0
    const id = () => `c${n++}`
    let next = id()
    while (cs.length < 10_000) {
      const cur = next
      next = id()
      if (cs.length % 7 === 0) {
        const side = id()
        cs.push(L(cur, next, side), L(side, next))
      } else cs.push(L(cur, next))
    }
    cs.push(L(next))
    const t0 = performance.now()
    const { rows } = layoutCommits(cs)
    const ms = performance.now() - t0
    console.log(`layout 10k: ${ms.toFixed(1)} ms`)
    expect(rows).toHaveLength(cs.length)
    expect(ms).toBeLessThan(250) // CI headroom; the plan's 50 ms target is reported above
  })
})
