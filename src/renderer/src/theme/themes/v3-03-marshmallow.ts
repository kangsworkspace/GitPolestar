import { paint } from '../design'

// 마시멜로 (Marshmallow) — 앱 이름 「낮」
// Colours only: the shape is design.ts.
export default paint({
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
  },
  pole: {
    tip: '#1c5fd6',
    mid: '#2f7df6',
    core: '#ffffff',
    halo: 'rgba(63, 140, 255, 0.45)',
    halo2: 'rgba(63, 140, 255, 0.18)',
    rim: '#ffffff',
    ray: 'rgba(47, 125, 246, 0.55)',
    band: '#1c5fd6',
    bandI: '#ffffff'
  }
})
