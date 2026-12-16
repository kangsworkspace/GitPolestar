import { useEffect, useRef, useState } from 'react'
import { t } from '@shared/i18n'
import { buildTodo, isUnchanged, resultCommits, summary, TODO_KEYS, TODO_OPS, todoProblem, todoWord, type TodoOp } from '@shared/rebase'
import { preview } from '../actions'
import { protectLine, rebaseAction, useRebase } from '../rebase'
import { useStore, type Tab } from '../store'
import { Band } from './Band'
import { Icon } from './Icon'
import '../rebase.css'
import { tx } from './Term'

/**
 * 「여기서부터 다시 정리…」 (M4b): the commits from the picked one to HEAD,
 * oldest first (git's order). Drag or ⌥↑/⌥↓ to reorder, P R S F D (or the buttons) for the action,
 * reword edits the message in place. Right: the result and the todo the app hands git. Start →
 * confirm strip → one `git rebase -i` with GIT_SEQUENCE_EDITOR (no editor opens).
 */
export function RebaseView({ tab }: { tab: Tab }) {
  const root = tab.root
  const e = useRebase((s) => s.edits[root])
  const st = useRebase.getState
  const setPreview = useStore((s) => s.setPreview)
  const busy = !!tab.repo?.running
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      const cur = st().edits[root]
      if (!cur || !cur.plan) return
      const tag = (document.activeElement as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || useStore.getState().settingsOpen) return
      const typing = tag === 'TEXTAREA'
      if (ev.key === 'Escape') {
        ev.stopPropagation()
        if (cur.editing !== null) st().editMessage(root, null)
        else if (cur.confirm) st().askStart(root, false)
        else st().close(root)
        return
      }
      if (typing) {
        if (ev.key === 'Enter' && ev.metaKey) {
          ev.preventDefault()
          st().saveMessage(root)
        }
        return
      }
      if (ev.metaKey || ev.ctrlKey) return
      if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
        ev.preventDefault()
        const d = ev.key === 'ArrowUp' ? -1 : 1
        if (ev.altKey) st().move(root, cur.sel, cur.sel + d)
        else st().select(root, cur.sel + d)
        return
      }
      const op = TODO_KEYS[ev.key.toLowerCase()]
      if (op && !ev.altKey) {
        ev.preventDefault()
        st().setOp(root, cur.sel, op)
        return
      }
      if (ev.key === 'Enter') {
        ev.preventDefault()
        st().editMessage(root, cur.sel)
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [root, st])

  useEffect(() => {
    if (e?.editing !== null && e?.editing !== undefined) box.current?.focus()
  }, [e?.editing])

  if (!e) return null
  const plan = e.plan
  const close = () => st().close(root)
  const head = (
    <header className="mvh rb-head">
      <b className="rb-title">
        <Icon name="rebase" small />
        {tx('rebase.title')}
      </b>
      {plan && (
        <span className="mute">
          {plan.branch ?? 'HEAD'} · {t('common.commits', { n: plan.commits.length })} · {plan.baseName}
        </span>
      )}
      <span className="sp" />
      <button className="btn sm ghost" title="Esc" onClick={close}>
        {t('common.close')}
      </button>
    </header>
  )
  if (!plan) {
    return (
      <div className="merge rebase" aria-label={t('rebase.do')}>
        <Band tab={tab} />
        {head}
        <p className="rb-msg">{e.error ?? t('common.loading')}</p>
      </div>
    )
  }

  const problem = plan.problem ?? (plan.dirty ? t('rebase.dirty', { n: plan.dirty }) : null) ?? todoProblem(e.items)
  const same = isUnchanged(e.items, e.original)
  const action = rebaseAction(e)
  const cmd = action && !problem ? preview(action) : ''
  const todo = buildTodo(e.items)
  const result = resultCommits(e.items)
  const pushed = action && action.kind === 'rebase-i' ? action.pushed ?? 0 : 0
  const prot = protectLine(root, e)
  const show = (c: string | null, label?: string) => () => setPreview(c, label)
  const full = cmd ? `GIT_SEQUENCE_EDITOR=<${t('rebase.todoFile')}> GIT_EDITOR=true ${cmd}` : ''

  return (
    <div className="merge rebase" aria-label={t('rebase.do')}>
      <Band tab={tab} />
      {e.confirm && action && !problem && (
        <div className="strip anim" role="alertdialog" aria-label={t('rebase.confirm')}>
          <div className="sl">
            <Icon name="warn" className="acc" />
            <span className="tx">
              <b>{t('rebase.do')}</b> — {summary(e.items, e.original)} · {t('cmd.danger.hashes')}
              {pushed > 0 && (
                <>
                  {' · '}
                  <b className="warnt">{t('rebase.pushedWarn', { n: pushed })}</b>
                </>
              )}
              {prot && <> · {prot}</>}
            </span>
            <span className="sp" />
            <span className="bx">
              <button className="btn sm danger" autoFocus disabled={busy} onClick={() => void st().start(root)}>
                {t('rebase.do')}
              </button>
              <button className="btn sm" onClick={() => st().askStart(root, false)}>
                {t('common.cancel')}
              </button>
            </span>
          </div>
          <span className="cmdp">{full}</span>
        </div>
      )}
      {head}
      <div className="rb-body">
        <section className="rb-list">
          <div className="rb-rows" role="list" aria-label={t('rebase.list')}>
            {e.items.map((it, i) => {
              const c = plan.commits.find((x) => x.hash === it.hash)
              const folded = it.op === 'squash' || it.op === 'fixup'
              return (
                <div key={it.hash} role="listitem">
                  <div
                    className={['rb-row', it.op, i === e.sel && 'sel', drag === i && 'dragging', over === i && drag !== null && drag !== i && 'over'].filter(Boolean).join(' ')}
                    aria-label={t('rebase.row', { n: i + 1, subject: it.subject })}
                    draggable
                    onDragStart={(ev) => {
                      setDrag(i)
                      ev.dataTransfer.effectAllowed = 'move'
                      ev.dataTransfer.setData('text/plain', it.hash)
                    }}
                    onDragOver={(ev) => {
                      ev.preventDefault()
                      setOver(i)
                    }}
                    onDragEnd={() => {
                      setDrag(null)
                      setOver(null)
                    }}
                    onDrop={(ev) => {
                      ev.preventDefault()
                      const h = ev.dataTransfer.getData('text/plain')
                      if (h) st().move(root, h, i)
                      setDrag(null)
                      setOver(null)
                    }}
                    onClick={() => st().select(root, i)}
                    onDoubleClick={() => st().editMessage(root, i)}
                  >
                    <span className="rb-grip" title={t('rebase.drag')}>
                      <Icon name="grip" small />
                    </span>
                    <span className="rb-num">{i + 1}</span>
                    <i className={['rb-dot', folded && 'in', it.op === 'drop' && 'gone'].filter(Boolean).join(' ')} />
                    <span className="rb-segs" role="radiogroup" aria-label={t('rebase.rowOps', { subject: it.subject })}>
                      {TODO_OPS.map((op: TodoOp) => (
                        <button
                          key={op}
                          role="radio"
                          aria-checked={it.op === op}
                          className={it.op === op ? `rb-seg on ${op}` : 'rb-seg'}
                          title={`${todoWord(op)} (${op[0].toUpperCase()})`}
                          onClick={(ev) => {
                            ev.stopPropagation()
                            st().setOp(root, i, op)
                          }}
                        >
                          {op}
                        </button>
                      ))}
                    </span>
                    <span className="rb-text">
                      {it.op === 'reword' && it.message && it.message.split('\n')[0] !== it.subject ? (
                        <>
                          <s>{it.subject}</s>
                          <b>{it.message.split('\n')[0]}</b>
                        </>
                      ) : (
                        <span className={it.op === 'drop' ? 'strike' : undefined}>{it.subject}</span>
                      )}
                      {c?.pushed && (
                        <span className="rb-pushed" title={t('rebase.pushed.tip')}>
                          <Icon name="cloud" small />
                          {t('rebase.pushed')}
                        </span>
                      )}
                    </span>
                    <code className="rb-hash">{it.hash.slice(0, 7)}</code>
                  </div>
                  {e.editing === i && (
                    <div className="rb-edit">
                      <textarea id="rw-text" ref={box} className="in" value={e.text} onChange={(ev) => st().setText(root, ev.target.value)} rows={4} />
                      <span className="rb-editb">
                        <span className="sp" />
                        <button className="btn sm ghost" onClick={() => st().editMessage(root, null)}>
                          {t('common.cancel')}
                        </button>
                        <button className="btn sm pri" title="⌘↩" onClick={() => st().saveMessage(root)}>
                          {t('common.apply')}
                        </button>
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
        <aside className="rb-side" aria-label={t('rebase.preview')}>
          <div className="rb-sh">
            {t('rebase.result')} <span className="sp" />
            <span className="mute">
              {t('rebase.fromTo', { a: e.items.length, b: result.length })}
            </span>
          </div>
          <div className="rb-res">
            {[...result].reverse().map((r) => (
              <div className="rb-ri" key={r.hash}>
                <i className="rb-dot" />
                <span>
                  <b>{r.subject}</b>
                  {r.folded.length > 0 && <span className="mute">+ {r.folded.map((f) => f.subject).join(' · ')}</span>}
                </span>
              </div>
            ))}
            <div className="rb-ri base">
              <i className="rb-dot b" />
              <span>
                <b>{plan.baseName}</b>
              </span>
            </div>
          </div>
          <div className="rb-sh">
            todo
          </div>
          <pre className="rb-todo" aria-label="todo">{todo}</pre>
          {problem && <p className="rb-prob">{problem}</p>}
          {!same && (
          <button
            className="btn pri wide"
            disabled={!!problem || busy}
            onMouseEnter={show(full || null, t('rebase.do'))}
            onMouseLeave={show(null)}
            onClick={() => st().askStart(root, true)}
          >
            <Icon name="rebase" small />
            {t('rebase.doAsk')}
          </button>
          )}
        </aside>
      </div>
    </div>
  )
}
