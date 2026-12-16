import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 방향 B — 밝은 기본. A 와 같은 토큰 이름, 레인 색은 한 단계 진하게.
// B 밝은 기본 — A 와 같은 구조를 낮 화면에
const theme: Theme = {
  id: 'b-light',
  group: 'legacy',
  mode: 'light',
  c: {
    bg: '#ffffff',
    p1: '#f6f7f9',
    p2: '#eef0f3',
    p3: '#e3e8ef',
    line: '#e3e6ea',
    ink: '#16181c',
    ink2: '#3e444d',
    mute: '#6b727d',
    chrome: '#eceef1',
    acc: '#ff6a3d',
    accT: '#d9481c',
    accI: '#16100c',
    ok: '#12a06a',
    warn: '#b77d00',
    err: '#d93b3b',
    shadow: 'rgba(0, 0, 0, 0.18)'
  },
  L: ['#2f7de1', '#7c5cdb', '#12a06a', '#c58a00', '#d6428f', '#0d9cad', '#5e9a1c', '#9a7350'],
  g: { rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'round', dots: 'v2', headGap: 3.5 },
  m: { ...baseMetrics }
}
export default theme
