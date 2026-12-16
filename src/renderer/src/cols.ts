// Columns of the commit list (결정 2026-12-16): 이름표 · 그래프 · 메시지, each edge can be dragged and the
// message takes the rest. Who made a commit is on the graph (graph/faces.ts), not in a column.
// The graph column is the one with an automatic width, so it lives in layout.graph (null = auto).
import type { Settings } from '@shared/types'

export type ColId = 'ref' | 'hash'
export type ColWidths = Record<ColId, number>
export type SavedCols = NonNullable<Settings['layout']['cols']>

/** Narrowest width that still says something */
const MIN: ColWidths = { ref: 48, hash: 44 }
const MAX = 480
/** Below this list width (CSS pixels) 이름표 gives way (colWidths). */
const NARROW_LIST = 640
/** 이름표 by itself gets no narrower than this */
const REF_NARROW = 80

/**
 * A narrow list keeps every column in sight: 이름표 gives way, so the message still has one label column of
 * room. A width the user chose is never overruled (then it scrolls).
 */
export function colWidths(theme: ColWidths, saved: SavedCols | undefined, listWidth: number, graph: number): ColWidths {
  const w = { ...theme }
  if (listWidth < NARROW_LIST) w.ref = Math.max(REF_NARROW, Math.min(theme.ref, listWidth - graph - theme.ref))
  for (const id of Object.keys(theme) as ColId[]) w[id] = saved?.[id] ?? w[id]
  return w
}

/** The edge follows the pointer: 이름표 has it on its right, a column after the message on its left. */
export function dragCol(id: ColId, start: number, dx: number): number {
  return Math.max(MIN[id], Math.min(MAX, Math.round(start + (id === 'ref' ? dx : -dx))))
}

/** grid-template-columns of the header and every row */
export function template(w: ColWidths, graph: number, showHash: boolean): string {
  const px = (n: number) => `${n}px`
  return [px(w.ref), px(graph), 'minmax(var(--col-ref),1fr)', ...(showHash ? [px(w.hash)] : [])].join(' ')
}

/** The circle's colour: one of the lane colours, the same for one person everywhere. */
export function laneOf(who: { author: string; email: string }, lanes: number): number {
  let h = 0
  for (const ch of (who.email || who.author).toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  return lanes > 0 ? h % lanes : 0
}
