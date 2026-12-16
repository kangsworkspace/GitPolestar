import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 또렷 (High Contrast)
// 또렷 — 검정 바탕 · 흰 글자 · 노랑 강조. 선 3px, 점이 크고, 테두리가 진하다.
const theme: Theme = {
  id: 'v3-04-contrast',
  mode: 'dark',
  c: {
    bg: '#000000',
    p1: '#0a0a0a',
    p2: '#1c1c1c',
    p3: '#2e2e2e',
    line: '#5e5e5e',
    ink: '#ffffff',
    ink2: '#ececec',
    mute: '#c2c2c2',
    chrome: '#000000',
    acc: '#ffd60a',
    accT: '#ffd60a',
    accI: '#000000',
    ok: '#44ff9e',
    warn: '#ffd60a',
    err: '#ff6161',
    shadow: 'rgba(0, 0, 0, 0.9)'
  },
  L: ['#5cb3ff', '#ff7ad9', '#44ff9e', '#ffd60a', '#ffa24d', '#29e8ff', '#c8ff3d', '#d7adff'],
  g: { rh: 34, lane: 20, lw: 3, dot: 5.5, radius: 6, edge: 'round', dots: 'v2', headGap: 4 },
  m: { ...baseMetrics, fs: 14, fsSm: 13, fsXs: 12.5, bw: 2, bar: 4, rSm: 3, rMd: 5, rLg: 8, iconStroke: 2.2, hChip: 20, hItem: 30, refCol: 196 },
  look: {
    chip: 'solid',
    tool: 'inline',
    fx: [
      'focus'
    ],
    cat: {
      body: '#111111',
      ink: '#ffffff',
      light: '#2a2a2a',
      eye: '#ffd60a',
      mark: '#ffa24d',
      acc: '#ff7ad9',
      line: '#9a9a9a',
      shadow: 'rgba(255,255,255,.12)'
    }
  }
}
export default theme
