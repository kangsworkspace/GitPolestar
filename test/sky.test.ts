// 움직임 여섯 (12-16): which commits light up, where the polestar flies, what a button would change,
// and which file rows cross between the lists.
import { describe, expect, it } from 'vitest'
import { arrivals, flightPath, foresee, joinLine, type ForeseeView } from '../src/renderer/src/sky'
import { crossings } from '../src/renderer/src/slide'
import type { BranchRef, Commit, RefList } from '../src/shared/types'

const c = (hash: string, ...parents: string[]): Commit => ({ hash, parents, author: 'mina', email: '', time: 1, refs: [], subject: hash })
const ref = (kind: 'local' | 'remote', name: string, target: string, more: Partial<BranchRef> = {}): BranchRef => ({
  full: `refs/${kind === 'local' ? 'heads' : 'remotes'}/${name}`,
  name,
  kind,
  target,
  ...more
})
const index = (...h: string[]) => new Map(h.map((x, i) => [x, i]))

describe('arrivals — commits a fetch just brought', () => {
  const refs = (...r: BranchRef[]): RefList => ({ head: { detached: false, branch: 'main', hash: 'a' }, refs: r })

  it('new and on a remote branch: the oldest first', () => {
    const got = arrivals([c('d', 'b'), c('b', 'a'), c('a')], index('a'), refs(ref('local', 'main', 'a'), ref('remote', 'origin/main', 'd')))
    expect([...got]).toEqual([['d', 1], ['b', 0]])
  })

  it('not: a commit made here, the first read, a commit that was already there', () => {
    const own = [c('b', 'a'), c('a')]
    expect(arrivals(own, index('a'), refs(ref('local', 'main', 'b'), ref('remote', 'origin/main', 'a'))).size).toBe(0)
    expect(arrivals(own, index(), refs(ref('remote', 'origin/main', 'b'))).size).toBe(0)
    expect(arrivals(own, index('a', 'b'), refs(ref('remote', 'origin/main', 'b'))).size).toBe(0)
  })

  it('a merge brings both sides; a long list lights in twelve steps', () => {
    expect([...arrivals([c('m', 'a', 'x'), c('x', 'a'), c('a')], index('a'), refs(ref('remote', 'origin/main', 'm'))).keys()]).toEqual(['m', 'x'])
    const many = Array.from({ length: 30 }, (_, i) => c(`n${i}`, i === 29 ? 'a' : `n${i + 1}`))
    const got = arrivals([...many, c('a')], index('a'), refs(ref('remote', 'origin/main', 'n0')))
    expect([got.size, got.get('n0'), got.get('n11'), got.get('n29')]).toEqual([30, 11, 0, 0])
  })
})

describe('flightPath — the polestar', () => {
  const view = { top: 100, height: 400, row: 30, lane: 16 }
  it('an arc from row to row, bending to the right of both', () => {
    expect(flightPath({ x: 14, y: 130 }, { x: 30, y: 250 }, view)).toBe('M14 130Q70 190 30 250')
  })
  it('an end that is scrolled away is cut to the edge; both away on one side = nothing', () => {
    expect(flightPath({ x: 14, y: 5000 }, { x: 14, y: 250 }, view)).toMatch(/^M14 530Q/)
    expect(flightPath({ x: 14, y: 5000 }, { x: 14, y: 9000 }, view)).toBeNull()
    expect(flightPath({ x: 14, y: 250 }, { x: 14, y: 250 }, view)).toBeNull()
  })
})

