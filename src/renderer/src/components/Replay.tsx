import { useEffect, useRef, useState } from 'react'
import { motionInfo } from '@shared/motion'
import { t } from '@shared/i18n'
import { motionOf, type ReplayEvent } from '../replay'
import { total, useReplay } from '../replayStore'
import { Icon } from './Icon'
import { Motion } from './Motion'
import { term } from './Term'

/** One row comes in, the next follows this much later. */
const STEP_MS = 650
/** After the last row it closes by itself — unless the pointer is on it. */
const DONE_MS = 4000

const word = (e: ReplayEvent): string => {
  const m = motionOf(e.kind)
  if (e.kind === 'delete') return t('replay.delete')
  return m ? motionInfo(m).git : t('band.switch.title')
}
const name = (root: string): string => root.replace(/\/+$/, '').split('/').pop() || root

/**
 * 바깥에서 한 작업 (12-21): what was done to the open repositories outside the app — in a terminal, by an
 * agent — or what an automatic fetch brought, told one row after another, repository by repository.
 * It takes no focus and covers nothing that is being typed in: it closes by itself, with × or Esc.
 */
export function Replay() {
  const open = useReplay((s) => s.open)
  const groups = useReplay((s) => s.groups)
  const shown = useReplay((s) => s.shown)
  const next = useReplay((s) => s.next)
  const skip = useReplay((s) => s.skip)
  const close = useReplay((s) => s.close)
  const [held, setHeld] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const all = total(groups)

  useEffect(() => {
    if (!open) return
    if (shown >= all && held) return
    const h = shown < all ? setTimeout(next, shown ? STEP_MS : STEP_MS / 3) : setTimeout(close, DONE_MS)
    return () => clearTimeout(h)
  }, [open, shown, all, held, next, close])

  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, close])

  // The row that just came in stays in sight.
  useEffect(() => {
    const el = body.current
    if (el) el.scrollTop = el.scrollHeight
  }, [shown])

  if (!open) return null
  let left = shown
  return (
    <section className="replay" role="log" aria-label={t('replay.title')} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
      <header className="rph">
        <b>{t('replay.title')}</b>
        <span className="n">
          {shown}/{all}
        </span>
        {shown < all && (
          <button className="lnk" onClick={skip}>
            {t('welcome.skip')}
          </button>
        )}
        <button className="sbtn" aria-label={t('common.close')} title={t('common.close')} onClick={close}>
          <Icon name="x" small />
        </button>
      </header>
      <div className="rpb" ref={body}>
        {groups.map((g, gi) => {
          const take = Math.min(g.events.length, left)
          left -= take
          // A repository is named when its first row is due.
          if (!take && gi > 0) return null
          return (
            <div className="rpg" key={gi} data-repo={name(g.root)}>
              <div className="rpr">{name(g.root)}</div>
              <ul>
                {g.events.slice(0, take).map((e, i) => {
                  const m = motionOf(e.kind)
                  const text = e.subject ?? (e.n ? t('replay.more', { n: e.n }) : undefined)
                  return (
                    <li className="rpe" key={i} data-kind={e.kind}>
                      {m ? <Motion kind={m} /> : <span className="fx-slot rpstar" aria-hidden="true">
                          <Icon name="sparkle" />
                        </span>}
                      <span className="rpk">{term(word(e))}</span>
                      {e.ref && <span className={`rpref ${e.refKind ?? ''}`}>{e.ref}</span>}
                      {text && <span className="rps">{text}</span>}
                      {e.author && <span className="rpa">{e.author}</span>}
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
