import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { t } from '@shared/i18n'
import { stashTitle, isUnnamed, stashParts } from '@shared/stash'
import type { StashEntry } from '@shared/types'
import { preview } from '../actions'
import { ago, fullDate } from '../format'
import { useLinger } from '../linger'
import { popup } from '../menuKit'
import { flightPath, GATHER, SPARKS, starAt, step, usePopList, type Mote, type Point } from '../popList'
import { stashItems } from '../stash'
import { useStore, type Tab } from '../store'
import { tipAttrs } from '../tip'
import '../pop.css'
import { Icon } from './Icon'
import { Star } from './Star'
import { tx } from './Term'

const moving = (): boolean => document.documentElement.dataset.motion === 'on'
const popOf = (s: StashEntry) => ({ kind: 'stash-pop', ref: s.ref, hash: s.hash }) as const
const dropOf = (s: StashEntry) => ({ kind: 'stash-drop', ref: s.ref, hash: s.hash, what: stashTitle(s) }) as const
/** A stash never changes, so neither does the number of its files. */
const filesOf = new Map<string, number>()

function useFiles(root: string, stashes: StashEntry[]): void {
  const [, again] = useState(0)
  const missing = stashes.some((s) => !filesOf.has(s.hash))
  useEffect(() => {
    if (!missing) return
    let on = true
    void window.tail.stashFiles(root).then((all) => {
      for (const [hash, n] of Object.entries(all)) filesOf.set(hash, n)
      if (on) again((n) => n + 1)
    })
    return () => void (on = false)
  }, [root, missing])
}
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
  // A new tab, or the last one closed: this goes away without having seen `on` turn.
  useEffect(() => () => {
    if (usePopList.getState().root === tab.root) close()
  }, [tab.root, close])
  const shown = useLinger(on ? stashes : undefined, tab.root)
  return (
    <>
      {shown.value && <Menu tab={tab} stashes={shown.value} leaving={shown.leaving} />}
      <Flying tab={tab} />
    </>
  )
}

/** After a drop the next row stands under the same finger: a second press that soon is not meant for it. */
const TWICE_MS = 700

