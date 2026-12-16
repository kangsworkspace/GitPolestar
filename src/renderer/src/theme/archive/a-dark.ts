import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 방향 A — 어두운 기본.
// A 어두운 기본 — 1판의 결을 지키며 층을 셋으로 줄인 기본값
const theme: Theme = {
  id: 'a-dark',
  group: 'legacy',
  mode: 'dark',
  c: {
    bg: '#0f1013',
    p1: '#15171b',
    p2: '#1c1f24',
    p3: '#262b33',
    line: '#25292f',
    ink: '#e6e8eb',
    ink2: '#b3b9c2',
    mute: '#7c838e',
    chrome: '#0b0c0e',
    acc: '#ff6a3d',
    accT: '#ff7a52',
    accI: '#16100c',
    ok: '#3ccf91',
    warn: '#f2c14e',
    err: '#f47272',
    shadow: 'rgba(0, 0, 0, 0.6)'
  },
  L: ['#5aa9ff', '#a78bfa', '#3ccf91', '#f2c14e', '#f472b6', '#2fc6d6', '#a3d65c', '#c7a27c'],
  g: { rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'round', dots: 'v2', headGap: 3.5 },
  m: { ...baseMetrics }
}
export default theme
