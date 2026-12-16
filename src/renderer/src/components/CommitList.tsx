import { useVirtualizer } from '@tanstack/react-virtual'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { t } from '@shared/i18n'
import type { Commit, RefList } from '@shared/types'
import type { LayoutRow } from '../graph/layout'
import { colorVar, graphWidth, rowPrims } from '../graph/render'
import type { GraphMarks, GraphTokens, Theme } from '../theme/types'
import { resolveLook } from '../theme'
import { chipsFor, shortDate, shortHash, type Chip } from '../format'
import { branchMenu, checkoutRow, commitMenu, switchToRef } from '../menus'
import { ancestorMask } from '../rows'
import { useStore, WIP, type Tab } from '../store'
import { Band } from './Band'
import { Chips, type ChipHandlers } from './Chips'
import { Toast } from './Toast'
import { useDrag } from './Splitter'

/** Lanes shown before the graph column starts clipping (user can widen it). */
const AUTO_MAX_LANES = 10
/** Load the next page when this many rows remain below the viewport. */
const PREFETCH_ROWS = 60
/** Below this list width (CSS pixels) the author column steps aside so messages stay readable. */
const COMPACT_WIDTH = 640

const GraphCell = memo(function GraphCell({
  row,
  commit,
  isWip,
  isHead,
  g,
  laneCount,
  width,
  marks
}: {
  row: LayoutRow
  commit: Commit
  isWip: boolean
  isHead: boolean
  g: GraphTokens
  laneCount: number
  width: number
  marks: GraphMarks
}) {
  const tag = commit.refs.some((r) => r.kind === 'tag')
  const p = rowPrims(row, { merge: commit.parents.length > 1, head: isHead, wip: isWip, stash: !!commit.stash, tag }, g, laneCount, marks)
  return (
    <svg className="gcell" width={width} height={g.rh} aria-hidden="true">
      {p.paths.map((x, i) => (
        <path key={i} d={x.d} stroke={x.color} className={x.dashed ? 'edge dashed' : 'edge'} />
      ))}
      {p.dots.map((d, i) =>
        d.kind === 'circle' ? (
          <circle key={i} className={d.cls} cx={d.cx} cy={d.cy} r={d.r} fill={d.fill} stroke={d.stroke} strokeWidth={d.sw} strokeDasharray={d.dash} opacity={d.opacity} />
        ) : d.kind === 'path' ? (
          <path key={i} className={d.cls} d={d.d} fill={d.fill} stroke={d.stroke} strokeWidth={d.sw} />
        ) : (
          <rect key={i} x={d.x} y={d.y} width={d.w} height={d.h} rx={d.rx} fill={d.fill} />
        )
      )}
    </svg>
  )
})

export function CommitList({ tab, theme }: { tab: Tab; theme: Theme }) {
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
  // Narrow list (small window, wide detail): drop the author column first; past that the
  // message keeps a readable width and the list scrolls sideways with its header.
  const [compact, setCompact] = useState(false)
  const headRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setCompact(el.clientWidth < COMPACT_WIDTH))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const cols = [
    'var(--col-ref)',
    `${gw}px`,
    'minmax(calc(var(--col-ref) * 1.4),1fr)',
    compact ? null : 'var(--col-author)',
    'var(--col-date)',
    theme.showHash ? 'var(--col-hash)' : null
  ]
    .filter(Boolean)
    .join(' ')

  const virt = useVirtualizer({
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
  const last = items.length ? items[items.length - 1].index : 0
  useEffect(() => {
    if (!tab.end && !tab.loading && last > tab.list.length - PREFETCH_ROWS) void loadMore(tab.root)
  }, [last, tab.end, tab.loading, tab.list.length, tab.root, loadMore])

  const headHash = tab.refs?.head.hash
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

  const gStart = useRef(gw)
  const drag = useDrag((dx) => setLayout({ graph: Math.max(graphWidth(g, 1), gStart.current + dx) }))

  return (
    <div className="center">
      <Band tab={tab} />
      <div className="lhead" ref={headRef} style={{ gridTemplateColumns: cols }}>
        <span>{t('list.col.refs')}</span>
        <span className="ghead">
          <span className="gname">{t('list.col.graph')}</span>
          <span
            className="colgrip"
            role="separator"
            aria-label={t('list.graphWidth')}
            title={t('list.graphWidthTip')}
            onPointerDown={(e) => {
              gStart.current = gw
              drag(e)
            }}
            onDoubleClick={() => setLayout({ graph: null })}
          />
        </span>
        <span>{t('common.message')}</span>
        {!compact && <span>{t('list.col.author')}</span>}
        <span className="right">{t('list.col.date')}</span>
        {theme.showHash && <span>{t('list.col.hash')}</span>}
      </div>
      <div
        className={mask ? 'lscroll focusing' : 'lscroll'}
        ref={scrollRef}
        onScroll={(e) => {
          if (headRef.current) headRef.current.scrollLeft = e.currentTarget.scrollLeft
        }}
        tabIndex={0}
        onKeyDown={onKey}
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
                compact={compact}
                top={it.start}
                g={g}
                marks={marks}
                laneCount={laneCount}
                gw={gw}
                refs={tab.refs}
                showHash={!!theme.showHash}
                dim={!!mask && !mask[it.index]}
                on={handlers}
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
        </div>
        {tab.loading && tab.list.length > 0 && <div className="more">{t('list.more')}</div>}
      </div>
      <Toast tab={tab} />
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
  compact: boolean
  top: number
  g: GraphTokens
  laneCount: number
  marks: GraphMarks
  gw: number
  refs?: RefList
  showHash: boolean
  dim: boolean
  on: ChipHandlers
  onFocusRef: (on: boolean) => void
  onSelect: () => void
  onOpen: () => void
  onMenu: () => void
}) {
  const { commit: c } = p
  const chips = useMemo(() => chipsFor(c.refs, p.refs), [c.refs, p.refs])
  const laneColor = colorVar(p.row.color, p.laneCount)
  const cls = ['row', p.selected && 'sel', p.isWip && 'wip', c.stash && 'st', p.dim && 'dim'].filter(Boolean).join(' ')
  const on = useMemo<ChipHandlers>(() => ({ ...p.on, hover: (x) => p.onFocusRef(!!x) }), [p.on, p.onFocusRef])
  return (
    <div
      className={cls}
      role="option"
      aria-selected={p.selected}
      data-hash={c.hash}
      style={{ gridTemplateColumns: p.cols, transform: `translateY(${p.top}px)` }}
      onMouseDown={(e) => e.button === 0 && p.onSelect()}
      onDoubleClick={p.onOpen}
      onContextMenu={(e) => {
        e.preventDefault()
        p.onSelect()
        p.onMenu()
      }}
    >
      <div className="refs">
        <Chips chips={chips} color={laneColor} on={on} />
      </div>
      <div className="gwrap">
        <GraphCell row={p.row} commit={c} isWip={p.isWip} isHead={p.isHead} g={p.g} laneCount={p.laneCount} width={p.gw} marks={p.marks} />
      </div>
      <div className="msg">
        {c.stash && <span className="sth">{t('stash.title')}</span>}
        <span className="mt">{c.subject}</span>
      </div>
      {!p.compact && (
        <div className="au" title={c.email}>
          {c.author}
        </div>
      )}
      <div className="when">{p.isWip ? '' : shortDate(c.time)}</div>
      {p.showHash && <div className="hs">{c.hash === WIP ? '' : c.stash ? c.stash.replace('stash@', '') : shortHash(c.hash)}</div>}
    </div>
  )
})
