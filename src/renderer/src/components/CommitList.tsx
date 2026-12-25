import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { tipRefs } from '@shared/drop'
import { t } from '@shared/i18n'
import type { Commit, RefList } from '@shared/types'
import { facesOf } from '../graph/faces'
import type { LayoutRow } from '../graph/layout'
import { colorVar, dotPrims, graphWidth, isCut, laneX, POLE_BODY, POLE_HALO, POLE_HALO_FLAT, rowPrims, starPath, type DotPrim } from '../graph/render'
import type { GraphMarks, GraphTokens, Theme } from '../theme/types'
import { resolveLook } from '../theme'
import { chipsFor, shortDate, shortHash, type Chip } from '../format'
import { headMenu } from '../menuPlaces'
import { branchMenu, checkoutRow, commitMenu, switchToRef } from '../menus'
import { ancestorMask } from '../rows'
import { flightPath, foresee, type Foresee, type Point } from '../sky'
import { colWidths, dragCol, template, type ColId } from '../cols'
import { useDrop } from '../drop'
import { useStore, WIP, type Tab } from '../store'
import { Band } from './Band'
import { Chips, type ChipHandlers } from './Chips'
import { Face } from './Face'
import { Flight } from './Flight'
import { Icon } from './Icon'
import { Grab, JoinLine, landing } from './JoinLine'
import { refTarget } from './refDrag'
import { Toast } from './Toast'
import { ViewBar } from './ViewBar'
import { useDrag } from './Splitter'

/** Lanes shown before the graph column starts clipping (user can widen it). */
const AUTO_MAX_LANES = 10
/** Load the next page when this many rows remain below the viewport. */
const PREFETCH_ROWS = 60
/** motion.css: the polestar has landed and its trail is gone by then. */
const FLIGHT_MS = 900

/** The two fills of the polestar, once for the whole list (colours: styles.css .poledefs). Not display: none — a hidden gradient paints nothing. */
function PoleDefs() {
  return (
    <svg className="poledefs" aria-hidden="true">
      <defs>
        <radialGradient id={POLE_HALO}>
          <stop className="h0" offset={0} />
          <stop className="h0" offset={POLE_HALO_FLAT} />
          <stop className="h1" offset={(1 + POLE_HALO_FLAT) / 2} />
          <stop className="h2" offset={1} />
        </radialGradient>
        <radialGradient id={POLE_BODY}>
          <stop className="b0" offset={0} />
          <stop className="b0" offset={0.18} />
          <stop className="b1" offset={0.64} />
          <stop className="b2" offset={1} />
        </radialGradient>
      </defs>
    </svg>
  )
}

function Dots({ dots }: { dots: DotPrim[] }) {
  return dots.map((d, i) =>
    d.kind === 'circle' ? (
      <circle key={i} className={d.cls} cx={d.cx} cy={d.cy} r={d.r} fill={d.fill} stroke={d.stroke} strokeWidth={d.sw} strokeDasharray={d.dash} opacity={d.opacity} />
    ) : d.kind === 'path' ? (
      <path key={i} className={d.cls} d={d.d} fill={d.fill} stroke={d.stroke} strokeWidth={d.sw} />
    ) : (
      <rect key={i} x={d.x} y={d.y} width={d.w} height={d.h} rx={d.rx} fill={d.fill} />
    )
  )
}

