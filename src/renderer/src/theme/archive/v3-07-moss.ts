import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 이끼 (Moss)
// 이끼 — 세이지 빛 아침 숲. 짙은 숲색 강조, 알약처럼 묶인 버튼, 나무껍질 · 산딸기 · 호수 같은 흙빛 레인.
const theme: Theme = {
  id: 'v3-07-moss',
  mode: 'light',
  c: {
    bg: '#f5f6ef',
    p1: '#ecefe3',
    p2: '#e3e7d7',
    p3: '#d4dcc2',
    line: '#dbe0cf',
    ink: '#1e291e',
    ink2: '#42503d',
    mute: '#667361',
    chrome: '#e7ebdc',
    acc: '#2f7d4a',
    accT: '#256a3c',
    accI: '#ffffff',
    ok: '#2f8a3f',
    warn: '#8f6200',
    err: '#b03f28',
    shadow: 'rgba(40, 60, 30, 0.16)'
  },
  L: ['#2f7d4a', '#b05e27', '#3a6cb0', '#8a55a8', '#957a0c', '#c0405a', '#23827d', '#6b7d2a'],
  g: { rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'round', dots: 'v2', headGap: 3.5 },
  m: { ...baseMetrics, rSm: 5, rMd: 7, rLg: 12 },
  look: {
    chip: 'tint',
    tool: 'segment',
    cat: {
      body: '#fffdf6',
      ink: '#24301f',
      light: '#ffffff',
      eye: '#24301f',
      mark: '#c98a52',
      acc: '#e98f7a',
      line: '#9aa58c'
    }
  }
}
export default theme
