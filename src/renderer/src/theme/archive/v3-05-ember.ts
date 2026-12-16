import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 노을 (Ember)
// 노을 — 구운 갈색 바탕에 코랄 · 호박색. 칸이 카드처럼 떠 있고, 빈 고리 점과 S 곡선 — 1판의 결을 따뜻하게.
const theme: Theme = {
  id: 'v3-05-ember',
  mode: 'dark',
  c: {
    bg: '#1c1411',
    p1: '#231915',
    p2: '#2e221c',
    p3: '#3f2d24',
    line: '#3b2b23',
    ink: '#f7eadd',
    ink2: '#d6c1af',
    mute: '#a89181',
    chrome: '#160f0c',
    acc: '#ff6a3d',
    accT: '#ff8a5e',
    accI: '#1c0d06',
    ok: '#93d79a',
    warn: '#ffc565',
    err: '#ff7b6b',
    shadow: 'rgba(0, 0, 0, 0.6)'
  },
  L: ['#ff8a5e', '#ffc565', '#ea88a1', '#a3d8ac', '#93bbff', '#d9a7ff', '#f2d6a2', '#72d2c5'],
  g: { rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'curve', dots: 'v1', headGap: 3.5 },
  m: { ...baseMetrics, rLg: 12 },
  look: {
    chip: 'tint',
    tool: 'inline',
    layout: 'cards',
    fx: [
      'warm'
    ],
    cat: {
      body: '#3a2a22',
      ink: '#f7eadd',
      light: '#4a372d',
      eye: '#ffc565',
      mark: '#ff8a5e',
      line: '#8d7566'
    }
  }
}
export default theme