const GraphCell = memo(function GraphCell({
  row,
  commit,
  isWip,
  isHead,
  g,
  laneCount,
  width,
  marks,
  born,
  soon,
  face
}: {
  row: LayoutRow
  commit: Commit
  isWip: boolean
  isHead: boolean
  g: GraphTokens
  laneCount: number
  width: number
  marks: GraphMarks
  /** Just came from a remote: a spark over the dot */
  born: boolean
  /** The polestar would be here (foresee) */
  soon: boolean
  /** Who made it is shown without pointing (graph/faces.ts) */
  face: boolean
}) {
  const tag = commit.refs.some((r) => r.kind === 'tag')
  const flags = { merge: commit.parents.length > 1, head: isHead, wip: isWip, stash: !!commit.stash, tag }
  const p = rowPrims(row, flags, g, laneCount, marks)
  // Too narrow for this commit's lane: who made it stays at the edge. HEAD · 작업 중 · stash keep their own mark.
  const cut = isCut(g, width, row.col)
  const own = isHead || isWip || !!commit.stash
  const r = g.dot + g.headGap + g.lw
  const color = colorVar(row.color, laneCount)
  return (
    <>
    <svg className="gcell" width={width} height={g.rh} aria-hidden="true">
      {p.paths.map((x, i) => (
        <path key={i} d={x.d} stroke={x.color} className={x.dashed ? 'edge dashed' : 'edge'} />
      ))}
      <g className="dots">
        <Dots dots={p.dots} />
      </g>
      {born && <path className="spark" d={starPath(laneX(g, row.col), g.rh / 2, g.dot * 3, 0.2)} fill={color} />}
      {soon && <path className="soonstar" d={starPath(laneX(g, row.col), g.rh / 2, g.dot + g.headGap + 0.5, 0.26)} />}
    </svg>
      {cut && own && (
        <svg className="gpin" width={2 * r} height={g.rh} aria-hidden="true">
          <Dots dots={dotPrims(r, g.rh / 2, flags, color, g, marks)} />
        </svg>
      )}
      {!own && <Face author={commit.author} email={commit.email} lanes={laneCount} line={color} x={laneX(g, row.col)} shy={!face && !cut} />}
    </>
  )
})

