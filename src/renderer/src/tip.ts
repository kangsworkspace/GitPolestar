// 동작 설명 카드 (12-21): what a main button says when the pointer rests on it — its name, its keys,
// one line of what it does, its constellation motion. A button carries this in data attributes, so
// any button can say it without wiring; components/Tip.tsx listens once for the whole window.
// Pure — test/tip.test.ts.
import { MOTION_KINDS, type MotionKind } from '@shared/motion'

export interface TipInfo {
  title: string
  /** One line: what pressing it does */
  does: string
  /** Its shortcut, as shown (⌥⌘F) */
  keys?: string
  /** How it stands now: why it is off, what it is about */
  note?: string
  /** Its constellation motion */
  fx?: MotionKind
}

/** Spread onto the button. */
export function tipAttrs(i: TipInfo): Record<string, string> {
  const out: Record<string, string> = { 'data-tip': i.does, 'data-tip-title': i.title }
  if (i.keys) out['data-tip-keys'] = i.keys
  if (i.note) out['data-tip-note'] = i.note
  if (i.fx) out['data-tip-fx'] = i.fx
  return out
}

export function readTip(el: Element): TipInfo | null {
  const does = el.getAttribute('data-tip')
  const title = el.getAttribute('data-tip-title')
  if (!does || !title) return null
  const keys = el.getAttribute('data-tip-keys')
  const note = el.getAttribute('data-tip-note')
  const fx = el.getAttribute('data-tip-fx')
  return { title, does, ...(keys ? { keys } : {}), ...(note ? { note } : {}), ...(fx && (MOTION_KINDS as string[]).includes(fx) ? { fx: fx as MotionKind } : {}) }
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Under the button and centred on it; above when there is no room under; never out of the window. */
export function tipPlace(anchor: Box, card: { w: number; h: number }, view: { w: number; h: number }, gap = 8, margin = 8): { x: number; y: number } {
  const x = Math.max(margin, Math.min(anchor.x + anchor.w / 2 - card.w / 2, view.w - card.w - margin))
  const under = anchor.y + anchor.h + gap
  const above = anchor.y - gap - card.h
  const fits = under + card.h <= view.h - margin
  const y = fits ? under : above >= margin ? above : Math.max(margin, view.h - card.h - margin)
  return { x: Math.round(x), y: Math.round(y) }
}
