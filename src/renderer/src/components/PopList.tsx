import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { t } from '@shared/i18n'
import { stashTitle, isUnnamed, stashParts } from '@shared/stash'
import type { StashEntry } from '@shared/types'
import { preview } from '../actions'
import { shortDate } from '../format'
import { starPath } from '../graph/render'
import { useLinger } from '../linger'
import { popup } from '../menuKit'
import { flightPath, GATHER, SPARKS, starAt, step, usePopList, type Mote, type Point } from '../popList'
import { stashItems } from '../stash'
import { useStore, type Tab } from '../store'
import '../pop.css'
import { tx } from './Term'

const moving = (): boolean => document.documentElement.dataset.motion === 'on'
const Star = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path d={starPath(12, 12, 11, 0.26)} />
  </svg>
)
const popOf = (s: StashEntry) => ({ kind: 'stash-pop', ref: s.ref, hash: s.hash }) as const
const middle = (el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

/** The list under the Pop button, for the tab in front, and the star of the one just taken out. */
export function PopList({ tab }: { tab: Tab }) {
  const root = usePopList((s) => s.root)
  const close = usePopList((s) => s.close)
  const stashes = tab.refs?.stashes ?? []
  // Another tab, the last stash gone, or a conflict meanwhile: nothing to choose any more.
  const usable = stashes.length > 0 && !stashParts(tab.status).unmerged
  const on = root === tab.root && usable
  useEffect(() => {
    if (root && !on) close()
  }, [root, on, close])
  const shown = useLinger(on ? stashes : undefined, tab.root)
  return (
    <>
      {shown.value && <Menu tab={tab} stashes={shown.value} leaving={shown.leaving} />}
      <Flying tab={tab} />
    </>
  )
}

function Menu({ tab, stashes, leaving }: { tab: Tab; stashes: StashEntry[]; leaving: boolean }) {
  const close = usePopList((s) => s.close)
  const setPreview = useStore((s) => s.setPreview)
  const box = useRef<HTMLDivElement>(null)
  // The stash, not its place: one made or dropped in a terminal moves the others.
  const [hash, setHash] = useState(stashes[0].hash)
  const at = Math.max(0, stashes.findIndex((s) => s.hash === hash))
  const [place, setPlace] = useState<{ left: number; top: number; nib: number } | null>(null)
  const back = useRef<Element | null>(null)

  useLayoutEffect(() => {
    back.current = document.activeElement
    const el = box.current!
    // In a narrow window Pop is inside 「…」.
    const from = (document.querySelector('.tools [data-op="pop"]') ?? document.querySelector('.tools .tb-more') ?? document.querySelector('.tools'))!.getBoundingClientRect()
    const mid = from.left + from.width / 2
    const left = Math.max(8, Math.min(mid - el.offsetWidth / 2, window.innerWidth - el.offsetWidth - 8))
    setPlace({ left, top: from.bottom, nib: mid - left })
  }, [])

  const row = (i: number) => box.current?.querySelectorAll<HTMLElement>('.popi')[i]
  useEffect(() => {
    if (place && !leaving) row(at)?.focus()
  }, [place, at, leaving])

  const s = stashes[at]
  useEffect(() => {
    if (!leaving) setPreview(preview(popOf(s)), t('toolbar.pop'))
    return () => setPreview(null)
  }, [s, leaving, setPreview])

  const leave = () => {
    close()
    if (back.current instanceof HTMLElement && back.current.isConnected) back.current.focus()
  }
  useEffect(() => {
    if (leaving) return
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      leave()
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [leaving])

  const take = async (x: StashEntry, i: number) => {
    const now = useStore.getState().tabs.find((y) => y.root === tab.root)
    if (leaving || now?.repo?.running) return
    const star = row(i)?.querySelector('.pops')
    const from = star && middle(star)
    close()
    if ((await useStore.getState().run(tab.root, popOf(x))) && from && moving()) usePopList.getState().fly(tab.root, from)
  }
  const keys = (e: KeyboardEvent) => {
    // The Enter that opened the list, still held down, must not take one out.
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) return e.preventDefault()
    if (e.key === 'Tab') return e.preventDefault()
    const to = step(e.key, at, stashes.length)
    if (to === null) return
    e.preventDefault()
    setHash(stashes[to].hash)
  }
  const menu = (e: MouseEvent, x: StashEntry) => {
    e.preventDefault()
    close()
    void popup(stashItems(tab, x.ref))
  }

  const vars = { '--n': stashes.length, '--i': at, '--x': starAt(at) } as CSSProperties
  return (
    <div className="dropbg" onMouseDown={(e) => e.target === e.currentTarget && close()} inert={leaving}>
      <div
        className={leaving ? 'popl out' : 'popl'}
        role="menu"
        aria-label={t('toolbar.pop')}
        ref={box}
        style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : 'hidden', '--nib': `${place?.nib ?? 0}px` } as CSSProperties}
        onKeyDown={keys}
      >
        <span className="popsky" aria-hidden="true" />
        <div className="popin" style={vars}>
          {stashes.map((x, i) => (
            <button
              key={x.hash}
              role="menuitem"
              tabIndex={i === at ? 0 : -1}
              className={i === at ? 'popi on' : 'popi'}
              style={{ '--x': starAt(i), '--step': Math.min(i, 9) } as CSSProperties}
              onMouseMove={() => i !== at && setHash(x.hash)}
              onClick={() => void take(x, i)}
              onContextMenu={(e) => menu(e, x)}
              title={x.raw}
            >
              <span className="popc" aria-hidden="true">
                {i + 1 < stashes.length && (
                  <svg className="popw" viewBox="0 0 1 1" preserveAspectRatio="none">
                    <line x1={starAt(i)} y1={0} x2={starAt(i + 1)} y2={1} />
                  </svg>
                )}
                <Star className="pops" />
              </span>
              <span className="nm">{stashTitle(x)}</span>
              <span className="mono">{[isUnnamed(x) ? '' : x.branch, shortDate(x.time)].filter(Boolean).join(' · ')}</span>
              <span className="popgo">{tx('toolbar.pop')}</span>
            </button>
          ))}
          {/* The star that says which one: two fainter ones run after it. */}
          <span className="popcur" aria-hidden="true">
            <Star className="t3" />
            <Star className="t2" />
            <Star className="t1" />
            <i key={hash} className="popring" />
          </span>
        </div>
      </div>
    </div>
  )
}

