import { describe, expect, it } from 'vitest'
import { layoutCommits } from '../src/renderer/src/graph/layout'
import { colorVar, dotPrims, graphPad, graphWidth, rayPath, rowPrims, segment, starPath } from '../src/renderer/src/graph/render'
import type { GraphTokens } from '../src/renderer/src/theme/types'

const g: GraphTokens = { rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'round', dots: 'v2', headGap: 3.5 }

describe('graph render (pure)', () => {
  it('pads like the v2 mockup', () => {
    expect(graphPad(g)).toBe(14)
    expect(graphWidth(g, 1)).toBe(28)
    expect(graphWidth(g, 3)).toBe(60)
  })

  it('draws each edge style from tokens', () => {
    expect(segment(14, 0, 14, 30, 'pass', g)).toBe('M14 0V30')
    expect(segment(14, 15, 30, 30, 'out', g)).toBe('M14 15H24Q30 15 30 21V30')
    expect(segment(30, 0, 14, 15, 'in', g)).toBe('M30 0V9Q30 15 24 15H14')
    expect(segment(14, 15, 30, 30, 'out', { ...g, edge: 'curve' })).toBe('M14 15C14 22.5 30 22.5 30 30')
    expect(segment(14, 15, 30, 30, 'out', { ...g, edge: 'straight' })).toBe('M14 15L30 30')
  })

  it('clamps the corner radius to the available room', () => {
    expect(segment(14, 15, 18, 30, 'out', { ...g, radius: 20 })).toBe('M14 15H14Q18 15 18 19V30')
  })

  it('maps colour ids onto however many lane colours the skin has', () => {
    expect(colorVar(9, 8)).toBe('var(--l1)')
    expect(colorVar(9, 5)).toBe('var(--l4)')
    expect(colorVar(-1, 8)).toBe('var(--mute)')
  })

  it('v2 dots: commit filled, merge hollow, HEAD ring, WIP dashed', () => {
    const c = 'var(--l0)'
    expect(dotPrims(0, 0, { merge: false, head: false, wip: false }, c, g)).toEqual([{ kind: 'circle', cx: 0, cy: 0, r: 4.5, fill: c }])
    expect(dotPrims(0, 0, { merge: true, head: false, wip: false }, c, g)[0]).toMatchObject({ fill: 'var(--dot-bg)', stroke: c })
    const head = dotPrims(0, 0, { merge: false, head: true, wip: false }, c, g)
    expect(head[1]).toMatchObject({ r: 8, stroke: 'var(--acc)' })
    expect(dotPrims(0, 0, { merge: false, head: false, wip: true }, c, g)[0]).toMatchObject({ stroke: 'var(--mute)' })
    expect(dotPrims(0, 0, { merge: false, head: false, wip: false, stash: true }, c, g)[0].kind).toBe('rect')
  })

  it('v1 dots: commit ring, merge small filled', () => {
    const v1 = { ...g, dots: 'v1' as const }
    expect(dotPrims(0, 0, { merge: false, head: false, wip: false }, 'x', v1)[0]).toMatchObject({ r: 5.5, fill: 'var(--dot-bg)' })
    expect(dotPrims(0, 0, { merge: true, head: false, wip: false }, 'x', v1)[0]).toMatchObject({ r: 3.5, fill: 'x' })
  })

  it('별자리 marks: HEAD = polestar (light · rays · blue star, no ring, no accent), tag = star in the lane colour', () => {
    const c = 'var(--l0)'
    const m = { head: 'polestar', tag: 'star' } as const
    const head = dotPrims(0, 0, { merge: false, head: true, wip: false }, c, g, m)
    expect(head).toHaveLength(3)
    expect(head[0]).toMatchObject({ kind: 'circle', r: 14, fill: 'url(#pole-halo)' })
    expect(head[1]).toMatchObject({ kind: 'path', d: rayPath(0, 0, 7.6, 0.22, Math.PI / 4), fill: 'var(--pole-ray)' })
    expect(head[2]).toMatchObject({ kind: 'path', d: starPath(0, 0, 9.5, 0.25), fill: 'url(#pole-body)', stroke: 'var(--pole-rim)' })
    expect(JSON.stringify(head)).not.toContain('--acc')
    // HEAD wins over tag; WIP and stash keep their own shapes
    expect(dotPrims(0, 0, { merge: false, head: true, wip: false, tag: true }, c, g, m)).toEqual(head)
    expect(dotPrims(0, 0, { merge: false, head: false, wip: true }, c, g, m)[0]).toMatchObject({ stroke: 'var(--mute)' })
    const tag = dotPrims(0, 0, { merge: false, head: false, wip: false, tag: true }, c, g, m)
    expect(tag).toEqual([{ kind: 'path', d: starPath(0, 0, 7.2, 0.3), fill: c, stroke: 'var(--dot-bg)', sw: 1.5 }])
    const mergeTag = dotPrims(0, 0, { merge: true, head: false, wip: false, tag: true }, c, g, m)
    expect(mergeTag.map((x) => x.kind)).toEqual(['circle', 'path'])
    // the star stays inside its lane and row
    expect(7.2 * 2).toBeLessThan(g.lane)
    expect(9.5 * 2).toBeLessThan(g.rh)
    expect(14 * 2).toBeLessThan(g.rh) // the light too: the row cuts what leaves it
    expect(rayPath(0, 0, 10, 0.2, 0)).toBe('M0 -10L1.41 -1.41L10 0L1.41 1.41L0 10L-1.41 1.41L-10 0L-1.41 -1.41Z')
  })

  it('without marks (default) the shapes are the pre-brand ones', () => {
    const plain = dotPrims(0, 0, { merge: false, head: false, wip: false, tag: true }, 'x', g)
    expect(plain).toEqual([{ kind: 'circle', cx: 0, cy: 0, r: 4.5, fill: 'x' }])
  })

  it('starPath is a closed four-point star', () => {
    expect(starPath(10, 10, 5, 0.2)).toBe('M10 5Q11 9 15 10Q11 11 10 15Q9 11 5 10Q9 9 10 5Z')
  })

  it('a row produces one path per lane touched', () => {
    const { rows } = layoutCommits([
      { hash: 'm', parents: ['a', 'b'] },
      { hash: 'b', parents: ['a'] },
      { hash: 'a', parents: [] }
    ])
    const p = rowPrims(rows[0], { merge: true, head: true, wip: false }, g, 8)
    expect(p.paths).toHaveLength(2)
    expect(p.dots).toHaveLength(2)
    expect(rowPrims(rows[1], { merge: false, head: false, wip: false }, g, 8).paths).toHaveLength(3)
  })
})
