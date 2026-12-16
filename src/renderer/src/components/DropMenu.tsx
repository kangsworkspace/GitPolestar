import { useEffect, useRef } from 'react'
import { commandFor } from '@shared/commands'
import { dropActions } from '@shared/drop'
import { t } from '@shared/i18n'
import { protectNote } from '@shared/rules'
import { preview } from '../actions'
import { useDrop } from '../drop'
import { useStore } from '../store'
import { ClashMark } from './Motion'
import { tx } from './Term'

/**
 * After dropping a label on another (M5): Merge (focused — ↵) · Rebase. Picking one runs it: the
 * drop and the pick are the question already. A protected branch still asks on the band.
 */
export function DropMenu() {
  const m = useDrop((s) => s.menu)
  const close = useDrop((s) => s.closeMenu)
  const run = useStore((s) => s.run)
  const setPreview = useStore((s) => s.setPreview)
  const rules = useStore((s) => (m ? s.settings.repos?.[m.root] : undefined))
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!m) return
    box.current?.querySelector<HTMLButtonElement>('button')?.focus()
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [m, close])

  if (!m) return null
  const a = dropActions(m)
  const go = (which: 'merge' | 'rebase') => {
    const action = a[which]
    close()
    setPreview(null)
    if (which === 'merge') useDrop.getState().join(m.root, m.head)
    void run(m.root, action, { confirmed: !protectNote(action, m.head, rules) })
  }
  const hover = (which: 'merge' | 'rebase') => ({
    onMouseEnter: () => setPreview(preview(a[which]), t(which === 'merge' ? 'drop.merge.do' : 'drop.rebase.do')),
    onFocus: () => setPreview(preview(a[which]), t(which === 'merge' ? 'drop.merge.do' : 'drop.rebase.do')),
    onMouseLeave: () => setPreview(null)
  })
  // Keep the menu inside the window.
  const left = Math.min(m.x, window.innerWidth - 260)
  const top = Math.min(m.y, window.innerHeight - 140)
  return (
    <div className="dropbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dropm" role="menu" aria-label={`${m.other} · ${m.head}`} ref={box} style={{ left, top }}>
        {m.clash > 0 && (
          <span className="dropc" title={t('drop.clash', { n: m.clash })}>
            <ClashMark title={t('drop.clash', { n: m.clash })} />
            {t('common.files', { n: m.clash })}
          </span>
        )}
        <button role="menuitem" className="dropi pri" onClick={() => go('merge')} {...hover('merge')}>
          <b>{tx('drop.merge.do')}</b>
          <span className="mono">
            {m.other} → {m.head}
          </span>
        </button>
        <button role="menuitem" className="dropi" onClick={() => go('rebase')} {...hover('rebase')}>
          <b>{tx('drop.rebase.do')}</b>
          <span className="mono" title={commandFor(a.rebase).danger}>
            {t('drop.rebase', { head: m.head, other: m.other })}
          </span>
        </button>
      </div>
    </div>
  )
}
