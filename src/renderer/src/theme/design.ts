// The app's one shape (결정 2026-12-16): 밤 · 낮 are the same design in other colours. Everything that is not a
// colour — graph lines and dots, row height, fonts, spacing, corners, chips, toolbar — is here, once.
// A theme file gives a Paint (types.ts), which has no room for a shape. test/one-design.test.ts and
// test/e2e-one-design.test.ts keep it so.
import { baseMetrics } from './base'
import type { Paint, Theme } from './types'

const DESIGN: Pick<Theme, 'g' | 'm' | 'look'> = {
  g: { rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'round', dots: 'v2', headGap: 3.5 },
  m: { ...baseMetrics, rLg: 12 },
  // stacked: icon over the word over git's own word (결정 2026-12-16) — narrower and in line
  look: { chip: 'tint', tool: 'stacked' }
}

export function paint({ cat, scene, pole, ...colours }: Paint): Theme {
  return { ...colours, g: DESIGN.g, m: DESIGN.m, look: { ...DESIGN.look, cat, scene, pole } }
}
