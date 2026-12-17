import type { CSSProperties, DragEvent, MouseEvent } from 'react'
import type { Chip } from '../format'
import { Icon } from './Icon'
import { usePr, usePrMap } from '../pr'
import { PrDot, prTip } from './PrMarks'
import { ClashMark } from './Motion'
import { useStore } from '../store'
import { useClashMap } from '../predict'
import { t } from '@shared/i18n'
import { clashTitle } from '@shared/predict'
import { canDrop, canLand, clashFor, useDrop } from '../drop'

const DRAG_TYPE = 'application/x-gitpolestar-ref'

export interface ChipHandlers {
  /** Double click — switch (2판) */
  dbl?: (c: Chip) => void
  menu?: (c: Chip, e: MouseEvent) => void
  /** Hover — dim what isn't an ancestor (2판) */
  hover?: (c: Chip | null) => void
}

export function Chips({ chips, color, on, leaves }: { chips: Chip[]; color: string; on?: ChipHandlers; leaves?: string }) {
  const prs = usePrMap()
  // 충돌 미리 알림 (M4c): a label of a branch that would collide with HEAD gets two leaning stars.
  const active = useStore((s) => s.active)
  const headName = useStore((s) => s.tabs.find((t) => t.root === s.active)?.refs?.head.branch)
  const clashes = useClashMap(active ?? '')
  // 이름표 끌어 놓기 (M5): only the graph's labels (they have handlers), never tags.
  const dragging = useDrop((s) => !!s.src)
  const over = useDrop((s) => s.over)
  const joined = useDrop((s) => s.joined)
  useDrop((s) => s.clash)
  if (!chips.length) return null
  const drag = (c: Chip) => {
    if (!on?.dbl || c.kind === 'tag' || !active) return {}
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.setData(DRAG_TYPE, c.name)
        e.dataTransfer.effectAllowed = 'move'
        useDrop.getState().start(active, ref(c))
      },
      onDragEnd: () => useDrop.getState().end(),
      onDragEnter: (e: DragEvent) => {
        if (!canLand(ref(c))) return
        e.preventDefault()
        useDrop.getState().enter(c.key, ref(c))
      },
      onDragOver: (e: DragEvent) => {
        if (!canLand(ref(c))) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (useDrop.getState().over !== c.key) useDrop.getState().enter(c.key, ref(c))
      },
      // Moving onto the label's own text / icon is not leaving it.
      onDragLeave: (e: DragEvent) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
        useDrop.getState().leave(c.key)
      },
      onDrop: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
        e.preventDefault()
        e.stopPropagation()
        useDrop.getState().drop(ref(c), e.clientX, e.clientY)
      }
    }
  }
  /** While dragging: the label under the pointer (data-drop) — its stars shake when the two would collide. */
  const dropState = (c: Chip) => {
    const j = joined && joined.root === active && joined.name === c.name && Date.now() - joined.at < 1500 ? { 'data-joined': true } : {}
    if (!dragging || over !== c.key) return j
    const pair = canDrop(ref(c))
    return { ...j, 'data-drop': clashFor(active ?? '', pair) > 0 ? 'clash' : 'ok' }
  }
  const ref = (c: Chip) => ({ kind: c.kind, name: c.name, head: c.head })
  const clashTag = (c: Chip) => {
    // Dragging a label over this one and the two would collide: its stars (they shake — motion.css).
    if (dragging && over === c.key && clashFor(active ?? '', canDrop(ref(c))) > 0 && !clashes.has(c.name)) return <ClashMark title={t('predict.mark')} />
    if (c.kind === 'tag' || !clashes.size || !headName) return null
    if (c.head) {
      const first = [...clashes.values()].find((x) => x.kind !== 'branch')
      return first ? <ClashMark title={clashTitle(headName, first)} /> : null
    }
    const it = clashes.get(c.name)
    return it ? <ClashMark title={clashTitle(headName, it)} /> : null
  }
  // The open PR of a branch (M4b): 「#42」 on its label — local, HEAD, or remote (origin/x → x) —
  // with a dot for how it stands. Pressing it opens the PR.
  const prOf = (c: Chip) => (c.kind === 'tag' || c.kind === 'head' ? undefined : prs.get(c.kind === 'remote' ? c.name.replace(/^[^/]+\//, '') : c.name))
  const prTag = (c: Chip) => {
    const p = prOf(c)
    return p ? (
      <span
        className="prn"
        role="button"
        aria-label={t('pr.menu.view', { n: p.number })}
        title={prTip(p)}
        onClick={(e) => {
          e.stopPropagation()
          if (active) usePr.getState().openView(active, p.number)
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        #{p.number}
        <PrDot pr={p} />
      </span>
    ) : null
  }
  const style = { '--c': color } as CSSProperties
  // 「누르면 이렇게」 (12-16): the label that would go elsewhere fades (`leaves` = its key).
  const away = (c: Chip) => (leaves === c.key ? { 'data-leaves': true } : {})
  const h = (c: Chip) =>
    on
      ? {
          onDoubleClick: (e: MouseEvent) => {
            e.stopPropagation()
            on.dbl?.(c)
          },
          onContextMenu: (e: MouseEvent) => {
            e.preventDefault()
            e.stopPropagation()
            on.menu?.(c, e)
          },
          onMouseEnter: () => on.hover?.(c),
          onMouseLeave: () => on.hover?.(null)
        }
      : {}
  // 이름표: one markup, the skin picks the shape with html[data-chip] (tint · outline · solid · bracket · dot).
  return (
    <>
      {chips.map((c) => {
        if (c.kind === 'tag')
          return (
            <span key={c.key} className="chip tg" title={c.title} {...h(c)}>
              <Icon name="tag" small />
              <span className="nm">{c.name}</span>
            </span>
          )
        if (c.kind === 'remote')
          return (
            <span key={c.key} className="chip rm" style={style} title={on?.dbl ? t('chip.switchTip', { name: c.title }) : c.title} {...h(c)} {...drag(c)} {...dropState(c)} {...away(c)}>
              <Icon name="cloud" small />
              <span className="nm">{c.name}</span>
              {prTag(c)}
              {clashTag(c)}
            </span>
          )
        if (c.head)
          return (
            <span key={c.key} className="chip head" style={style} title={c.title} {...h(c)} {...drag(c)} {...dropState(c)} {...away(c)}>
              <Icon name="check" small />
              <span className="nm">{c.name}</span>
              {c.ahead > 0 && <span className="ab">↑{c.ahead}</span>}
              {c.behind > 0 && <span className="ab">↓{c.behind}</span>}
              {c.synced && <Icon name="cloud" small className="sy" />}
              {prTag(c)}
              {clashTag(c)}
            </span>
          )
        return (
          <span
            key={c.key}
            className="chip br"
            style={style}
            title={on?.dbl && c.kind === 'local' ? t('chip.switchTip', { name: c.title }) : c.title}
            {...h(c)}
            {...drag(c)}
            {...dropState(c)}
          >
            <i className="bar" />
            <span className="nm">{c.name}</span>
            {c.ahead > 0 && <span className="ab">↑{c.ahead}</span>}
            {c.behind > 0 && <span className="ab">↓{c.behind}</span>}
            {c.synced && <Icon name="cloud" small className="sy" />}
            {prTag(c)}
            {clashTag(c)}
          </span>
        )
      })}
    </>
  )
}
