import { useEffect, useRef, type CSSProperties } from 'react'
import { t } from '@shared/i18n'
import { notesFor, useNotes } from '../notes'
import { starAt } from '../popList'
import { useStore } from '../store'
import { useVersion } from '../version'
import { Icon } from './Icon'
import { Star } from './Star'
import { term } from './Term'
import '../notes.css'

/** The stars after this one light up together: a long list does not keep anyone waiting. */
const LATE = 6

/** 패치노트: every version a star, joined into one constellation; the one running here is the polestar. */
export function PatchNotes() {
  const close = () => useNotes.getState().toggle(false)
  const lang = useStore((s) => s.lang)
  const version = useVersion()
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The arrow keys scroll it at once.
    body.current?.focus()
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [])
  const notes = version ? notesFor(lang, version) : []
  return (
    <div className="setbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className="sets nts" role="dialog" aria-modal="true" aria-label={t('notes.title')}>
        <div className="setmain">
          <header className="seth">
            <Icon name="sparkle" small />
            <b>{t('notes.title')}</b>
            <span className="sp" />
            <button className="ib" aria-label={t('notes.close')} title={t('common.closeEsc')} onClick={close}>
              <Icon name="x" small />
            </button>
          </header>
          <div className="setbody ntb" tabIndex={-1} ref={body}>
            {notes.map((n, i) => (
              <article key={n.version} className="ntv" data-now={n.version === version || undefined} style={{ '--x': starAt(i), '--step': Math.min(i, LATE) } as CSSProperties}>
                <span className="ntc" aria-hidden="true">
                  {i < notes.length - 1 && (
                    <svg className="ntw" viewBox="0 0 1 1" preserveAspectRatio="none">
                      <line x1={starAt(i)} y1={0} x2={starAt(i + 1)} y2={1} />
                    </svg>
                  )}
                  <Star className="nto" />
                </span>
                <div className="ntx">
                  <h3>
                    {n.version}
                    {n.date && <time dateTime={n.date}>{n.date.replaceAll('-', '.')}</time>}
                  </h3>
                  <ul>
                    {n.items.map((x) => (
                      <li key={x}>{term(x)}</li>
                    ))}
                  </ul>
                  {n.quip && <p className="ntq">{n.quip}</p>}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
