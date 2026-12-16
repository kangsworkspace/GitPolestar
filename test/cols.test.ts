import { describe, expect, it } from 'vitest'
import { colWidths, dragCol, faceOnly, laneOf, template } from '../src/renderer/src/cols'
import { graphWidth, isCut } from '../src/renderer/src/graph/render'
import { THEMES } from '../src/renderer/src/theme'

const base = { ref: 168, author: 92, date: 78, hash: 64 }

describe('가운데 칸 너비', () => {
  it('saved widths win over the theme, one by one', () => {
    expect(colWidths(base, undefined, 1000, 92)).toEqual(base)
    expect(colWidths(base, { author: 140 }, 1000, 92)).toEqual({ ...base, author: 140 })
    // put back with a double click: the key is there, empty
    expect(colWidths(base, { author: undefined, ref: 200 }, 1000, 92)).toEqual({ ...base, ref: 200 })
  })
  it('a narrow list keeps every column in sight: the author folds to the circle, 이름표 gives way', () => {
    const w = colWidths(base, undefined, 500, 92)
    expect(faceOnly(w.author)).toBe(true)
    expect(w.ref + 92 + base.ref + w.author + w.date).toBeLessThanOrEqual(500) // the message keeps base.ref
    expect(colWidths(base, undefined, 200, 92).ref).toBeGreaterThanOrEqual(80) // but not to nothing
  })
  it('a width the user chose is never overruled', () => {
    expect(colWidths(base, { author: 140, ref: 200 }, 500, 92)).toMatchObject({ author: 140, ref: 200 })
  })
  it('every edge follows the pointer: left of the message a column grows to the right, after it to the left', () => {
    expect(dragCol('ref', 168, 30)).toBe(198)
    expect(dragCol('author', 92, -30)).toBe(122)
    expect(dragCol('date', 78, 20)).toBe(58)
  })
  it('stops at a width that still shows something, and before it eats the window', () => {
    for (const id of ['ref', 'author', 'date', 'hash'] as const) {
      const grow = id === 'ref' ? 1 : -1
      expect(dragCol(id, 100, -9999 * grow)).toBeGreaterThanOrEqual(28)
      expect(dragCol(id, 100, 9999 * grow)).toBeLessThanOrEqual(480)
    }
    expect(faceOnly(dragCol('author', 92, 9999))).toBe(true)
  })
  it('the message takes what is left', () => {
    expect(template(base, 60, false)).toBe('168px 60px minmax(var(--col-ref),1fr) 92px 78px')
    expect(template(base, 60, true).endsWith(' 78px 64px')).toBe(true)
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
