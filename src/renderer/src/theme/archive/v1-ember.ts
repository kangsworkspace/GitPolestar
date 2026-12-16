import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 첫 색 — 코랄이 레인 1 색을 겸하고, S 곡선 · 빈 고리 점. 그래프 모양 토큰이 실제로 바뀌는지 보이는 용도.
// 1판 (S 곡선) — 첫 색 · S 곡선 · 첫 점
const theme: Theme = {
  id: 'v1-ember',
  group: 'legacy',
  mode: 'dark',
  c: {
    bg: '#0d0e11',
    p1: '#15171c',
    p2: '#1b1e24',
    p3: '#22262e',
    line: '#262a31',
    ink: '#e8eaee',
    ink2: '#c6cbd3',
    mute: '#8b929d',
    chrome: '#101216',
    acc: '#ff6a3d',
    accT: '#ff6a3d',
    accI: '#111111',
    ok: '#34d399',
    warn: '#fbbf24',
    err: '#f87171',
    shadow: 'rgba(0, 0, 0, 0.6)'
  },
  L: ['#ff6a3d', '#5aa9ff', '#a78bfa', '#34d399', '#fbbf24'],
  g: { rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'curve', dots: 'v1', headGap: 3.5 },
  m: { ...baseMetrics }
}
export default theme
