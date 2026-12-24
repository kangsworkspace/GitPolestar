import { useEffect, useMemo, useState, type CSSProperties, type RefObject } from 'react'
import { tipRefs } from '@shared/drop'
import { t } from '@shared/i18n'
import { canDrop, canLand, pairKey, useDrop } from '../drop'
import type { Chip } from '../format'
import { starPath } from '../graph/render'
import { joinLine, type Point } from '../sky'
import { useStore } from '../store'
import { refSource } from './refDrag'

const refOf = (c: Chip) => ({ kind: c.kind, name: c.name, head: c.head, key: c.key })

/** The branch a drop on a row's star means: the first of its branches that can take it. */
export function landing(chips: Chip[]): { key: string; ref: ReturnType<typeof refOf> } | undefined {
  const all = tipRefs(chips.map(refOf))
  const ref = all.find((r) => canDrop(r)) ?? all.find((r) => canLand(r))
  return ref && { key: ref.key, ref }
}

/** 드래그로 병합 (12-24): the star at a branch's tip can be held. While one is, the stars that would take it wear a ring. */
export function Grab({ chips, at, x, color }: { chips: Chip[]; at: string; x: number; color: string }) {
  const root = useStore((s) => s.active)
  const src = useDrop((s) => s.src)
  const ref = useMemo(() => tipRefs(chips.map(refOf))[0], [chips])
  if (!ref || !root) return null
  const can = !!src && src.at !== at && !!landing(chips)
  return (
    <i
      className="grab"
      style={{ '--x': `${x}px`, '--c': color } as CSSProperties}
      data-can={can || undefined}
      data-held={src?.at === at || undefined}
      title={t('graph.grab', { name: ref.name })}
      {...refSource(root, ref, at, false)}
    />
  )
}

/**
 * The line of 드래그로 병합, over the whole list (its coordinates, as Flight): from the star that is held to the
 * pointer, onto the star it would join, and there while the menu is open and the merge runs.
 */
export function JoinLine({
  root,
  list,
  left,
  star,
  color,
  lane,
  r
}: {
  root: string
  /** The scrolled element · its content */
  list: RefObject<HTMLDivElement | null>
  /** Where the graph column starts */
  left: () => number
  /** Where a commit's star is, in the graph column. undefined = not in the list */
  star: (hash: string) => Point | undefined
  color: (hash: string) => string
  lane: number
  /** Radius the line keeps clear of a star */
  r: number
}) {
  const src = useDrop((s) => (s.src?.root === root ? s.src : null))
  const to = useDrop((s) => s.to)
  const menu = useDrop((s) => (s.menu?.root === root ? s.menu : null))
  const bond = useDrop((s) => (s.bond?.root === root ? s.bond : null))
  const pair = useDrop((s) => s.pair)
  const clash = useDrop((s) => (menu ? menu.clash : s.src && s.pair ? (s.clash[pairKey(root, s.pair)] ?? 0) : 0))
  const [at, setAt] = useState<Point | null>(null)

  useEffect(() => {
    if (!src) return setAt(null)
    const follow = (e: DragEvent) => {
      const box = list.current
      if (!box) return
      const b = box.getBoundingClientRect()
      const x = Math.max(b.left, Math.min(b.left + box.clientWidth, e.clientX))
      const y = Math.max(b.top, Math.min(b.top + box.clientHeight, e.clientY))
      setAt({ x: x - b.left + box.scrollLeft - left(), y: y - b.top + box.scrollTop })
    }
    // Its row can go away during a drag (a commit rewritten outside): then no dragend comes. No mouse move
    // comes during a drag either, so one without a button held means it is over.
    const done = (e: MouseEvent) => !e.buttons && useDrop.getState().end()
    window.addEventListener('dragover', follow)
    window.addEventListener('mousemove', done)
    return () => {
      window.removeEventListener('dragover', follow)
      window.removeEventListener('mousemove', done)
    }
  }, [src, list, left])

  const held = menu?.line ?? bond
  const from = src?.at ?? held?.from
  const end = src ? to : held?.to
  const a = from ? star(from) : undefined
  const b = end ? star(end) : src ? at : undefined
  if (!from || !a || !b) return null
  const back = src ? !!pair && pair.other !== src.name : held?.back
  const line = joinLine(a, b, { lane, trim: [r, end ? r : r / 2] })
  if (!line) return null
  const on = !end ? 'free' : bond ? 'bond' : clash ? 'clash' : 'ok'
  return (
    <svg className="joinl" width={1} height={1} style={{ left: left(), '--c': on === 'free' ? color(from) : on === 'clash' ? 'var(--err)' : 'var(--acc)' } as CSSProperties} data-on={on} data-back={back || undefined} aria-hidden="true">
      <path className="ln" d={line.d} />
      {end && <path className="lt" d={line.d} pathLength={1} />}
      {line.stars.map((p, i) => (
        <path key={i} className="st" d={starPath(p.x, p.y, i % 2 ? r / 2.4 : r / 1.7, 0.26)} style={{ '--i': i } as CSSProperties} />
      ))}
      {end ? [a, b].map((p, i) => <circle key={i} className="ring" cx={p.x} cy={p.y} r={r} />) : <path className="st tip" d={starPath(b.x, b.y, r * 0.8, 0.26)} />}
    </svg>
  )
}
