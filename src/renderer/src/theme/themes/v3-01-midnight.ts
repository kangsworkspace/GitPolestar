import { baseMetrics } from '../base'
import type { Theme } from '../types'

// 밤 (Midnight)
const theme: Theme = {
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
    acc: '#ff7a59',
    accT: '#ff8d70',
    accI: '#1d0f0a',
    ok: '#52d3a3',
    warn: '#f5c76b',
    err: '#ff7d88',
    shadow: 'rgba(0, 0, 0, 0.55)'
  },
  L: ['#7ea6ff', '#c49cff', '#52d3a3', '#f5c76b', '#ff92c8', '#5ad5e2', '#b8e46e', '#e3b68c'],
  g: { rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'round', dots: 'v2', headGap: 3.5 },
  m: { ...baseMetrics, rLg: 12 },
  look: {
    chip: 'tint',
    tool: 'inline',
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
    }
  }
}
export default theme
