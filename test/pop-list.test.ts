// 꺼내기 목록 (12-22): the constellation the stashes are drawn as, and the way the one taken out flies.
// Through the app: test/e2e-pop-list.test.ts.
import { describe, expect, it } from 'vitest'
import { flightPath, GATHER, SPARKS, starAt, step } from '../src/renderer/src/popList'

describe('the constellation', () => {
  it('neighbours never stand in one line, and every star stays in its column', () => {
    for (let i = 0; i < 40; i++) {
      expect(starAt(i)).toBeGreaterThanOrEqual(0.15)
      expect(starAt(i)).toBeLessThanOrEqual(0.85)
      expect(Math.abs(starAt(i) - starAt(i + 1))).toBeGreaterThan(0.1)
    }
  })
})

describe('↑ ↓ Home End', () => {
  it('goes round at the ends; other keys are not its own', () => {
    expect(step('ArrowDown', 0, 3)).toBe(1)
    expect(step('ArrowDown', 2, 3)).toBe(0)
    expect(step('ArrowUp', 0, 3)).toBe(2)
    expect(step('Home', 2, 3)).toBe(0)
    expect(step('End', 0, 3)).toBe(2)
    expect(step('a', 0, 3)).toBeNull()
  })
})

describe('the flight', () => {
  it('starts and ends where it should, bending upwards', () => {
    const p = flightPath({ x: 100, y: 300 }, { x: 500, y: 100 })
    const n = p.match(/-?[\d.]+/g)!.map(Number)
    expect(p).toMatch(/^M.*Q/)
    expect(n.slice(0, 2)).toEqual([100, 300])
    expect(n.slice(-2)).toEqual([500, 100])
    expect(n[3]).toBeLessThan(200)
  })
  it('the same dust every time: gathered from all around, sparks thrown all around', () => {
    for (const set of [GATHER, SPARKS]) {
      expect(set.length).toBeGreaterThanOrEqual(8)
      expect(set.some((s) => s.dx < 0) && set.some((s) => s.dx > 0) && set.some((s) => s.dy < 0) && set.some((s) => s.dy > 0)).toBe(true)
    }
  })
})