export function CommitList({ tab, theme, children }: { tab: Tab; theme: Theme; children?: ReactNode }) {
  const g = theme.g
  // The marks object must keep its identity across renders (memo'd rows).
  const marks = useMemo(() => resolveLook(theme).marks, [theme])
  const laneCount = theme.L.length
  const graphSetting = useStore((s) => s.settings.layout.graph)
  const setLayout = useStore((s) => s.setLayout)
  const select = useStore((s) => s.select)
  const loadMore = useStore((s) => s.loadMore)
  const scrollRef = useRef<HTMLDivElement>(null)

  const autoWidth = graphWidth(g, Math.min(tab.lanes, AUTO_MAX_LANES))
  const gw = graphSetting ?? autoWidth
  const saved = useStore((s) => s.settings.layout.cols)
  // The list's own width decides when 이름표 gives way (colWidths).
  const [listWidth, setListWidth] = useState(Infinity)
  const headRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setListWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const w = colWidths({ ref: theme.m.refCol, hash: theme.m.hashCol }, saved, listWidth, gw)
  const cols = template(w, gw, !!theme.showHash)

  // 드래그로 병합 (12-24): the row whose star is held stays mounted while the list scrolls — an element that
  // is gone gets no dragend.
  const held = useDrop((s) => (s.src?.root === tab.root ? tab.index.get(s.src.at) : undefined))
  const rangeExtractor = useCallback(
    (r: Range) => {
      const out = defaultRangeExtractor(r)
      return held === undefined || held >= r.count || out.includes(held) ? out : [...out, held].sort((a, b) => a - b)
    },
    [held]
  )
  const virt = useVirtualizer({
    rangeExtractor,
    count: tab.list.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => g.rh,
    overscan: 20
  })

  // Row height is a skin token: re-measure when the skin changes.
  useEffect(() => {
    virt.measure()
  }, [g.rh, virt])

  const items = virt.getVirtualItems()
  const last = virt.range?.endIndex ?? 0
  useEffect(() => {
    if (!tab.end && !tab.loading && last > tab.list.length - PREFETCH_ROWS) void loadMore(tab.root)
  }, [last, tab.end, tab.loading, tab.list.length, tab.root, loadMore])

  const headHash = tab.refs?.head.hash
  const faces = useMemo(() => facesOf(tab.list, tab.rows, headHash), [tab.list, tab.rows, headHash])
  // 2판: while a label is hovered, rows that aren't its ancestors are dimmed.
  const mask = useMemo(() => (tab.focus ? ancestorMask(tab.list, tab.index, tab.focus) : null), [tab.focus, tab.list, tab.index])
  const setFocus = useStore((s) => s.setFocus)
  const handlers = useMemo<ChipHandlers>(() => {
    const t = () => useStore.getState().tabs.find((x) => x.root === tab.root)
    return {
      dbl: (c: Chip) => {
        const cur = t()
        if (cur && (c.kind === 'local' || c.kind === 'remote')) switchToRef(cur, c)
      },
      menu: (c: Chip) => {
        const cur = t()
        if (!cur) return
        const r = cur.refs?.refs.find((x) => x.full === c.key)
        branchMenu(cur, { kind: c.kind, name: c.name, target: r?.target })
      },
      hover: () => undefined
    }
  }, [tab.root])
  // 「누르면 이렇게」 (12-16): Commit · Push · Pull under the pointer, shown faintly on the rows it would touch.
  const hint = useStore((s) => s.hint)
  const plan = useMemo(
    () => foresee({ refs: tab.refs, status: tab.status, wip: tab.wip, index: tab.index, draft: tab.draft }, hint),
    [hint, tab.refs, tab.status, tab.wip, tab.index, tab.draft]
  )

  // 북극성 이동 (12-16): HEAD went to a row that was already here — the star flies there. A commit that is
  // new in the list has its own birth instead (motion.css .pole).
  const [flight, setFlight] = useState<{ path: string; left: number; to: string; at: number } | null>(null)
  const was = useRef<{ root: string; head?: string; star: Point; index: Map<string, number> } | null>(null)
  /** Where a commit's star is drawn, in the graph column */
  const starAt = useCallback(
    (i: number): Point => {
      const col = tab.rows[i].col
      return { x: isCut(g, gw, col) ? gw - (g.dot + g.headGap + g.lw) : laneX(g, col), y: i * g.rh + g.rh / 2 }
    },
    [tab.rows, g, gw]
  )
  const starOf = useCallback(
    (hash: string) => {
      const i = tab.index.get(hash)
      return i === undefined || !tab.rows[i] ? undefined : starAt(i)
    },
    [tab.index, tab.rows, starAt]
  )
  const colorOf = (hash: string) => colorVar(tab.rows[tab.index.get(hash) ?? -1]?.color ?? -1, laneCount)
  const graphLeft = useCallback(() => {
    const cell = scrollRef.current?.querySelector<HTMLElement>('.gwrap')
    return cell ? (cell.parentElement?.offsetLeft ?? 0) + cell.offsetLeft : 0
  }, [])
  useLayoutEffect(() => {
    const at = headHash === undefined ? undefined : tab.index.get(headHash)
    const old = was.current
    if (at === undefined || !tab.rows[at]) {
      was.current = null
      return
    }
    const star = starAt(at)
    was.current = { root: tab.root, head: headHash, star, index: tab.index }
    const el = scrollRef.current
    if (!el || !headHash || old?.root !== tab.root || old.head === headHash || !old.index.has(headHash)) return
    if (document.documentElement.dataset.motion !== 'on' || marks.head !== 'polestar') return
    const path = flightPath(old.star, star, { top: el.scrollTop, height: el.clientHeight, row: g.rh, lane: g.lane })
    if (path) setFlight({ path, left: graphLeft(), to: headHash, at: Date.now() })
  }, [headHash, tab.root, tab.index, tab.rows, g, marks, starAt, graphLeft])
  useEffect(() => {
    if (!flight) return
    const h = setTimeout(() => setFlight(null), FLIGHT_MS)
    return () => clearTimeout(h)
  }, [flight])

  const selIndex = tab.selected ? (tab.index.get(tab.selected) ?? -1) : -1

  // Keep the selected row visible when it changes from outside (sidebar, parents link).
  useEffect(() => {
    if (selIndex >= 0) virt.scrollToIndex(selIndex, { align: 'auto' })
  }, [selIndex, virt])

  const move = useCallback(
    (delta: number) => {
      if (!tab.list.length) return
      const i = Math.max(0, Math.min(tab.list.length - 1, (selIndex < 0 ? -1 : selIndex) + delta))
      void select(tab.root, tab.list[i].hash)
    },
    [selIndex, select, tab.list, tab.root]
  )

  const onKey = (e: React.KeyboardEvent) => {
    const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? g.rh) / g.rh) - 1)
    const keys: Record<string, number> = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1, PageDown: page, PageUp: -page }
    if (e.key in keys) {
      e.preventDefault()
      move(keys[e.key])
    } else if (e.key === 'Home') {
      e.preventDefault()
      move(-tab.list.length)
    } else if (e.key === 'End') {
      e.preventDefault()
      move(tab.list.length)
    }
  }

  const start = useRef(0)
  const dragGraph = useDrag((dx) => setLayout({ graph: Math.max(graphWidth(g, Math.min(tab.lanes, 2)), start.current + dx) }))
  const id = useRef<ColId>('ref')
  const dragSide = useDrag((dx) => setLayout({ cols: { ...saved, [id.current]: dragCol(id.current, start.current, dx) } }))
  const grip = (col: ColId | 'graph', name: string) => (
    <span
      className="colgrip"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('list.colWidth', { col: name })}
      title={t('list.colWidthTip')}
      onPointerDown={(e) => {
        start.current = col === 'graph' ? gw : w[col]
        if (col === 'graph') return dragGraph(e)
        id.current = col
        dragSide(e)
      }}
      onDoubleClick={() => setLayout(col === 'graph' ? { graph: null } : { cols: { ...saved, [col]: undefined } })}
    />
  )
  const head = (col: ColId | 'graph', name: string) => (
    <span className={col === 'ref' || col === 'graph' ? 'hc' : 'hc after'}>
      <span className="hn">{name}</span>
      {grip(col, name)}
    </span>
  )

  return (
    <div className="center">
      <Band tab={tab} />
      <ViewBar tab={tab} />
      <PoleDefs />
      <div
        className="lhead"
        ref={headRef}
        style={{ gridTemplateColumns: cols }}
        onContextMenu={(e) => {
          e.preventDefault()
          headMenu()
        }}
      >
        {head('ref', t('list.col.refs'))}
        {head('graph', t('list.col.graph'))}
        <span className="hc">
          <span className="hn">{t('common.message')}</span>
        </span>
        {theme.showHash && head('hash', t('list.col.hash'))}
      </div>
      <div
        className={mask ? 'lscroll focusing' : 'lscroll'}
        ref={scrollRef}
        onScroll={(e) => {
          if (headRef.current) headRef.current.scrollLeft = e.currentTarget.scrollLeft
        }}
        tabIndex={0}
        onKeyDown={onKey}
        // Let go over nothing: taken here, so the drag ends at once instead of flying back first.
        onDragOver={(e) => useDrop.getState().src && e.preventDefault()}
        onDrop={() => useDrop.getState().end()}
        role="listbox"
        aria-label={t('list.title')}
      >
        <div className="vlist" style={{ height: `${virt.getTotalSize()}px` }}>
          {items.map((it) => {
            const c = tab.list[it.index]
            const row = tab.rows[it.index]
            if (!c || !row) return null
            const isWip = tab.wip && it.index === 0
            return (
              <Row
                key={c.hash}
                commit={c}
                row={row}
                isWip={isWip}
                isHead={!isWip && c.hash === headHash}
                selected={c.hash === tab.selected}
                cols={cols}
                face={!!faces[it.index]}
                fade={gw < graphWidth(g, tab.lanes)}
                top={it.start}
                g={g}
                marks={marks}
                laneCount={laneCount}
                gw={gw}
                refs={tab.refs}
                showHash={!!theme.showHash}
                dim={!!mask && !mask[it.index]}
                on={handlers}
                born={tab.arrived?.get(c.hash)}
                landing={flight?.to === c.hash}
                soon={plan?.row === c.hash ? plan : undefined}
                leaves={plan?.from?.row === c.hash ? plan.from : undefined}
                onFocusRef={(on: boolean) => setFocus(tab.root, on ? c.hash : null)}
                onSelect={() => void select(tab.root, c.hash)}
                onOpen={() => {
                  const cur = useStore.getState().tabs.find((x) => x.root === tab.root)
                  if (cur) checkoutRow(cur, c.hash)
                }}
                onMenu={() => {
                  const cur = useStore.getState().tabs.find((x) => x.root === tab.root)
                  if (cur) commitMenu(cur, c.hash)
                }}
              />
            )
          })}
          <JoinLine root={tab.root} list={scrollRef} left={graphLeft} star={starOf} color={colorOf} lane={g.lane} r={g.dot + g.headGap + g.lw} />
          {flight && <Flight key={flight.at} path={flight.path} left={flight.left} r={g.dot + g.headGap + 0.5} />}
        </div>
        {tab.loading && tab.list.length > 0 && <div className="more">{t('list.more')}</div>}
      </div>
      <Toast tab={tab} />
      {children}
    </div>
  )
}

