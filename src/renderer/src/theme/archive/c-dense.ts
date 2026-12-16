import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 방향 C — 촘촘한 전문가 (토큰 파일 하나로 끼워지는지 확인용).
// Values from DIRS.C. Metrics below fs are a proposal (제안): everything one notch smaller.
// C 촘촘한 — 줄 22px · 선 1.5px · 해시 열
const theme: Theme = {
  id: 'c-dense',
  group: 'legacy',
  mode: 'dark',
  c: {
    bg: '#08090b',
    p1: '#0f1114',
    p2: '#16191d',
    p3: '#20252c',
    line: '#1d2026',
    ink: '#d9dce1',
    ink2: '#a3a9b2',
    mute: '#6a717c',
    chrome: '#060708',
    acc: '#ff6a3d',
    accT: '#ff7a52',
    accI: '#16100c',
    ok: '#2ecf8a',
    warn: '#ffc233',
    err: '#f26b6b',
    shadow: 'rgba(0, 0, 0, 0.6)'
  },
  L: ['#4d9bff', '#9b7bff', '#2ecf8a', '#ffc233', '#ff5fa8', '#19c9e0', '#9ad94a', '#d1a173'],
  g: { rh: 22, lane: 12, lw: 1.5, dot: 3.5, radius: 5, edge: 'round', dots: 'v2', headGap: 3.5 },
  m: {
    ...baseMetrics,
    fs: 12,
    fsSm: 11.5,
    fsXs: 11,
    hChip: 16,
    hItem: 22,
    hFile: 22,
    hControl: 24,
    rLg: 8,
    refCol: 150
  },
  showHash: true
}
export default theme
