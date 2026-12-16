import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 마시멜로 (Marshmallow) — 앱 이름 「낮」
const theme: Theme = {
  id: 'v3-03-marshmallow',
  mode: 'light',
  c: {
    bg: '#fdf8fc',
    p1: '#f7eff8',
    p2: '#f0e5f4',
    p3: '#e8d8f6',
    line: '#eee1f2',
    ink: '#2e2440',
    ink2: '#584b6e',
    mute: '#706388',
    chrome: '#f5ecf7',
    acc: '#7c4ff0',
    accT: '#6a35dc',
    accI: '#ffffff',
    ok: '#16936b',
    warn: '#a8650f',
    err: '#d13b5a',
    shadow: 'rgba(120, 80, 170, 0.18)'
  },
  L: ['#5a78ea', '#d4559f', '#1e9572', '#c4741a', '#9b5de5', '#2690b0', '#5c8f22', '#df5d55'],
  g: { rh: 34, lane: 20, lw: 2.5, dot: 5.5, radius: 8, edge: 'curve', dots: 'v2', headGap: 4 },
  m: { ...baseMetrics, rSm: 8, rMd: 10, rLg: 18, hChip: 20, sans: "\"SF Pro Rounded\", ui-rounded, -apple-system, BlinkMacSystemFont, \"Apple SD Gothic Neo\", sans-serif", iconStroke: 2, refCol: 184 },
  look: {
    chip: 'tint',
    tool: 'stacked',
    fx: [
      'soft'
    ],
    cat: {
      body: '#ffffff',
      ink: '#3b2f52',
      light: '#fff',
      eye: '#3b2f52',
      mark: '#f2a7c8',
      acc: '#ff9cc4',
      line: '#b9a8d0'
    },
    scene: {
      star: '#ffc93d',
      glow: '#ffbf2e',
      sky: 'rgba(124, 79, 240, 0.10)',
      line: '#8a7aa8',
      mute: '#b9a8d0',
      lamp: '#ffe27a'
    }
  }
}
export default theme
