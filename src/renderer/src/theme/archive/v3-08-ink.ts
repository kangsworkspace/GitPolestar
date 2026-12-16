import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 먹 (Ink)
// 먹 — 흑백에 가까운 촘촘한 화면. 줄 22px · 사선 그래프 · 해시 열 — 한 화면에 가장 많이.
const theme: Theme = {
  id: 'v3-08-ink',
  mode: 'light',
  c: {
    bg: '#ffffff',
    p1: '#f7f7f7',
    p2: '#efefef',
    p3: '#e4e4e4',
    line: '#e6e6e6',
    ink: '#111111',
    ink2: '#3b3b3b',
    mute: '#6b6b6b',
    chrome: '#f3f3f3',
    acc: '#111111',
    accT: '#111111',
    accI: '#ffffff',
    ok: '#2b7a45',
    warn: '#876400',
    err: '#b3261e',
    shadow: 'rgba(0, 0, 0, 0.14)'
  },
  L: ['#111111', '#4f6390', '#8f5f4a', '#3f7a5c', '#7a4f8f', '#857a3c', '#3f7f85', '#8f4a63'],
  g: { rh: 22, lane: 12, lw: 1.5, dot: 3.5, radius: 3, edge: 'straight', dots: 'v1', headGap: 3 },
  m: { ...baseMetrics, fs: 12, fsSm: 11.5, fsXs: 11, rSm: 2, rMd: 3, rLg: 6, hItem: 22, hFile: 22, hChip: 16, hControl: 24, hHead: 24, iconStroke: 1.6 },
  showHash: true,
  look: {
    chip: 'outline',
    tool: 'icon',
    cat: {
      body: '#ffffff',
      ink: '#111111',
      light: '#ffffff',
      eye: '#111111',
      mark: '#9a9a9a',
      acc: '#c9c9c9',
      line: '#9a9a9a',
      y1: '#111111',
      y2: '#8a8a8a',
      ok: '#111111',
      err: '#111111'
    }
  }
}
export default theme
