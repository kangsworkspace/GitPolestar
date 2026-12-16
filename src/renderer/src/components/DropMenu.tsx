import { useEffect, useRef } from 'react'
import { commandFor } from '@shared/commands'
import { dropActions } from '@shared/drop'
import { t } from '@shared/i18n'
import { protectNote } from '@shared/rules'
import { preview } from '../actions'
import { useDrop } from '../drop'
import { usePr } from '../pr'
import { useStore } from '../store'
import { ClashMark } from './Motion'
import { tx } from './Term'

/**
 * After dropping a label on another (M5): Merge (focused — ↵) · Rebase · PR. Merge and Rebase run at once:
 * the drop and the pick are the question already (a protected branch still asks on the band). PR opens
 * the form, or the PR that is there for the two.
 */
export function DropMenu() {
  const m = useDrop((s) => s.menu)
  const close = useDrop((s) => s.closeMenu)
  const run = useStore((s) => s.run)
  const setPreview = useStore((s) => s.setPreview)
  const rules = useStore((s) => (m ? s.settings.repos?.[m.root] : undefined))
  const open = usePr((s) => (m?.pr ? s.repos[m.root]?.byBranch.get(m.pr.head) : undefined))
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
    return () => {
      window.removeEventListener('keydown', esc, true)
      setPreview(null)
    }
  }, [m, close, setPreview])

  if (!m) return null
  const { join, pr } = m
  const a = join && dropActions(join)
  const go = (which: 'merge' | 'rebase') => {
    if (!a || !join) return
    const action = a[which]
    close()
    setPreview(null)
    if (which === 'merge') useDrop.getState().join(m.root, join.head)
    void run(m.root, action, { confirmed: !protectNote(action, join.head, rules) })
  }
  const show = (which: 'merge' | 'rebase') => () => a && setPreview(preview(a[which]), t(which === 'merge' ? 'drop.merge.do' : 'drop.rebase.do'))
  const hover = (which: 'merge' | 'rebase') => ({ onMouseEnter: show(which), onFocus: show(which), onMouseLeave: () => setPreview(null) })
  const there = open && open.base === pr?.base ? open : undefined
  const goPr = () => {
    close()
    setPreview(null)
    if (there) usePr.getState().openView(m.root, there.number)
    else if (pr) usePr.getState().openForm(m.root, pr)
  }
  const prLine = () => setPreview(pr && !there ? `gh pr create --base ${pr.base} --head ${pr.head}` : null, t('pr.create'))
  // Keep the menu inside the window.
  const left = Math.min(m.x, window.innerWidth - 340)
  const top = Math.min(m.y, window.innerHeight - 180)
  return (
    <div className="dropbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dropm" role="menu" aria-label={join ? `${join.other} · ${join.head}` : `${pr?.head} · ${pr?.base}`} ref={box} style={{ left, top }}>
        {m.clash > 0 && (
          <span className="dropc" title={t('drop.clash', { n: m.clash })}>
            <ClashMark title={t('drop.clash', { n: m.clash })} />
            {t('common.files', { n: m.clash })}
          </span>
        )}
        {a && join && (
          <>
            <button role="menuitem" className="dropi pri" onClick={() => go('merge')} {...hover('merge')}>
              <b>{tx('drop.merge.do')}</b>
              <span className="mono">
                {join.other} → {join.head}
              </span>
            </button>
            <button role="menuitem" className="dropi" onClick={() => go('rebase')} {...hover('rebase')}>
              <b>{tx('drop.rebase.do')}</b>
              <span className="mono" title={commandFor(a.rebase).danger}>
                {t('drop.rebase', { head: join.head, other: join.other })}
              </span>
            </button>
          </>
        )}
        {pr && (
          <button role="menuitem" className={join ? 'dropi' : 'dropi pri'} onClick={goPr} onMouseEnter={prLine} onFocus={prLine} onMouseLeave={() => setPreview(null)}>
            <b>{there ? t('pr.menu.view', { n: there.number }) : t('pr.create')}</b>
            <span className="mono">
              {pr.head} → {pr.base}
            </span>
          </button>
        )}
      </div>
    </div>
  )
}