/** The whole way (pop.css): dust gathers 0.35 s · flies 0.7 s · bursts 0.6 s. */
const OUT_MS = 1800
/** The files are read again after git is done: how long to wait for 바뀐 파일 to be there. */
const TARGET_MS = 900

const Motes = ({ of, className }: { of: readonly Mote[]; className: string }) => (
  <>
    {of.map((m, i) => (
      <span key={i} className={className} style={{ '--dx': m.dx, '--dy': m.dy, '--size': m.size, '--late': `${m.delay}s` } as CSSProperties}>
        <Star />
      </span>
    ))}
  </>
)

function Flying({ tab }: { tab: Tab }) {
  const out = usePopList((s) => s.out)
  const landed = usePopList((s) => s.landed)
  const [to, setTo] = useState<{ at: number; p: Point } | null>(null)
  const mine = out?.root === tab.root ? out : null
  useEffect(() => {
    if (!out) return
    if (!mine || !moving()) return landed()
    const until = Date.now() + TARGET_MS
    let frame = 0
    let end: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      const el = document.querySelector('.wstrip .lead') ?? document.querySelector('.row.wip')
      if (el) {
        setTo({ at: out.at, p: middle(el) })
        end = setTimeout(landed, OUT_MS)
      } else if (Date.now() < until) frame = requestAnimationFrame(look)
      else landed()
    }
    look()
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(end)
    }
  }, [out, mine, landed])
  if (!mine) return null
  const path = to?.at === mine.at ? flightPath(mine.from, to.p) : null
  return (
    <div className="popfly" key={mine.at} aria-hidden="true">
      <div className="popat" style={{ left: mine.from.x, top: mine.from.y }}>
        <Motes of={GATHER} className="popg" />
      </div>
      {path && to && (
        <>
          <svg className="popt" width={1} height={1}>
            <path d={path} pathLength={1} />
          </svg>
          {['f3', 'f2', 'f1'].map((c) => (
            <span key={c} className={`popf ${c}`} style={{ offsetPath: `path("${path}")` }}>
              <Star />
            </span>
          ))}
          <div className="popat land" style={{ left: to.p.x, top: to.p.y }}>
            <i className="popboom" />
            <i className="popboom b2" />
            <Motes of={SPARKS} className="popk" />
          </div>
        </>
      )}
    </div>
  )
}
