import { conflictKind, isLineMergeable } from '@shared/conflict'
import { t } from '@shared/i18n'
import type { MenuItem } from '@shared/types'
import { preview } from '../actions'
import { conflictFiles, continueAction, deleteFile, keepFile, runContinue, takeWhole, useConflict, type ConflictFile } from '../conflict'
import { useStore, type Tab } from '../store'
import { Icon } from './Icon'

/**
 * The right pane while stopped on conflicts (시안 conflict/02 · 05): files left · resolved, quick
 * whole-file picks on hover, the commit message git prepared and 「이어서」.
 */
export function ConflictPanel({ tab }: { tab: Tab }) {
  const r = useConflict((s) => s.repos[tab.root])
  const m = useConflict((s) => s.merge[tab.root])
  const openMerge = useConflict((s) => s.openMerge)
  const setMessage = useConflict((s) => s.setMessage)
  const setPreview = useStore((s) => s.setPreview)
  const c = r?.c
  if (!c) return null
  const files = conflictFiles(tab, r)
  const left = files.filter((f) => !f.resolved).length
  const done = left === 0
  const cont = continueAction(c, r.message)
  const pct = files.length ? ((files.length - left) / files.length) * 100 : 100

  const menu = async (f: ConflictFile) => {
    const items: MenuItem[] = isLineMergeable(f.xy)
      ? [
          { id: 'open', label: t('common.open') },
          { id: 'sep', label: '', separator: true },
          { id: 'mine', label: t('conflict.menu.allMine', { name: c.mine.name }) },
          { id: 'inc', label: t('conflict.menu.allIncoming', { name: c.incoming.name }) }
        ]
      : [
          { id: 'open', label: t('common.open') },
          { id: 'sep', label: '', separator: true },
          { id: 'keep', label: t('conflict.menu.keep') },
          { id: 'del', label: t('conflict.menu.delete') }
        ]
    const id = await window.tail.popupMenu(items)
    if (id === 'open') void openMerge(tab.root, f.path)
    else if (id === 'mine') takeWhole(tab.root, f.path, 'mine')
    else if (id === 'inc') takeWhole(tab.root, f.path, 'incoming')
    else if (id === 'keep') keepFile(tab.root, f.path)
    else if (id === 'del') deleteFile(tab.root, f.path)
  }

  return (
    <aside className="detail cfp" aria-label={t('conflict.panel.title')}>
      <div className="cfh">
        <b>{t('conflict.panel.title')}</b>
        <span className="cnt">
          {done ? (
            `${files.length} / ${files.length}`
          ) : (
            <>
              <b>{left}</b> {t('conflict.panel.left')} / {files.length}
            </>
          )}
        </span>
      </div>
      <div className="cf-meter" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="cf-sides">
        <span className="sd mine">
          <i />
          {t('merge.myBranch')} <b>{c.mine.name}</b>
          {c.step ? <span className="mute"> · {t('conflict.panel.step', { n: c.step.n, m: c.step.m })}</span> : null}
        </span>
        <span className="sd inc">
          <i />
          {t('merge.incoming')} <b>{c.incoming.name}</b>
        </span>
      </div>
      <div className="cflist" role="list">
        {files.map((f) => {
          const slash = f.path.lastIndexOf('/')
          const on = m?.path === f.path
          return (
            <div
              key={f.path}
              role="listitem"
              className={['cfile', f.resolved && 'done', on && 'on'].filter(Boolean).join(' ')}
              onClick={() => !f.resolved && void openMerge(tab.root, f.path)}
              onContextMenu={(e) => {
                e.preventDefault()
                if (!f.resolved) void menu(f)
              }}
              title={f.resolved ? t('conflict.panel.resolved') : f.path}
            >
              <i className="ck">{f.resolved && <Icon name="check" small />}</i>
              {!f.resolved && <b className="fsu">{f.xy}</b>}
              <span className="pth">
                <span className="mono">
                  {f.path.slice(0, slash + 1)}
                  <b>{f.path.slice(slash + 1)}</b>
                </span>
                {f.resolved ? (
                  <span className="okt">
                    <Icon name="check" small />
                    {t('conflict.panel.resolved')}
                  </span>
                ) : (
                  <span className="why">{conflictKind(f.xy, c.op)}</span>
                )}
              </span>
              {!f.resolved && isLineMergeable(f.xy) && (
                <span className="qk" onClick={(e) => e.stopPropagation()}>
                  <button
                    className="btn sm"
                    onClick={() => takeWhole(tab.root, f.path, 'mine')}
                    onMouseEnter={() => setPreview(`git checkout ${c.mine.stage === 2 ? '--ours' : '--theirs'} -- ${f.path}  →  git add -- ${f.path}`, t('merge.mine'))}
                    onMouseLeave={() => setPreview(null)}
                  >
                    {t('merge.mine')}
                  </button>
                  <button
                    className="btn sm"
                    onClick={() => takeWhole(tab.root, f.path, 'incoming')}
                    onMouseEnter={() => setPreview(`git checkout ${c.incoming.stage === 2 ? '--ours' : '--theirs'} -- ${f.path}  →  git add -- ${f.path}`, t('merge.incoming'))}
                    onMouseLeave={() => setPreview(null)}
                  >
                    {t('merge.incoming')}
                  </button>
                </span>
              )}
            </div>
          )
        })}
      </div>
      {cont ? (
        <>
          <div className="cf-sec">
            {c.op === 'merge' ? t('conflict.panel.msgMerge') : c.op === 'rebase' ? t('conflict.panel.msgRebase') : t('conflict.panel.msg')}
          </div>
          <textarea
            className="in cf-msg"
            value={r.message ?? ''}
            spellCheck={false}
            onChange={(e) => setMessage(tab.root, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.metaKey && done) runContinue(tab.root)
            }}
          />
          {done && (
            <button
              className="btn pri wide"
              title="⌘↩"
              onClick={() => runContinue(tab.root)}
              onMouseEnter={() => setPreview(preview(cont), t('conflict.continue'))}
              onMouseLeave={() => setPreview(null)}
            >
              <Icon name={c.op === 'merge' ? 'merge' : 'commit'} small />
              {c.op === 'merge' ? t('conflict.panel.continueMerge') : t('conflict.continue')}
            </button>
          )}
        </>
      ) : null}
    </aside>
  )
}
