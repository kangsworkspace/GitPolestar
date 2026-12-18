import type { CatColors, GraphMarks, PoleColors, SceneColors, Theme, ThemeLook, ThemeMetrics } from './types'

/** Shared metrics. A skin overrides only what it changes (see themes/c-dense.ts). */
export const baseMetrics: ThemeMetrics = {
  fs: 13,
  fsSm: 12,
  fsXs: 11.5,
  sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Apple SD Gothic Neo", sans-serif',
  mono: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace',
  space: [0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24],
  rSm: 4,
  rMd: 6,
  rLg: 10,
  bw: 1,
  bar: 2,
  icon: 16,
  iconStroke: 1.8,
  iconSm: 12,
  hTitle: 40,
  hTool: 30,
  hHead: 28,
  hCmd: 30,
  hStatus: 24,
  hControl: 28,
  hChip: 18,
  hItem: 26,
  hFile: 28,
  refCol: 168,
  authorCol: 92,
  dateCol: 78,
  hashCol: 64,
  chipMax: 150,
  trafficInset: 78,
  offOpacity: 0.38
}

/** Fill in every look token a skin left out. Defaults are derived from the skin's own colours. */
export function resolveLook(t: Theme): ThemeLook {
  const x = t.look ?? {}
  const cat: CatColors = {
    body: t.c.p2,
    ink: t.c.ink,
    light: t.c.p1,
    eye: t.c.ink,
    mark: t.L[3 % t.L.length],
    acc: t.c.acc,
    line: t.c.mute,
    shadow: t.mode === 'dark' ? 'rgba(0, 0, 0, 0.35)' : 'rgba(0, 0, 0, 0.1)',
    y1: t.L[0],
    y2: t.L[4 % t.L.length],
    ok: t.c.ok,
    err: t.c.err,
    sweat: t.L[5 % t.L.length],
    ...x.cat
  }
  const dark = t.mode === 'dark'
  // Stars must read as stars on every skin: a theme's warn colour is brown on light skins, so the
  // star gold is its own value (light skins draw it with a dark outline on a tinted patch of sky).
  const scene: SceneColors = {
    ink: t.c.ink,
    line: t.c.ink2,
    mute: t.c.mute,
    star: dark ? '#ffd98a' : '#ffc83d',
    glow: dark ? '#ffd98a' : '#ffbf2e',
    sky: dark ? 'rgba(160, 150, 255, 0.08)' : 'rgba(70, 60, 160, 0.08)',
    acc: t.c.acc,
    l0: t.L[0],
    l1: t.L[1 % t.L.length],
    ok: t.c.ok,
    err: t.c.err,
    lamp: dark ? '#fff0b8' : '#ffe27a',
    f1: '#ffffff',
    f2: dark ? t.c.p3 : '#f2f0f7',
    f3: dark ? t.c.p2 : '#e2dfeb',
    sh: dark ? 'rgba(0, 0, 0, 0.35)' : 'rgba(30, 20, 60, 0.10)',
    ...x.scene
  }
  const pole: PoleColors = {
    tip: dark ? '#3585ff' : '#1c5fd6',
    mid: dark ? '#5aa9ff' : '#2f7df6',
    core: '#ffffff',
    halo: dark ? 'rgba(220, 235, 255, 0.78)' : 'rgba(63, 140, 255, 0.45)',
    halo2: dark ? 'rgba(220, 235, 255, 0.3)' : 'rgba(63, 140, 255, 0.18)',
    rim: dark ? 'rgba(255, 255, 255, 0.85)' : '#ffffff',
    ray: dark ? 'rgba(207, 230, 255, 0.8)' : 'rgba(47, 125, 246, 0.55)',
    band: dark ? '#5aa9ff' : '#1c5fd6',
    bandI: dark ? '#06142b' : '#ffffff',
    ...x.pole
  }
  const marks: GraphMarks = { head: 'polestar', tag: 'star', ...x.marks }
  return {
    display: x.display ?? t.m.sans,
    dotBg: x.dotBg ?? t.c.bg,
    chip: x.chip ?? 'tint',
    tool: x.tool ?? 'inline',
    layout: x.layout ?? 'flat',
    fx: x.fx ?? [],
    prompt: x.prompt ?? '›',
    cat,
    scene,
    pole,
    marks
  }
}
