import { describe, expect, it } from 'vitest'
import { ICONS } from '../src/renderer/src/components/Icon'

// x · + · − are one four-pointed star (별자리): + upright, x the same star turned 45°, − its two side
// points. Long thin points keep + and x readable at the small size; a fat star turned 45° is a box.

type P = { r: number; deg: number }

/** The corners of a closed M…L…Z path, as distance and direction from the centre of the 24 grid. */
function corners(svg: string): P[] {
  const d = svg.match(/ d="(M[^"]*Z)"/)?.[1] ?? ''
  return d
    .slice(1, -1)
    .split('L')
    .map((p) => p.trim().split(/[ ,]+/).map(Number))
    .map(([x, y]) => ({ r: Math.hypot(x - 12, y - 12), deg: (Math.round((Math.atan2(y - 12, x - 12) * 180) / Math.PI) + 360) % 360 }))
}
const degs = (p: P[]) => p.map((c) => c.deg).sort((a, b) => a - b)
const tips = (name: 'x' | 'plus' | 'minus') => corners(ICONS[name]).filter((c) => c.r > 6)
const waist = (name: 'x' | 'plus' | 'minus') => corners(ICONS[name]).filter((c) => c.r <= 6)

describe('x · + · − are stars', () => {
  it('+ points up · right · down · left, x the same turned 45°, − left · right', () => {
    expect(degs(tips('plus'))).toEqual([0, 90, 180, 270])
    expect(degs(tips('x'))).toEqual([45, 135, 225, 315])
    expect(degs(tips('minus'))).toEqual([0, 180])
  })

  it('have points of one length', () => {
    for (const name of ['plus', 'x', 'minus'] as const) for (const c of tips(name)) expect(c.r, name).toBeCloseTo(9.75, 1)
  })

  it('are thin in the middle: + and x stay readable when small', () => {
    expect([waist('plus').length, waist('x').length, waist('minus').length]).toEqual([4, 4, 2])
    for (const name of ['plus', 'x', 'minus'] as const) for (const c of waist(name)) expect(c.r / 9.75, name).toBeLessThan(0.27)
  })

  it('are filled with the button’s own colour', () => {
    for (const name of ['plus', 'x', 'minus'] as const) expect(ICONS[name], name).toContain('fill="currentColor"')
  })
})