function Menu({ tab, stashes, leaving }: { tab: Tab; stashes: StashEntry[]; leaving: boolean }) {
  const close = usePopList((s) => s.close)
  const setPreview = useStore((s) => s.setPreview)
  const box = useRef<HTMLDivElement>(null)
  // The stash, not its place: one made or dropped in a terminal moves the others.
  const [hash, setHash] = useState(stashes[0].hash)
  const at = Math.max(0, stashes.findIndex((s) => s.hash === hash))
  const [place, setPlace] = useState<{ left: number; top: number; nib: number } | null>(null)
  const back = useRef<Element | null>(null)
  /** 「버리기」 was pressed on this one: its row asks */
  const [ask, setAsk] = useState<string | null>(null)
  /** Until when a press is still the one that dropped the last one, pressed twice */
  const deaf = useRef(0)
  const asking = !leaving && ask === stashes[at].hash
  useFiles(tab.root, stashes)

  // One is gone (dropped here, or in a terminal): the ones under it move up into its place.
  const before = useRef(stashes)
  const [gap, setGap] = useState<{ i: number; key: string } | null>(null)
  useLayoutEffect(() => {
    const [was, now] = [before.current, new Set(stashes.map((x) => x.hash))]
    before.current = stashes
    const i = was.findIndex((x) => !now.has(x.hash))
    if (i >= 0 && was.length === stashes.length + 1) setGap({ i, key: was[i].hash })
  }, [stashes])

  useLayoutEffect(() => {
    back.current = document.activeElement
    const el = box.current!
    // In a narrow window Pop is inside 「…」.
    const from = (document.querySelector('.tools [data-op="pop"]') ?? document.querySelector('.tools .tb-more') ?? document.querySelector('.tools'))!.getBoundingClientRect()
    const mid = from.left + from.width / 2
    const left = Math.max(8, Math.min(mid - el.offsetWidth / 2, window.innerWidth - el.offsetWidth - 8))
    setPlace({ left, top: from.bottom, nib: mid - left })
  }, [])

  const s = stashes[at]
  const row = (i: number) => box.current?.querySelectorAll<HTMLElement>('.popi')[i]
  useEffect(() => {
    if (place && !leaving) (box.current?.querySelector<HTMLElement>('.popask .danger') ?? row(at))?.focus()
  }, [place, at, leaving, asking, s.hash])

  useEffect(() => {
    if (!leaving) setPreview(preview(asking ? dropOf(s) : popOf(s)), t(asking ? 'stash.drop' : 'toolbar.pop'))
    return () => setPreview(null)
  }, [s, asking, leaving, setPreview])

  const leave = () => {
    close()
    if (back.current instanceof HTMLElement && back.current.isConnected) back.current.focus()
  }
  useEffect(() => {
    if (leaving) return
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (asking) setAsk(null)
      else leave()
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [leaving, asking])

  const busy = () => leaving || !!useStore.getState().tabs.find((y) => y.root === tab.root)?.repo?.running
  const choose = (x: StashEntry) => {
    if (x.hash === hash) return
    setAsk(null)
    setHash(x.hash)
  }
  const take = async (x: StashEntry, i: number) => {
    // While the row asks, pressing it anywhere else is a no.
    if (asking) return setAsk(null)
    if (busy() || performance.now() < deaf.current) return
    const star = row(i)?.querySelector('.pops')
    const from = star && middle(star)
    close()
    if ((await useStore.getState().run(tab.root, popOf(x))) && from && moving()) usePopList.getState().fly(tab.root, from)
  }
  /** The list stays: whoever drops one is tidying up. */
  const drop = async (x: StashEntry, i: number) => {
    if (busy() || performance.now() < deaf.current) return
    deaf.current = Infinity
    const ok = await useStore.getState().run(tab.root, dropOf(x), { confirmed: true })
    deaf.current = performance.now() + TWICE_MS
    if (!ok) return close()
    setAsk(null)
    const next = stashes[i + 1] ?? stashes[i - 1]
    if (next) setHash(next.hash)
  }
  const keys = (e: KeyboardEvent) => {
    // The Enter that opened the list, still held down, must not take one out.
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) return e.preventDefault()
    if (e.key === 'Tab') return e.preventDefault()
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      if (!e.repeat) setAsk(s.hash)
      return
    }
    const to = step(e.key, at, stashes.length)
    if (to === null) return
    e.preventDefault()
    choose(stashes[to])
  }
  const menu = (e: MouseEvent, x: StashEntry) => {
    e.preventDefault()
    close()
    void popup(stashItems(tab, x.ref))
  }

  const vars = { '--i': at, '--x': starAt(at) } as CSSProperties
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
          {stashes.map((x, i) => {
            const on = i === at
            const files = filesOf.get(x.hash)
            const where = [isUnnamed(x) ? '' : x.branch, ago(x.time), files === undefined ? '' : t('common.files', { n: files })]
            return (
              <Fragment key={x.hash}>
                {gap?.i === i && <i key={gap.key} className="popgap" aria-hidden="true" />}
                <div className={on ? (asking ? 'popr on ask' : 'popr on') : 'popr'} role="none" data-dust={x.hash} data-name={stashTitle(x)} style={{ '--x': starAt(i), '--step': Math.min(i, 9) } as CSSProperties} onMouseMove={() => choose(x)}>
                  <button role="menuitem" tabIndex={on ? 0 : -1} className={on ? 'popi on' : 'popi'} onClick={() => void take(x, i)} onContextMenu={(e) => menu(e, x)} {...tipAttrs({ title: stashTitle(x), does: [fullDate(x.time), x.branch].filter(Boolean).join(' · '), peek: { root: tab.root, hash: x.hash } })}>
                    <span className="popc" aria-hidden="true">
                      {i + 1 < stashes.length && (
                        <svg className="popw" viewBox="0 0 1 1" preserveAspectRatio="none">
                          <line x1={starAt(i)} y1={0} x2={starAt(i + 1)} y2={1} />
                        </svg>
                      )}
                      <Star className="pops" />
                    </span>
                    <span className="nm">{stashTitle(x)}</span>
                    <span className="mono">{where.filter(Boolean).join(' · ')}</span>
                    <span className="popgo">{tx('toolbar.pop')}</span>
                  </button>
                  {on && !asking && (
                    <button role="menuitem" tabIndex={-1} className="popx" aria-label={t('stash.drop')} onClick={() => !busy() && setAsk(x.hash)} onMouseEnter={() => setPreview(preview(dropOf(x)), t('stash.drop'))} onMouseLeave={() => setPreview(preview(popOf(x)), t('toolbar.pop'))} {...tipAttrs({ title: t('stash.drop'), does: t('tip.drop'), keys: '⌫', fx: 'delete' })}>
                      <Icon name="x" small />
                    </button>
                  )}
                  {on && asking && (
                    <span className="popask" role="group" aria-label={t('cmd.stashDrop.label', { ref: x.ref })}>
                      <button className="btn sm danger" onClick={() => void drop(x, i)}>
                        {tx('stash.drop')}
                      </button>
                      <button className="btn sm ghost" onClick={() => setAsk(null)}>
                        {t('common.cancel')}
                      </button>
                    </span>
                  )}
                </div>
              </Fragment>
            )
          })}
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