describe('foresee — what the graph would look like', () => {
  const view = (o: { track?: string; up?: string; upstream?: string | null; branch?: string; summary?: string; wip?: boolean }): ForeseeView => {
    const upstream = o.upstream === null ? undefined : (o.upstream ?? 'origin/main')
    return {
      refs: {
        head: { detached: o.branch === '', branch: o.branch === '' ? undefined : 'main', hash: 'h' },
        remotes: ['origin'],
        refs: [ref('local', 'main', 'h', { upstream, upstreamRemote: upstream && 'origin', track: o.track }), ...(upstream ? [ref('remote', 'origin/main', o.up ?? 'h')] : [])]
      },
      status: { files: [{ path: 'a', x: 'M', y: '.', kind: 'changed' }, { path: 'b', x: '.', y: 'M', kind: 'changed' }] } as never,
      wip: o.wip ?? true,
      index: index('WIP', 'n', 'h', 'o'),
      draft: { summary: o.summary ?? '' }
    }
  }

  it('commit: the label and the star leave HEAD for the top row, what is not staged stays', () => {
    expect(foresee(view({ summary: ' fix: cart ' }), 'commit')).toEqual({
      row: 'WIP',
      star: true,
      chip: { name: 'main', kind: 'head' },
      text: 'fix: cart',
      rest: 1,
      from: { row: 'h', chip: 'refs/heads/main', star: true }
    })
    expect(foresee(view({}), 'commit')).toBeNull()
    expect(foresee(view({ summary: 'x' }), 'amend')).toEqual({ row: 'h', star: false, text: 'x' })
    expect(foresee(view({ summary: 'x', branch: '' }), 'commit')?.chip?.name).toBe('HEAD')
  })

  it('push: the remote label comes up to HEAD — not when it would be refused or is there', () => {
    expect(foresee(view({ track: '[ahead 2]', up: 'o' }), 'push')).toEqual({
      row: 'h',
      star: false,
      chip: { name: 'origin/main', kind: 'remote' },
      from: { row: 'o', chip: 'refs/remotes/origin/main', star: false }
    })
    expect(foresee(view({ upstream: null }), 'push')).toMatchObject({ row: 'h', chip: { name: 'origin/main' } })
    expect(foresee(view({ track: '[ahead 1, behind 1]', up: 'o' }), 'push')).toBeNull()
    expect(foresee(view({}), 'push')).toBeNull()
  })

  it('pull: HEAD goes to what was fetched — not with own commits (--ff-only), not when nothing is known', () => {
    expect(foresee(view({ track: '[behind 1]', up: 'n' }), 'pull')).toMatchObject({ row: 'n', star: true, chip: { name: 'main' }, from: { row: 'h' } })
    expect(foresee(view({ track: '[ahead 1, behind 1]', up: 'n' }), 'pull')).toBeNull()
    expect(foresee(view({ track: '[behind 900]', up: 'not-loaded' }), 'pull')).toBeNull()
    expect(foresee(view({}), 'pull')).toBeNull()
    expect(foresee(view({ track: '[behind 1]', up: 'n' }), null)).toBeNull()
  })
})

describe('joinLine — the line between two branch tips', () => {
  const at = { lane: 16, trim: [8, 8] as [number, number] }
  it('starts and ends just outside the two stars', () => {
    const l = joinLine({ x: 20, y: 15 }, { x: 220, y: 15 }, at)!
    expect(l.d).toBe('M28 15Q120 15 212 15')
  })
  it('one tip above the other: it bows out of the lane instead of hiding on it', () => {
    const l = joinLine({ x: 20, y: 15 }, { x: 20, y: 315 }, at)!
    const xs = l.stars.map((p) => p.x)
    expect(Math.max(...xs)).toBeGreaterThan(20 + 16 / 2)
  })
  it('the longer the line the more small stars on it, up to five; all between its ends', () => {
    const n = (len: number) => joinLine({ x: 0, y: 0 }, { x: len, y: 0 }, at)?.stars.length
    expect([n(40), n(120), n(900), n(4000)]).toEqual([0, 2, 5, 5])
    for (const p of joinLine({ x: 0, y: 0 }, { x: 900, y: 0 }, at)!.stars) expect(p.x > 8 && p.x < 892).toBe(true)
  })
  it('too close to draw: nothing', () => {
    expect(joinLine({ x: 0, y: 0 }, { x: 10, y: 0 }, at)).toBeNull()
  })
})

describe('crossings — stage · unstage', () => {
  it('a row that is new in one list and was in the other', () => {
    expect([...crossings(['u:a', 'u:b'], ['u:b', 's:a'])]).toEqual([['s:a', 'u:a']])
    expect([...crossings(['s:a'], ['u:a'])]).toEqual([['u:a', 's:a']])
    expect([...crossings(['u:a'], ['u:a', 's:a'])]).toEqual([['s:a', 'u:a']])
  })
  it('a new file, a file that went away, the same lists: none', () => {
    expect(crossings(['u:a'], ['u:a', 'u:c']).size + crossings(['u:a', 's:b'], ['u:a']).size + crossings(['u:a'], ['u:a']).size).toBe(0)
  })
})
