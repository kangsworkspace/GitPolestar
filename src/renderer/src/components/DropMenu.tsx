import { useEffect, useRef } from 'react'
import { commandFor } from '@shared/commands'
import { dropActions, type DropPair } from '@shared/drop'
import { t } from '@shared/i18n'
import { protectNote } from '@shared/rules'
import { preview } from '../actions'
import { useDrop } from '../drop'
import { switchTo } from '../menus'
import { usePr } from '../pr'
import { useStore } from '../store'
import { ClashMark } from './Motion'
import { tx } from './Term'

/**
 * After dropping a branch on another (M5): Merge (focused — ↵) · Rebase · PR. A branch that is not checked out
 * is switched to first, asking about uncommitted changes as any switch does. Merge and Rebase run at once:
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
  const { merges, rebase, pr } = m
  const steps = (p: DropPair) => [...(p.switch ? [{ kind: 'switch', name: p.head } as const] : []), dropActions(p).merge]
  const leave = () => {
    close()
    setPreview(null)
  }
  const merge = async (p: DropPair) => {
    const tab = useStore.getState().tabs.find((x) => x.root === m.root)
    leave()
    if (!tab) return
    const action = dropActions(p).merge
    const { join, setBond } = useDrop.getState()
    join(m.root, p.head)
    // The line stays, light running the way the merge goes, until git is done.
    setBond({ root: m.root, from: m.line.from, to: m.line.to, back: p === merges[0] ? m.line.back : !m.line.back })
    try {
      if (p.switch) await switchTo(tab, { kind: 'switch', name: p.head }, p.head, [action])
      else await run(m.root, action, { confirmed: !protectNote(action, p.head, rules) })
    } finally {
      setBond(null)
    }
  }
  const goRebase = (p: DropPair) => {
    leave()
    const action = dropActions(p).rebase
    void run(m.root, action, { confirmed: !protectNote(action, p.head, rules) })
  }
  const hover = (text: string, what: string) => {
    const show = () => setPreview(text, what)
    return { onMouseEnter: show, onFocus: show, onMouseLeave: () => setPreview(null) }
  }
  const there = open && open.base === pr?.base ? open : undefined
  const goPr = () => {
    leave()
    if (there) usePr.getState().openView(m.root, there.number)
    else if (pr) usePr.getState().openForm(m.root, pr)
  }
  const prLine = () => setPreview(pr && !there ? `gh pr create --base ${pr.base} --head ${pr.head}` : null, t('pr.create'))
  // Keep the menu inside the window.
  const left = Math.min(m.x, window.innerWidth - 340)
  const top = Math.min(m.y, window.innerHeight - 210)
  return (
    <div className="dropbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dropm" role="menu" aria-label={merges[0] ? `${merges[0].other} · ${merges[0].head}` : `${pr?.head} · ${pr?.base}`} ref={box} style={{ left, top }}>
        {m.clash > 0 && (
          <span className="dropc" title={t('drop.clash', { n: m.clash })}>
            <ClashMark title={t('drop.clash', { n: m.clash })} />
            {t('common.files', { n: m.clash })}
          </span>
        )}
        {merges.map((p, i) => (
          <button key={p.head} role="menuitem" className={i ? 'dropi' : 'dropi pri'} onClick={() => void merge(p)} {...hover(steps(p).map((x) => preview(x)).join('  →  '), t('drop.merge.do'))}>
            <b>{tx('drop.merge.do')}</b>
            <span className="mono">
              {p.other} → {p.head}
            </span>
          </button>
        ))}
        {rebase && (
          <button role="menuitem" className="dropi" onClick={() => goRebase(rebase)} {...hover(preview(dropActions(rebase).rebase), t('drop.rebase.do'))}>
            <b>{tx('drop.rebase.do')}</b>
            <span className="mono" title={commandFor(dropActions(rebase).rebase).danger}>
              {t('drop.rebase', { head: rebase.head, other: rebase.other })}
            </span>
          </button>
        )}
        {pr && (
          <button role="menuitem" className={merges.length ? 'dropi' : 'dropi pri'} onClick={goPr} onMouseEnter={prLine} onFocus={prLine} onMouseLeave={() => setPreview(null)}>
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
