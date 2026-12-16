// Lane assignment — pure, no DOM. See docs/references.md.
//
// Walk commits newest → oldest (git --topo-order) carrying `lanes`: for every lane, the hash of
// the commit that lane is waiting for (null = free).
//   dot      : the first lane waiting for this commit, else the first free lane, else a new one.
//   incoming : every lane waiting for this commit joins the dot and is freed.
//   outgoing : the first parent continues in the dot's lane (always). Other parents join a lane
//              that already waits for them, else take the first free lane.
//   passing  : all other occupied lanes go straight down.
// Colours belong to a lane from the moment it opens and follow it, so a branch keeps its colour
// while scrolling and when more pages are appended (the state is resumable).

export interface LayoutInput {
  hash: string
  parents: string[]
  /** Uncommitted-changes row: drawn dashed / muted */
  wip?: boolean
}

export interface Edge {
  lane: number
  /** Colour id; -1 = muted. Map with colorVar(). */
  color: number
}

export interface LayoutRow {
  col: number
  color: number
  /**
   * Lanes going straight through this row, compact: pass[i] is the colour id of lane i, or
   * NONE when lane i is free or ends at this commit. Use passEdges() for a readable list.
   */
  pass: Int32Array
  /** Lanes that end at this commit (top of row → dot) */
  ins: Edge[]
  /** Edges leaving the dot to the bottom of the row */
  outs: Edge[]
  /** Number of lane slots this row touches (for the column width) */
  width: number
}

/** Marks a free lane in LayoutRow.pass. (MUTED = -1 is a real, grey colour.) */
export const NONE = -2

export function passEdges(row: LayoutRow): Edge[] {
  const out: Edge[] = []
  for (let i = 0; i < row.pass.length; i++) if (row.pass[i] !== NONE) out.push({ lane: i, color: row.pass[i] })
  return out
}

export interface LayoutState {
  lanes: (string | null)[]
  colors: number[]
  next: number
}

export function initialState(): LayoutState {
  return { lanes: [], colors: [], next: 0 }
}

const MUTED = -1

export function layoutCommits(
  commits: readonly LayoutInput[],
  start: LayoutState = initialState()
): { rows: LayoutRow[]; state: LayoutState } {
  const lanes = start.lanes.slice()
  const colors = start.colors.slice()
  let next = start.next
  const rows: LayoutRow[] = []

  for (const c of commits) {
    const n = lanes.length

    // Lanes waiting for this commit end here; every other occupied lane passes straight down.
    const pass = new Int32Array(n).fill(NONE)
    const ins: Edge[] = []
    let col = -1
    let free = -1
    for (let i = 0; i < n; i++) {
      const h = lanes[i]
      if (h === null) {
        if (free < 0) free = i
      } else if (h === c.hash) {
        if (col < 0) col = i
        ins.push({ lane: i, color: colors[i] })
        lanes[i] = null
      } else pass[i] = colors[i]
    }
    if (col < 0) {
      col = free >= 0 ? free : n
      colors[col] = c.wip ? MUTED : next++
    }
    const color = colors[col]

    const outs: Edge[] = []
    let width = Math.max(n, col + 1)
    for (let k = 0; k < c.parents.length; k++) {
      const p = c.parents[k]
      let j: number
      if (k === 0) {
        // The first parent always continues in the dot's lane — even if another lane already
        // waits for it. Both lanes then meet at that parent (its row gets several incoming
        // lanes). This keeps the main line straight instead of jumping into a side lane.
        j = col
        // A WIP row is muted, but the lane it hands to HEAD gets a real colour.
        colors[j] = c.wip ? next++ : color
        lanes[j] = p
      } else {
        j = lanes.indexOf(p)
        if (j < 0) {
          // Opens a lane (else the edge joins the lane already waiting for this parent).
          j = lanes.indexOf(null)
          if (j < 0) j = lanes.length
          colors[j] = next++
          lanes[j] = p
        }
      }
      if (outs.some((o) => o.lane === j)) continue
      outs.push({ lane: j, color: c.wip ? MUTED : colors[j] })
      if (j + 1 > width) width = j + 1
    }

    // Drop trailing free lanes so the graph narrows again.
    while (lanes.length && lanes[lanes.length - 1] == null) lanes.pop()
    colors.length = lanes.length

    rows.push({ col, color, pass, ins, outs, width })
  }

  return { rows, state: { lanes, colors: colors.slice(), next } }
}

export function maxWidth(rows: readonly LayoutRow[]): number {
  let w = 1
  for (const r of rows) if (r.width > w) w = r.width
  return w
}
