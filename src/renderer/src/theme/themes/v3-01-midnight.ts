import { paint } from '../design'

// 밤 (Midnight)
// Colours only: the shape is design.ts.
export default paint({
  id: 'v3-01-midnight',
  mode: 'dark',
  c: {
    bg: '#14131c',
    p1: '#1a1924',
    p2: '#232230',
    p3: '#2e2c40',
    line: '#2b2939',
    ink: '#eeedf5',
    ink2: '#bcb9cc',
    mute: '#8d8aa3',
    chrome: '#0f0e16',
    acc: '#5aa9ff',
    accT: '#7dbcff',
    accI: '#06142b',
    ok: '#52d3a3',
    warn: '#f5c76b',
    err: '#ff7d88',
    shadow: 'rgba(0, 0, 0, 0.55)'
  },
  L: ['#7ea6ff', '#c49cff', '#52d3a3', '#f5c76b', '#ff92c8', '#5ad5e2', '#b8e46e', '#e3b68c'],
  cat: {
    body: '#2c2a3c',
    ink: '#efe9f7',
    light: '#3a3750',
    eye: '#f5c76b',
    mark: '#e7a56c',
    line: '#6f6b88'
  },
  scene: {
    star: '#ffd98a',
    glow: '#ffd98a',
    sky: 'rgba(150, 130, 255, 0.09)',
    line: '#bcb9cc',
    mute: '#8d8aa3',
    lamp: '#fff0b8'
  },
  pole: {
    tip: '#3585ff',
    mid: '#5aa9ff',
    core: '#ffffff',
    halo: 'rgba(220, 235, 255, 0.78)',
    halo2: 'rgba(220, 235, 255, 0.3)',
    rim: 'rgba(255, 255, 255, 0.85)',
    ray: 'rgba(207, 230, 255, 0.8)',
    band: '#5aa9ff',
    bandI: '#06142b'
  }
})
