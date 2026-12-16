import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 종이 (Paper)
// 종이 — 미색 종이 위에 만년필 잉크. 커밋 메시지는 명조로 읽히고, 선은 가늘다.
const theme: Theme = {
  id: 'v3-02-paper',
  mode: 'light',
  c: {
    bg: '#fbf7ef',
    p1: '#f4eee2',
    p2: '#ece4d4',
    p3: '#e4d8c2',
    line: '#e2d8c5',
    ink: '#2a2420',
    ink2: '#54473d',
    mute: '#776859',
    chrome: '#efe8da',
    acc: '#c2410c',
    accT: '#a8380a',
    accI: '#fffaf3',
    ok: '#2f7d4f',
    warn: '#9a5b00',
    err: '#b42318',
    shadow: 'rgba(70, 48, 24, 0.16)'
  },
  L: ['#1f4e9c', '#8b2f5d', '#2f6b3f', '#9a5800', '#6a3fa0', '#0f6e75', '#6b5b2e', '#b03a2e'],
  g: { rh: 32, lane: 18, lw: 1.5, dot: 4.5, radius: 9, edge: 'round', dots: 'v1', headGap: 3.5 },
  m: { ...baseMetrics, rSm: 3, rMd: 4, rLg: 6, iconStroke: 1.6 },
  look: {
    display: '"Iowan Old Style", "New York", "AppleMyungjo", Georgia, serif',
    chip: 'outline',
    tool: 'inline',
    fx: [
      'paper'
    ],
    cat: {
      body: '#fffaf1',
      ink: '#2a2420',
      light: '#ffffff',
      eye: '#2a2420',
      mark: '#d08a4e',
      line: '#a3937f'
    }
  }
}
export default theme