const Row = memo(function Row(p: {
  commit: Commit
  row: LayoutRow
  isWip: boolean
  isHead: boolean
  selected: boolean
  cols: string
  face: boolean
  fade: boolean
  top: number
  g: GraphTokens
  laneCount: number
  marks: GraphMarks
  gw: number
  refs?: RefList
  showHash: boolean
  dim: boolean
  on: ChipHandlers
  /** Came with the last fetch: its turn to light up */
  born?: number
  /** The polestar is flying here */
  landing: boolean
  /** What this row would get · lose (foresee) */
  soon?: Foresee
  leaves?: Foresee['from']
  onFocusRef: (on: boolean) => void
  onSelect: () => void
  onOpen: () => void
  onMenu: () => void
}) {
  const { commit: c } = p
  const chips = useMemo(() => chipsFor(c.refs, p.refs), [c.refs, p.refs])
  const laneColor = colorVar(p.row.color, p.laneCount)
  const cls = ['row', p.selected && 'sel', p.isWip && 'wip', c.stash && 'st', p.dim && 'dim'].filter(Boolean).join(' ')
  const tip = useMemo(() => (tipRefs(chips).length ? refTarget(() => (useDrop.getState().src?.at === c.hash ? undefined : landing(chips)), c.hash) : undefined), [chips, c.hash])
  const on = useMemo<ChipHandlers>(() => ({ ...p.on, hover: (x) => p.onFocusRef(!!x) }), [p.on, p.onFocusRef])
  return (
    <div
      className={cls}
      role="option"
      aria-selected={p.selected}
      data-hash={c.hash}
      data-born={p.born}
      data-landing={p.landing || undefined}
      data-leaves={p.leaves?.star || undefined}
      style={{ gridTemplateColumns: p.cols, transform: `translateY(${p.top}px)`, ...(p.born === undefined ? {} : { '--step': p.born }) } as React.CSSProperties}
      onMouseDown={(e) => e.button === 0 && p.onSelect()}
      onDoubleClick={p.onOpen}
      onContextMenu={(e) => {
        e.preventDefault()
        p.onSelect()
        p.onMenu()
      }}
    >
      <div className="refs">
        {p.soon?.chip && (
          <span className={`chip soon ${p.soon.chip.kind === 'head' ? 'head' : 'rm'}`} aria-hidden="true">
            <Icon name={p.soon.chip.kind === 'head' ? 'check' : 'cloud'} small />
            <span className="nm">{p.soon.chip.name}</span>
          </span>
        )}
        <Chips chips={chips} color={laneColor} on={on} leaves={p.leaves?.chip} at={c.hash} />
      </div>
      <div className={p.fade ? 'gwrap fade' : 'gwrap'} title={c.author && `${c.author} · ${shortDate(c.time)}`} {...tip}>
        <GraphCell row={p.row} commit={c} isWip={p.isWip} isHead={p.isHead} g={p.g} laneCount={p.laneCount} width={p.gw} marks={p.marks} born={p.born !== undefined} soon={!!p.soon?.star} face={p.face} />
        {tip && <Grab chips={chips} at={c.hash} x={isCut(p.g, p.gw, p.row.col) ? p.gw - (p.g.dot + p.g.headGap + p.g.lw) : laneX(p.g, p.row.col)} color={laneColor} />}
      </div>
      <div className="msg">
        {c.stash && <span className="sth">{t('stash.title')}</span>}
        {p.soon?.text && (
          <span className="mt soon" aria-hidden="true">
            {p.soon.text}
          </span>
        )}
        {(!p.soon?.text || !!p.soon.rest) && <span className="mt">{p.soon?.rest ? t('list.wip', { n: p.soon.rest }) : c.subject}</span>}
      </div>
      {p.showHash && <div className="hs">{c.hash === WIP ? '' : c.stash ? c.stash.replace('stash@', '') : shortHash(c.hash)}</div>}
    </div>
  )
})
