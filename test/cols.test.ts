import { describe, expect, it } from 'vitest'
import { colWidths, dragCol, laneOf, template } from '../src/renderer/src/cols'
import { graphWidth, isCut } from '../src/renderer/src/graph/render'
import { THEMES } from '../src/renderer/src/theme'

const base = { ref: 168, hash: 64 }

describe('가운데 칸 너비', () => {
  it('saved widths win over the theme, one by one', () => {
    expect(colWidths(base, undefined, 1000, 92)).toEqual(base)
    expect(colWidths(base, { hash: 90 }, 1000, 92)).toEqual({ ...base, hash: 90 })
    // put back with a double click: the key is there, empty
    expect(colWidths(base, { hash: undefined, ref: 200 }, 1000, 92)).toEqual({ ...base, ref: 200 })
  })
  it('widths of the columns that are gone (작성자 · 날짜, 0.1.3–0.1.4) do nothing', () => {
    const old = { ref: 200, author: 140, date: 90 }
    expect(colWidths(base, old, 1000, 92)).toEqual({ ...base, ref: 200 })
    expect(template(colWidths(base, old, 1000, 92), 60, false)).toBe('200px 60px minmax(var(--col-ref),1fr)')
  })
  it('a narrow list keeps room for the message: 이름표 gives way', () => {
    const w = colWidths(base, undefined, 400, 92)
    expect(w.ref).toBeLessThan(base.ref)
    expect(w.ref + 92 + base.ref).toBeLessThanOrEqual(400) // the message keeps base.ref
    expect(colWidths(base, undefined, 200, 92).ref).toBeGreaterThanOrEqual(80) // but not to nothing
  })
  it('a width the user chose is never overruled', () => {
    expect(colWidths(base, { ref: 200 }, 400, 92).ref).toBe(200)
  })
  it('every edge follows the pointer: left of the message a column grows to the right, after it to the left', () => {
    expect(dragCol('ref', 168, 30)).toBe(198)
    expect(dragCol('hash', 64, -30)).toBe(94)
  })
  it('stops at a width that still shows something, and before it eats the window', () => {
    for (const id of ['ref', 'hash'] as const) {
      const grow = id === 'ref' ? 1 : -1
      expect(dragCol(id, 100, -9999 * grow)).toBeGreaterThanOrEqual(28)
      expect(dragCol(id, 100, 9999 * grow)).toBeLessThanOrEqual(720)
    }
  })
  it('the message takes what is left', () => {
    expect(template(base, 60, false)).toBe('168px 60px minmax(var(--col-ref),1fr)')
    expect(template(base, 60, true).endsWith('1fr) 64px')).toBe(true)
  })
})

describe('작성자 원', () => {
  it('one person keeps one colour, by e-mail (a name can be written two ways)', () => {
    expect(laneOf({ author: 'mina', email: 'Mina@shop-web.test' }, 8)).toBe(laneOf({ author: 'Mina K', email: 'mina@shop-web.test' }, 8))
    expect(laneOf({ author: 'mina', email: '' }, 8)).toBe(laneOf({ author: 'mina', email: '' }, 8))
    const many = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((x) => laneOf({ author: x, email: `${x}@shop-web.test` }, 8)))
    expect(many.size).toBeGreaterThan(3)
  })
  it('a dot past the edge of the graph column counts as cut; one that fits does not', () => {
    for (const { g } of THEMES) {
      expect(isCut(g, graphWidth(g, 2), 0)).toBe(false)
      expect(isCut(g, graphWidth(g, 2), 1)).toBe(false)
      expect(isCut(g, graphWidth(g, 2), 2)).toBe(true)
    }
  })
})
