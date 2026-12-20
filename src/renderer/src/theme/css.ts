import { resolveLook } from './base'
import type { Theme } from './types'

const px = (n: number) => `${n}px`

/**
 * Theme → CSS custom properties. This is the only place that turns token values into CSS.
 * Names: colours keep the v2 names (--bg, --p1, …), lanes are --l0…, metrics are prefixed.
 */
export function toCssVars(t: Theme): Record<string, string> {
  const v: Record<string, string> = {}
  for (const [k, val] of Object.entries(t.c)) v[`--${k}`] = val
  t.L.forEach((c, i) => (v[`--l${i}`] = c))
  v['--lanes'] = String(t.L.length)
  const m = t.m
  v['--rh'] = px(t.g.rh)
  v['--fs'] = px(m.fs)
  v['--fs-sm'] = px(m.fsSm)
  v['--fs-xs'] = px(m.fsXs)
  v['--sans'] = m.sans
  v['--mono'] = m.mono
  m.space.forEach((s, i) => (v[`--sp-${i}`] = px(s)))
  v['--r-sm'] = px(m.rSm)
  v['--r-md'] = px(m.rMd)
  v['--r-lg'] = px(m.rLg)
  v['--bw'] = px(m.bw)
  v['--bar'] = px(m.bar)
  v['--icon'] = px(m.icon)
  v['--icon-sm'] = px(m.iconSm)
  v['--icon-stroke'] = String(m.iconStroke)
  v['--h-title'] = px(m.hTitle)
  v['--h-tool'] = px(m.hTool)
  v['--h-head'] = px(m.hHead)
  v['--h-cmd'] = px(m.hCmd)
  v['--h-status'] = px(m.hStatus)
  v['--h-control'] = px(m.hControl)
  v['--h-chip'] = px(m.hChip)
  v['--h-item'] = px(m.hItem)
  v['--h-file'] = px(m.hFile)
  v['--col-ref'] = px(m.refCol)
  v['--col-author'] = px(m.authorCol)
  v['--col-date'] = px(m.dateCol)
  v['--col-hash'] = px(m.hashCol)
  v['--chip-max'] = px(m.chipMax)
  v['--off'] = String(m.offOpacity)
  v['--traffic'] = px(m.trafficInset)
  v['--lw'] = px(t.g.lw)
  const look = resolveLook(t)
  v['--display'] = look.display
  v['--dot-bg'] = look.dotBg
  for (const [k, val] of Object.entries(look.cat)) v[`--cat-${k}`] = val
  for (const [k, val] of Object.entries(look.scene)) v[`--sc-${k}`] = val
  for (const [k, val] of Object.entries(look.pole)) v[`--pole-${k}`] = val
  return v
}

export function applyTheme(t: Theme, el: HTMLElement = document.documentElement): void {
  for (const [k, val] of Object.entries(toCssVars(t))) el.style.setProperty(k, val)
  const look = resolveLook(t)
  el.dataset.theme = t.id
  el.dataset.mode = t.mode
  // Shape tokens are not values but variants: CSS picks them up from these attributes.
  el.dataset.chip = look.chip
  el.dataset.tool = look.tool
  el.dataset.layout = look.layout
  el.dataset.fx = look.fx.join(' ')
  el.style.colorScheme = t.mode
}
