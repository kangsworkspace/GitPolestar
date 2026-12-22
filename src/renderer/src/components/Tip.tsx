import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motionInfo } from '@shared/motion'
import { t } from '@shared/i18n'
import { readPeek, type Peek } from '../peek'
import { readTip, tipBeside, tipPlace, type TipInfo } from '../tip'
import { FileList } from './Detail'
import { Motion } from './Motion'
import { term } from './Term'

/** The pointer has to rest this long. */
const WAIT_MS = 600
/** Right after one card, the next button answers sooner (moving along the toolbar). */
const NEXT_MS = 120
const WARM_MS = 500
/** The motion plays again after this pause. */
const PAUSE_MS = 900

interface Shown {
  info: TipInfo
  peek?: Peek
  box: { x: number; y: number; w: number; h: number }
}

/**
 * 동작 설명 카드 (12-21): one for the whole window. The pointer (or keyboard focus) rests on anything
 * that carries `data-tip` → the card comes under it. It never takes the pointer: pressing, typing,
 * scrolling or leaving puts it away.
 */
export function Tip() {
  const [shown, setShown] = useState<Shown | null>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [turn, setTurn] = useState(0)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cur: Element | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let up = false
    let hidAt = -Infinity
    const hide = () => {
      clearTimeout(timer)
      cur = null
      if (up) hidAt = performance.now()
      up = false
      setShown(null)
    }
    const rest = (el: Element | null) => {
      if (el === cur) return
      hide()
      if (!el) return
      cur = el
      timer = setTimeout(
        async () => {
          const info = el.isConnected ? readTip(el) : null
          if (!info || cur !== el) return
          // Read first, then shown whole: a card that grows would jump.
          const peek = (info.peek && (await readPeek(info.peek).catch(() => null))) || undefined
          if (cur !== el || !el.isConnected) return
          const r = el.getBoundingClientRect()
          up = true
          setPos(null)
          setTurn(0)
          setShown({ info, peek, box: { x: r.left, y: r.top, w: r.width, h: r.height } })
        },
        performance.now() - hidAt < WARM_MS ? NEXT_MS : WAIT_MS
      )
    }
    const tipOf = (t: EventTarget | null) => (t instanceof Element ? t.closest('[data-tip]') : null)
    const over = (e: MouseEvent) => rest(tipOf(e.target))
    const focus = (e: FocusEvent) => {
      const el = tipOf(e.target)
      if (el && e.target instanceof Element && e.target.matches(':focus-visible')) rest(el)
    }
    // Only its own: in a list the focus follows the pointer, and leaves the row before.
    const blur = (e: FocusEvent) => {
      if (cur && tipOf(e.target) === cur) hide()
    }
    const opts = { capture: true, passive: true } as const
    document.addEventListener('mouseover', over)
    document.documentElement.addEventListener('mouseleave', hide)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', blur)
    document.addEventListener('mousedown', hide, opts)
    document.addEventListener('keydown', hide, opts)
    document.addEventListener('wheel', hide, opts)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mouseover', over)
      document.documentElement.removeEventListener('mouseleave', hide)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', blur)
      document.removeEventListener('mousedown', hide, opts)
      document.removeEventListener('keydown', hide, opts)
      document.removeEventListener('wheel', hide, opts)
      window.removeEventListener('blur', hide)
    }
  }, [])

  // Placed once its size is known.
  useLayoutEffect(() => {
    const el = card.current
    if (!shown || !el) return
    const host = (el.offsetParent ?? document.documentElement).getBoundingClientRect()
    const p = (shown.info.peek ? tipBeside : tipPlace)({ ...shown.box, x: shown.box.x - host.left, y: shown.box.y - host.top }, { w: el.offsetWidth, h: el.offsetHeight }, { w: host.width, h: host.height })
    setPos(p)
  }, [shown])

  const fx = shown?.info.fx
  useEffect(() => {
    if (!fx) return
    const h = setInterval(() => setTurn((n) => n + 1), motionInfo(fx).sec * 1000 + PAUSE_MS)
    return () => clearInterval(h)
  }, [fx, shown])

  if (!shown) return null
  const { info, peek } = shown
  return (
    <div className={peek ? 'tip peek' : 'tip'} role="tooltip" ref={card} style={pos ? { left: pos.x, top: pos.y } : { visibility: 'hidden' }}>
      {info.fx && <Motion key={turn} kind={info.fx} />}
      <div className="tipt">
        <div className="tiph">
          <b>{term(info.title)}</b>
          {info.keys && <kbd>{info.keys}</kbd>}
        </div>
        <p>{info.does}</p>
        {info.note && <p className="note">{info.note}</p>}
        {peek && peek.files.length > 0 && <FileList files={peek.files} />}
        {peek && peek.more > 0 && <p className="note">+{t('common.files', { n: peek.more })}</p>}
        {peek && peek.lines.length > 0 && (
          <div className="peekd mono">
            {peek.lines.map((l, i) => (
              <div key={i} className={l.t === '+' ? 'dl add' : 'dl del'}>
                <span className="sn">{l.t === '+' ? '+' : '−'}</span>
                <span className="tx">{l.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
