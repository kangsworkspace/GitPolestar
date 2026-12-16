import { passEdges, type LayoutInput, type LayoutRow } from '../../src/renderer/src/graph/layout'

/**
 * Readable snapshot of a layout: one line per commit.
 *   ●/○  commit / merge at its lane, │ passing lane, ┘ lane ending here (incoming), space = free
 *   then: short hash · colour · ←incoming lanes · →outgoing lanes(colour) · subject
 */
export function ascii(rows: LayoutRow[], commits: (LayoutInput & { subject?: string })[]): string {
  const W = Math.max(1, ...rows.map((r) => r.width))
  return rows
    .map((r, i) => {
      const c = commits[i]
      const cells = Array.from({ length: W }, () => ' ')
      for (const e of passEdges(r)) cells[e.lane] = '│'
      for (const e of r.ins) if (e.lane !== r.col) cells[e.lane] = '┘'
      cells[r.col] = c.wip ? '◌' : c.parents.length > 1 ? '○' : '●'
      const ins = r.ins.map((e) => e.lane).join(',')
      const outs = r.outs.map((e) => `${e.lane}:c${e.color}`).join(',')
      return `${cells.join(' ').trimEnd().padEnd(W * 2)}  ${c.hash.slice(0, 7)} c${r.color} ←[${ins}] →[${outs}]  ${c.subject ?? ''}`.trimEnd()
    })
    .join('\n')
}

/** Structural invariants that must hold for any history. Returns a list of problems. */
export function checkInvariants(rows: LayoutRow[], commits: LayoutInput[]): string[] {
  const bad: string[] = []
  let open = new Map<number, string>() // lane → hash it waits for
  rows.forEach((r, i) => {
    const c = commits[i]
    const before = new Set(open.keys())
    const pass = passEdges(r)
    const seen = new Set([...pass.map((e) => e.lane), ...r.ins.map((e) => e.lane)])
    if (seen.size !== before.size || [...before].some((l) => !seen.has(l)))
      bad.push(`row ${i}: pass+ins ${[...seen]} != open lanes ${[...before]}`)
    for (const e of r.ins) if (open.get(e.lane) !== c.hash) bad.push(`row ${i}: lane ${e.lane} waits for ${open.get(e.lane)} not ${c.hash}`)
    for (const e of pass) if (open.get(e.lane) === c.hash) bad.push(`row ${i}: lane ${e.lane} passes its own commit`)
    if (r.ins.length && !r.ins.some((e) => e.lane === r.col)) bad.push(`row ${i}: dot not on first incoming lane`)
    const next = new Map<number, string>()
    for (const e of pass) next.set(e.lane, open.get(e.lane)!)
    const parents = [...new Set(c.parents)]
    if (r.outs.length !== parents.length) bad.push(`row ${i}: ${r.outs.length} outs for ${parents.length} parents`)
    parents.forEach((p, k) => {
      const o = r.outs[k]
      if (!o) return
      const had = next.get(o.lane)
      if (had !== undefined && had !== p) bad.push(`row ${i}: out to lane ${o.lane} collides with ${had}`)
      next.set(o.lane, p)
    })
    open = next
  })
  return bad
}
