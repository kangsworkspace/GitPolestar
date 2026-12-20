// A changed file's path, in the three pieces a file row draws (components/FilePath.tsx):
// the folders (they give way first when the row is narrow), what joins them to the name, and the name.

export interface PathParts {
  /** Folders without the last slash; with a rename, the old path and the arrow come first */
  lead: string
  /** '/' after folders, a space after the arrow of a rename without folders, else '' */
  sep: string
  /** The last piece: never dropped */
  name: string
}

export function pathParts(path: string, from?: string): PathParts {
  const cut = path.lastIndexOf('/')
  const dir = cut < 0 ? '' : path.slice(0, cut)
  const name = path.slice(cut + 1)
  if (!from) return { lead: dir, sep: dir ? '/' : '', name }
  return dir ? { lead: `${from} → ${dir}`, sep: '/', name } : { lead: `${from} →`, sep: ' ', name }
}

/** Fewer letters of the folders than this beside the name say nothing: the name goes alone */
export const LEAD_MIN = 4
export const CUT = '…'

/**
 * How many letters of the folders are drawn when `room` is what the row has for them (`width` measures a string):
 * all of them · their start, followed by `…` (`apps/api/s…/`) · 0 — the name alone.
 */
export function fitLead(lead: string, room: number, width: (s: string) => number): number {
  if (!lead || width(lead) <= room) return lead.length
  let lo = 0
  let hi = lead.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (width(lead.slice(0, mid) + CUT) <= room) lo = mid
    else hi = mid - 1
  }
  return lo < LEAD_MIN ? 0 : lo
}
