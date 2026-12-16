import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 단말 (Terminal)
// 단말 — 초록 형광 CRT. 모든 글자가 고정폭, 모서리 0, 이름표는 [대괄호], 은은한 주사선.
const theme: Theme = {
  id: 'v3-09-terminal',
  mode: 'dark',
  c: {
    bg: '#050a06',
    p1: '#08110a',
    p2: '#0d1b10',
    p3: '#11301a',
    line: '#163a1e',
    ink: '#b9ffc7',
    ink2: '#80dc94',
    mute: '#58a86b',
    chrome: '#030604',
    acc: '#39ff6a',
    accT: '#39ff6a',
    accI: '#031006',
    ok: '#39ff6a',
    warn: '#ffd23f',
    err: '#ff5262',
    shadow: 'rgba(0, 0, 0, 0.8)'
  },
  L: ['#39ff6a', '#2ee9ff', '#ff5fe0', '#ffd23f', '#ff8f45', '#a586ff', '#c9ff3d', '#56b7ff'],
  g: { rh: 24, lane: 14, lw: 1.5, dot: 3.5, radius: 0, edge: 'straight', dots: 'v1', headGap: 3 },
  m: { ...baseMetrics, fs: 12.5, fsSm: 12, fsXs: 11.5, sans: "ui-monospace, \"SF Mono\", SFMono-Regular, Menlo, monospace", rSm: 0, rMd: 0, rLg: 0, hChip: 18, hItem: 24, iconStroke: 1.75, refCol: 196 },
  showHash: true,
  look: {
    chip: 'bracket',
    tool: 'text',
    fx: [
      'glow',
      'scan'
    ],
    prompt: '$',
    cat: {
      body: '#08180c',
      ink: '#39ff6a',
      light: '#0c2412',
      eye: '#39ff6a',
      mark: '#39ff6a',
      acc: '#2ee9ff',
      line: '#2a7a3c',
      shadow: 'rgba(57,255,106,.12)',
      y1: '#2ee9ff',
      y2: '#ff5fe0',
      ok: '#39ff6a',
      err: '#ff5262'
    }
  }
}
export default theme
