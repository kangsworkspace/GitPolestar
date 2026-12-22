import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addDust, dustMs, SPECKS, specksFor, type DustRow } from '../src/renderer/src/dust'

// 별가루 (12-22, 「소개 페이지처럼 화려하게」): the row trembles, is wiped away, and leaves as stars — every way, not only up.

const row = (path: string): DustRow => ({ letter: 'M', path, x: 0, y: 0, w: 200, h: 26, pad: 8 })

describe('별가루', () => {
  it('stars leave along the whole row, up and down, left and right', () => {
    expect(Math.min(...SPECKS.map((s) => s.left))).toBeLessThan(8)
    expect(Math.max(...SPECKS.map((s) => s.left))).toBeGreaterThan(88)
    for (const k of ['dx', 'dy'] as const) {
      expect(Math.min(...SPECKS.map((s) => s[k]))).toBeLessThan(-1.8)
      expect(Math.max(...SPECKS.map((s) => s[k]))).toBeGreaterThan(1.8)
    }
    // Sizes differ: some are stars, some are dust.
    expect(Math.max(...SPECKS.map((s) => s.size)) / Math.min(...SPECKS.map((s) => s.size))).toBeGreaterThan(2)
  })

  it('a star leaves when the wipe reaches it', () => {
    const by = [...SPECKS].sort((a, b) => a.left - b.left)
    expect(by.at(-1)!.delay).toBeGreaterThan(by[0]!.delay)
    for (let i = 1; i < by.length; i++) expect(by[i]!.delay).toBeGreaterThanOrEqual(by[i - 1]!.delay)
  })

  it('many rows at once: fewer stars each, so the whole stays light', () => {
    expect(specksFor(1)).toHaveLength(SPECKS.length)
    for (let n = 1; n <= 12; n++) expect(n * specksFor(n).length).toBeLessThanOrEqual(130)
  })

  it('files and new files are two git commands: the second leaves the first rows flying', () => {
    const first = addDust(undefined, [row('a.ts')], 1000)
    const both = addDust(first, [row('new.ts')], 1200)
    expect(both.rows.map((r) => [r.path, r.at])).toEqual([['a.ts', 1000], ['new.ts', 1200]])
    // Those that have finished are let go.
    expect(addDust(both, [row('b.ts')], 1200 + dustMs(1)).rows.map((r) => r.path)).toEqual(['b.ts'])
  })

  it('trembles, then is wiped, then flies — and only with motion on', () => {
    const css = readFileSync('src/renderer/src/motion.css', 'utf8')
    expect(css).toMatch(/html\[data-motion='on'\] \.dust \.was \{ animation: dust-shake [^,]+, dust-was /)
    expect(css).toMatch(/html\[data-motion='on'\] \.dust \.sp \{ animation: dust-fly /)
  })
})
