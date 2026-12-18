// Display rows: WIP on top, stash rows above their base commit, ancestors for hover dimming.
import { describe, expect, it } from 'vitest'
import { parseStashList } from '../src/shared/gitParse'
import type { Commit, StashEntry } from '../src/shared/types'
import { ancestorMask, compose, insertStashes, shownStashes, toInput } from '../src/renderer/src/rows'
import { layoutCommits } from '../src/renderer/src/graph/layout'
import { checkInvariants } from './helpers/ascii'

const C = (hash: string, ...parents: string[]): Commit => ({ hash, parents, author: 'mina', email: '', time: 1, refs: [], subject: hash })
const S = (hash: string, base: string, n: number): StashEntry => ({ hash, base, ref: `stash@{${n}}`, time: 2, message: `stash ${n}`, raw: `On main: stash ${n}` })

// main: e ← d ← c (merge of b and a) …   feature: b ← a
const commits = [C('e', 'd'), C('d', 'c'), C('c', 'b', 'x'), C('x', 'a'), C('b', 'a'), C('a')]

describe('stash rows', () => {
  it('parses git stash list', () => {
    const out = [
      ['s1', 'base1 idx1 untracked1', 'stash@{0}', '1700000000', 'On main: 환불 계산 실험'].join('\x1f') + '\x1e',
      ['s2', 'base2 idx2', 'stash@{1}', '1700000001', 'WIP on feature/a: 1234567 feat: a'].join('\x1f') + '\x1e',
      ['s3', 'base3 idx3', 'stash@{2}', '1700000002', 'On (no branch): detached'].join('\x1f') + '\x1e'
    ].join('\n')
    expect(parseStashList(out)).toEqual([
      { hash: 's1', base: 'base1', ref: 'stash@{0}', time: 1700000000, message: '환불 계산 실험', branch: 'main', raw: 'On main: 환불 계산 실험' },
      { hash: 's2', base: 'base2', ref: 'stash@{1}', time: 1700000001, message: '1234567 feat: a', branch: 'feature/a', raw: 'WIP on feature/a: 1234567 feat: a' },
      { hash: 's3', base: 'base3', ref: 'stash@{2}', time: 1700000002, message: 'detached', branch: undefined, raw: 'On (no branch): detached' }
    ])
    expect(parseStashList('')).toEqual([])
  })

  it('go right above their base, once, even across pages', () => {
    const placed = new Set<string>()
    const stashes = [S('s0', 'd', 0), S('s1', 'a', 1), S('s2', 'gone', 2)]
    const page1 = insertStashes(commits.slice(0, 3), stashes, placed)
    expect(page1.map((c) => c.hash)).toEqual(['e', 's0', 'd', 'c'])
    const page2 = insertStashes(commits.slice(3), stashes, placed)
    expect(page2.map((c) => c.hash)).toEqual(['x', 'b', 's1', 'a'])
    expect(insertStashes(commits, stashes, placed).map((c) => c.hash)).toEqual(commits.map((c) => c.hash))
    expect(page1[1]).toMatchObject({ stash: 'stash@{0}', parents: ['d'], subject: 'stash 0' })
  })

  it('one whose commit no branch has any more stands alone, by date, once the whole history is read', () => {
    const old = commits.map((c, i) => ({ ...c, time: 100 - i * 10 }))
    const lost = [{ ...S('s0', 'amended', 0), time: 75 }, { ...S('s1', 'gone', 1), time: 5 }]
    expect(insertStashes(old, lost, new Set()).some((c) => c.stash)).toBe(false)
    const list = insertStashes(old, lost, new Set(), true)
    expect(list.map((c) => c.hash)).toEqual(['e', 'd', 'c', 's0', 'x', 'b', 'a', 's1'])
    expect(list.filter((c) => c.stash).map((c) => c.parents)).toEqual([[], []])
    const inputs = list.map((c) => toInput(c, false))
    expect(checkInvariants(layoutCommits(inputs).rows, inputs)).toEqual([])
  })

  it('hidden ones are left out', () => {
    const all = [S('s0', 'd', 0), S('s1', 'a', 1)]
    expect(shownStashes(all, ['s0']).map((s) => s.hash)).toEqual(['s1'])
    expect(shownStashes(all, undefined)).toHaveLength(2)
    expect(shownStashes(undefined, ['s0'])).toEqual([])
  })

  it('compose: WIP first; layout of WIP + stash rows keeps every invariant', () => {
    const status = { files: [{ x: '.', y: 'M', path: 'a.ts', kind: 'changed' as const }] }
    const c = compose(commits, [S('s0', 'e', 0), S('s1', 'b', 1)], status, 'e')
    expect(c.wip).toBe(true)
    expect(c.list.map((x) => x.hash)).toEqual(['WIP', 's0', 'e', 'd', 'c', 'x', 's1', 'b', 'a'])
    const inputs = c.list.map((x, i) => toInput(x, i === 0))
    expect(inputs.filter((i) => i.wip).map((i) => i.hash)).toEqual(['WIP', 's0', 's1'])
    const { rows } = layoutCommits(inputs)
    expect(checkInvariants(rows, inputs)).toEqual([])
    // Stash dots are muted; the base commit keeps a real colour.
    expect(rows[1].color).toBe(-1)
    expect(rows[2].color).toBeGreaterThanOrEqual(0)
    const clean = compose(commits, [], { files: [{ x: '!', y: '!', path: 'dist', kind: 'ignored' }] }, 'e')
    expect(clean.wip).toBe(false)
  })
})

describe('ancestorMask (hovering a label dims the rest)', () => {
  it('follows every parent within the loaded rows', () => {
    const list = compose(commits, [S('s0', 'd', 0)], undefined, 'e').list
    const index = new Map(list.map((c, i) => [c.hash, i]))
    const names = (m: Uint8Array) => list.filter((_, i) => m[i]).map((c) => c.hash)
    expect(names(ancestorMask(list, index, 'c'))).toEqual(['c', 'x', 'b', 'a'])
    expect(names(ancestorMask(list, index, 'b'))).toEqual(['b', 'a'])
    expect(names(ancestorMask(list, index, 'e'))).toEqual(['e', 'd', 'c', 'x', 'b', 'a']) // not the stash
    expect(names(ancestorMask(list, index, 'nope'))).toEqual([])
  })
})
