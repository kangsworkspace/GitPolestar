import { useEffect, useRef } from 'react'
import { baseChoices, ghNotice, prCreateArgs, prProblem } from '@shared/pr'
import { preview, pushAction } from '../actions'
import { formatCommand } from '@shared/gitParse'
import { t } from '@shared/i18n'
import { usePr, type PrForm } from '../pr'
import { useStore, type Tab } from '../store'
import { Icon } from './Icon'
import { LoginBox } from './Account'
import { tx } from './Term'

/**
 * 「PR 만들기…」 (M4b): the current branch → title · body · base → the `gh pr create` it will run →
 * a confirm strip → done (the URL gh printed). gh missing / not logged in: 「gh 설치」 / 「GitHub 로그인」
 * in place of the form (계정, 12-14), and the form comes back by itself once gh can.
 */
export function PrSheet({ tab }: { tab: Tab }) {
  const root = tab.root
  const f = usePr((s) => s.forms[root])
  const gh = usePr((s) => s.repos[root]?.state)
  const st = usePr.getState
  const setPreview = useStore((s) => s.setPreview)
  const title = useRef<HTMLInputElement>(null)

  useEffect(() => {
    title.current?.focus()
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      const cur = st().forms[root]
      if (cur?.confirm) st().setForm(root, { confirm: false })
      else st().closeForm(root)
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [root, st])

  if (!f) return null
  const close = () => st().closeForm(root)
  const remotes = (tab.refs?.refs ?? []).filter((r) => r.kind === 'remote').map((r) => r.name)
  const bases = baseChoices(remotes, f.head)
  const problem = prProblem(f)
  const cmd = formatCommand(prCreateArgs(f), 'gh')
  const br = tab.refs?.refs.find((r) => r.kind === 'local' && r.name === f.head)
  // Not on the remote yet (gh refuses) or commits left to push: the Push button comes with it.
  const notPushed = !br?.upstream ? t('pr.notOnRemote') : tab.status?.ahead ? t('pr.unpushed', { n: tab.status.ahead }) : null
  const push = notPushed ? pushAction(tab) : null
  const ghLine = !gh ? '…' : gh.kind === 'missing' || gh.kind === 'login' ? ghNotice(gh) : null
  const set = (patch: Partial<PrForm>) => st().setForm(root, { ...patch, confirm: false, error: undefined })

  return (
    <div className="setbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className="sets prs" role="dialog" aria-modal="true" aria-label={t('pr.create')}>
        <div className="setmain">
          <header className="seth">
            <Icon name="pr" small />
            <b>{t('pr.create')}</b>
            <span className="dim">
              {f.head || t('common.detached')} → {f.base || '?'}
            </span>
            <span className="sp" />
            <button className="ib" aria-label={t('pr.close')} title={t('common.closeEsc')} onClick={close}>
              <Icon name="x" small />
            </button>
          </header>
          {f.url !== undefined ? (
            <div className="setbody">
              <p className="prdone">
                <Icon name="check" />
                {t('toolbar.pr')}
              </p>
              {f.url && (
                <a className="prurl mono" href={f.url} target="_blank" rel="noreferrer">
                  {f.url}
                </a>
              )}
              <span className="prbtns">
                <span className="sp" />
                <button className="btn pri" onClick={close}>
                  {t('common.close')}
                </button>
              </span>
            </div>
          ) : ghLine ? (
            <div className="setbody">
              {gh?.kind === 'login' || gh?.kind === 'missing' ? (
                // 계정 (12-14): log in right here — the code shows in this sheet. 터미널 stays under 「…」.
                <span className="prbtns prlog">
                  <LoginBox root={root} />
                  <span className="sp" />
                  {gh.kind === 'login' && (
                    <button
                      className="ib"
                      aria-label={t('common.more')}
                      aria-haspopup="menu"
                      title={t('common.terminal')}
                      onClick={() =>
                        void window.tail.popupMenu([{ id: 'terminal', label: t('common.terminal') }]).then((id) => id === 'terminal' && void window.tail.openTerminal(root))
                      }
                    >
                      <Icon name="more" small />
                    </button>
                  )}
                </span>
              ) : (
                <p className="prgh">{ghLine}</p>
              )}
            </div>
          ) : (
            <div className="setbody">
              <label className="prf">
                <span className="rsl">{t('pr.title')}</span>
                <input ref={title} className="in" value={f.title} onChange={(e) => set({ title: e.target.value })} aria-label={t('pr.title.aria')} />
              </label>
              <label className="prf">
                <span className="rsl">{t('pr.body')}</span>
                <textarea className="in" rows={6} value={f.body} onChange={(e) => set({ body: e.target.value })} aria-label={t('pr.body.aria')} placeholder={t('pr.body.hint')} />
              </label>
              <div className="prrow">
                <label className="prf">
                  <span className="rsl">base</span>
                  <select className="in" value={f.base} onChange={(e) => set({ base: e.target.value })} aria-label={t('pr.base.aria')}>
                    {!bases.includes(f.base) && <option value={f.base}>{f.base || '—'}</option>}
                    {bases.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="rsck prdraft">
                  <input type="checkbox" checked={f.draft} onChange={(e) => set({ draft: e.target.checked })} />
                  <span>
                    <b>{t('pr.draft')}</b>
                  </span>
                </label>
              </div>
              {notPushed && (
                <p className="prwarn">
                  {notPushed}
                  {push && (
                    <button className="btn sm" onClick={() => void useStore.getState().run(root, push)} onMouseEnter={() => setPreview(preview(push), t('toolbar.push'))} onMouseLeave={() => setPreview(null)}>
                      <Icon name="push" small />
                      {tx('toolbar.push')}
                    </button>
                  )}
                </p>
              )}
              {f.error && <p className="prerr">{f.error}</p>}
              {f.confirm ? (
                <div className="strip anim" role="alertdialog" aria-label={t('pr.confirm')}>
                  <div className="sl">
                    <Icon name="warn" className="acc" />
                    <span className="tx">
                      <b>{t('pr.create')}</b> — {f.head} → {f.base}
                      {f.draft ? t('pr.draftMark') : ''}
                    </span>
                    <span className="sp" />
                    <span className="bx">
                      <button className="btn sm danger" autoFocus disabled={f.busy} onClick={() => void st().create(root)}>
                        {f.busy ? t('pr.creating') : t('pr.create')}
                      </button>
                      <button className="btn sm" onClick={() => st().setForm(root, { confirm: false })}>
                        {t('common.cancel')}
                      </button>
                    </span>
                  </div>
                  <span className="cmdp">{cmd}</span>
                </div>
              ) : (
                <span className="prbtns">
                  {problem && <span className="prerr">{problem}</span>}
                  <span className="sp" />
                  <button className="btn" onClick={close}>
                    {t('common.cancel')}
                  </button>
                  <button
                    className="btn pri"
                    disabled={!!problem}
                    onMouseEnter={() => setPreview(cmd, t('pr.create'))}
                    onMouseLeave={() => setPreview(null)}
                    onClick={() => st().setForm(root, { confirm: true })}
                  >
                    {t('pr.createAsk')}
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
