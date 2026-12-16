// Columns of the commit list (결정 2026-12-16): each has its own edge to drag; the message takes the rest.
// The graph column is the one with an automatic width, so it lives in layout.graph (null = auto).
import type { Settings } from '@shared/types'

export type ColId = 'ref' | 'author' | 'date' | 'hash'
export type ColWidths = Record<ColId, number>
export type SavedCols = NonNullable<Settings['layout']['cols']>

/** Narrowest width that still says something: a label's start · one circle · a day. */
const MIN: ColWidths = { ref: 48, author: 34, date: 44, hash: 44 }
const MAX = 480
/** Below this the author is the circle alone. */
const NAME_FITS = 64
/** Below this list width (CSS pixels) the columns fold (colWidths). */
const NARROW_LIST = 640
/** 이름표 by itself gets no narrower than this */
const REF_NARROW = 80

export const faceOnly = (author: number) => author < NAME_FITS

/**
 * A narrow list keeps every column in sight: the author folds to the circle and 이름표 gives way, so the
 * message still has one label column of room. A width the user chose is never overruled (then it scrolls).
 */
export function colWidths(theme: ColWidths, saved: SavedCols | undefined, listWidth: number, graph: number): ColWidths {
  const w = { ...theme }
  if (listWidth < NARROW_LIST) {
    w.author = MIN.author
    w.ref = Math.max(REF_NARROW, Math.min(theme.ref, listWidth - graph - theme.ref - (saved?.author ?? w.author) - (saved?.date ?? w.date)))
  }
  for (const id of Object.keys(theme) as ColId[]) w[id] = saved?.[id] ?? w[id]
  return w
}

/** The edge follows the pointer: 이름표 has it on its right, the columns after the message on their left. */
export function dragCol(id: ColId, start: number, dx: number): number {
  return Math.max(MIN[id], Math.min(MAX, Math.round(start + (id === 'ref' ? dx : -dx))))
}

/** grid-template-columns of the header and every row */
export function template(w: ColWidths, graph: number, showHash: boolean): string {
  const px = (n: number) => `${n}px`
  return [px(w.ref), px(graph), 'minmax(var(--col-ref),1fr)', px(w.author), px(w.date), ...(showHash ? [px(w.hash)] : [])].join(' ')
}

/** The circle's colour: one of the lane colours, the same for one person everywhere. */
export function laneOf(who: { author: string; email: string }, lanes: number): number {
  let h = 0
  for (const ch of (who.email || who.author).toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  return lanes > 0 ? h % lanes : 0
}
