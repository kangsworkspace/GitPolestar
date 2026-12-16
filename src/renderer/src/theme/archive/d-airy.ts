import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 방향 D — 여백 많은 차분함 (토큰 파일 하나로 끼워지는지 확인용).
// Values from DIRS.D. Metrics below fs are a proposal (제안): everything one notch larger.
// D 여백 많은 — 종이 같은 바탕에 줄 40px
const theme: Theme = {
  id: 'd-airy',
  group: 'legacy',
  mode: 'light',
  c: {
    bg: '#fbfaf8',
    p1: '#f3f1ed',
    p2: '#ebe8e3',
    p3: '#e3ded6',
    line: '#e4e0d9',
    ink: '#2a2723',
    ink2: '#4f4a43',
    mute: '#857e74',
    chrome: '#efece7',
    acc: '#ff6a3d',
    accT: '#cf4a20',
    accI: '#16100c',
    ok: '#4f9a76',
    warn: '#b08a2e',
    err: '#c2554a',
    shadow: 'rgba(0, 0, 0, 0.15)'
  },
  L: ['#6b8fbf', '#9683c0', '#5fa585', '#c9a24a', '#c47a9b', '#5aa6ad', '#8fae5a', '#a88a6b'],
  g: { rh: 40, lane: 20, lw: 2.5, dot: 5.5, radius: 8, edge: 'round', dots: 'v2', headGap: 3.5 },
  m: {
    ...baseMetrics,
    fs: 14,
    fsSm: 12.5,
    fsXs: 12,
    hChip: 22,
    hItem: 30,
    hFile: 32,
    hControl: 30,
    rMd: 8,
    rLg: 12,
    refCol: 180
  }
}
export default theme
