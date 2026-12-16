import { useEffect, useRef } from 'react'
import { connectPushArgs, createArgs, fullName, localEmailArgs, nameProblem, remoteAddArgs, urlProblem, type Visibility } from '@shared/publish'
import { loginFixes } from '@shared/account'
import { formatCommand } from '@shared/gitParse'
import { t } from '@shared/i18n'
import { loginInSettings, useAccount } from '../account'
import { draftOf, noreplyFor, usePublish, type PublishForm } from '../publish'
import { blockedBy } from '../actions'
import { useStore, type Tab } from '../store'
import { Icon } from './Icon'
import { LoginBox } from './Account'

const VIS: Visibility[] = ['private', 'public']

/** The git · gh commands the sheet will run, as shown on the command line and the confirm strip. */
function commandsOf(root: string, f: PublishForm, branch: string): string {
  try {
    if (f.mode === 'url') return [remoteAddArgs(f.url), connectPushArgs(branch)].map((a) => formatCommand(a)).join('  →  ')
    const d = draftOf(root, f)
    return [formatCommand(createArgs(d), 'gh'), ...(d.localEmail ? [formatCommand(localEmailArgs(d.localEmail))] : [])].join('  →  ')
  } catch {
    return ''
  }
}

/**
 * 「GitHub에 올리기」 (결정 2026-12-15): 올릴 곳 · 이름 · 설명 · 비공개/공개 → the gh command → one confirm strip.
 * Below: 「주소로 잇기」 for an empty repository that already exists. Not logged in → the login in its place.
 */
export function PublishSheet({ tab }: { tab: Tab }) {
  const root = tab.root
  const f = usePublish((s) => s.forms[root])
  const st = usePublish.getState
  const auth = useAccount((s) => s.auth)
  // Read through draftOf / noreplyFor below; subscribed here so the sheet follows them.
  useAccount((s) => s.identities[root])
  const rules = useStore((s) => s.settings.repos?.[root])
  const setPreview = useStore((s) => s.setPreview)
  const name = useRef<HTMLInputElement>(null)
  const url = useRef<HTMLInputElement>(null)
  const mode = f?.mode
  const ok = auth?.kind === 'ok'

  useEffect(() => {
    setPreview(null)
    if (mode === 'url') url.current?.focus()
    else name.current?.select()
  }, [mode, ok, setPreview])
  // The name exists: back to its field.
  useEffect(() => {
    if (f?.taken) name.current?.select()
  }, [f?.taken])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      const cur = st().forms[root]
      if (cur?.busy) return
      if (cur?.confirm) st().set(root, { confirm: false })
      else st().close(root)
    }
    window.addEventListener('keydown', esc, true)
    return () => {
      window.removeEventListener('keydown', esc, true)
      setPreview(null)
    }
  }, [root, st, setPreview])

  if (!f) return null
  const close = () => !f.busy && st().close(root)
  const set = (patch: Partial<PublishForm>) => st().set(root, { ...patch, confirm: false, error: undefined, taken: false, auth: false })
  const branch = tab.refs?.head.branch ?? ''
  const login = auth?.kind === 'ok' ? auth.user?.login : undefined
  const owners = [...(login ? [login] : []), ...(f.info?.orgs ?? [])]
  const noreply = noreplyFor(root, f)
  const emails = f.mode === 'new' && f.visibility === 'public' ? (f.info?.emails ?? []) : []
  const isUrl = f.mode === 'url'
  const problem = isUrl ? urlProblem(f.url) : nameProblem(f.name)
  const block = blockedBy({ kind: 'push', remote: 'origin', branch, setUpstream: true }, rules)
  const cmd = commandsOf(root, f, branch)
  const what = isUrl ? t('publish.connect') : t('publish.do')
  const ask = () => !problem && !block && !f.busy && st().set(root, { confirm: true, error: undefined })

  return (
    <div className="setbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className="sets prs" role="dialog" aria-modal="true" aria-label={t('publish.title')}>
        <div className="setmain">
          <header className="seth">
            <Icon name="cloud" small />
            <b>{t('publish.title')}</b>
            <span className="dim">{branch}</span>
            <span className="sp" />
            <button className="ib" aria-label={t('publish.close')} title={t('common.closeEsc')} disabled={f.busy} onClick={close}>
              <Icon name="x" small />
            </button>
          </header>
          <form
            className="setbody"
            onSubmit={(e) => {
              e.preventDefault()
              ask()
            }}
          >
            {isUrl ? (
              <label className="prf">
                <span className="rsl">{t('publish.url')}</span>
                <input
                  ref={url}
                  className="in mono"
                  value={f.url}
                  spellCheck={false}
                  placeholder="https://github.com/…"
                  aria-label={t('publish.url.aria')}
                  aria-invalid={!!f.url && !!problem}
                  disabled={f.busy}
                  onChange={(e) => set({ url: e.target.value })}
                />
              </label>
            ) : !ok ? (
              <span className="prbtns prlog">
                <LoginBox root={root} />
              </span>
            ) : (
              <>
                <div className="prrow pbto">
                  <label className="prf">
                    <span className="rsl">{t('publish.owner')}</span>
                    <select className="in" value={f.owner ?? login ?? ''} disabled={f.busy} aria-label={t('publish.owner')} onChange={(e) => set({ owner: e.target.value })}>
                      {!owners.length && <option value="">GitHub</option>}
                      {owners.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="prf">
                    <span className="rsl">{t('common.name')}</span>
                    <input
                      ref={name}
                      className="in mono"
                      value={f.name}
                      spellCheck={false}
                      aria-label={t('publish.name.aria')}
                      aria-invalid={f.taken || !!problem}
                      disabled={f.busy}
                      onChange={(e) => set({ name: e.target.value })}
                    />
                  </label>
                </div>
                <label className="prf">
                  <span className="rsl">{t('publish.description')}</span>
                  <input className="in" value={f.description} aria-label={t('publish.description.aria')} disabled={f.busy} onChange={(e) => set({ description: e.target.value })} />
                </label>
                <div className="rsblk" role="radiogroup" aria-label={t('publish.visibility')}>
                  <span className="rsseg">
                    {VIS.map((v) => (
                      <button key={v} type="button" role="radio" aria-checked={f.visibility === v} disabled={f.busy} className={f.visibility === v ? 'seg on' : 'seg'} onClick={() => set({ visibility: v })}>
                        {t(`publish.${v}`)}
                      </button>
                    ))}
                  </span>
                </div>
                {noreply && (
                  <label className="rsck" title={noreply}>
                    <input type="checkbox" checked={f.noreply} disabled={f.busy} onChange={(e) => set({ noreply: e.target.checked })} />
                    <span>{t('publish.noreply')}</span>
                  </label>
                )}
                {emails.length > 0 && (
                  // Commits that are already there keep their address: the checkbox only covers the next ones.
                  <p className="prwarn" data-testid="publish-emails" title={emails.join('\n')}>
                    <Icon name="warn" small />
                    {t('publish.emails', { n: f.info?.commits ?? 0 })} · {emails.slice(0, 2).join(' · ')}
                    {emails.length > 2 ? ` ${t('common.others', { n: emails.length - 2 })}` : ''}
                  </p>
                )}
              </>
            )}
            {f.error && (
              <div className="strip err anim pberr" role="alert">
                <div className="sl">
                  <Icon name="alert" className="er" />
                  <b className="tt" title={f.error}>
                    {f.error}
                  </b>
                  {f.taken && <span className="mono kl">{fullName(draftOf(root, f))}</span>}
                  <span className="sp" />
                  {f.auth && (
                    <span className="bx">
                      {loginFixes(f.url) ? (
                        <button type="button" className="btn sm" onClick={() => (st().close(root), loginInSettings())}>
                          <Icon name="user" small />
                          {t('account.login')}
                        </button>
                      ) : (
                        <button type="button" className="btn sm" onClick={() => void window.tail.openTerminal(root)}>
                          <Icon name="terminal" small />
                          {t('common.terminal')}
                        </button>
                      )}
                    </span>
                  )}
                </div>
              </div>
            )}
            {f.confirm ? (
              <div className="strip anim" role="alertdialog" aria-label={t('publish.confirm', { what })}>
                <div className="sl">
                  <Icon name="warn" className="acc" />
                  <span className="tx">
                    {isUrl ? (
                      <>
                        <b>{t('publish.connect')}</b> — {branch} → {f.url.trim()}
                      </>
                    ) : (
                      <>
                        {t('publish.do')} — <span data-testid="publish-vis">{f.visibility === 'public' ? <b>{t('publish.public')}</b> : t('publish.private')}</span> · {fullName(draftOf(root, f))}
                      </>
                    )}
                  </span>
                  <span className="sp" />
                  <span className="bx">
                    <button type="button" className="btn sm danger" autoFocus disabled={f.busy} onClick={() => void st().submit(root)}>
                      {f.busy ? `${what}…` : what}
                    </button>
                    <button type="button" className="btn sm" onClick={() => (f.busy ? window.tail.cancel(root) : st().set(root, { confirm: false }))}>
                      {f.busy ? t('common.stop') : t('common.cancel')}
                    </button>
                  </span>
                </div>
                <span className="cmdp pbcmd">{cmd}</span>
              </div>
            ) : (
              <span className="prbtns">
                <button type="button" className="btn sm ghost" onClick={() => set({ mode: isUrl ? 'new' : 'url' })}>
                  <Icon name={isUrl ? 'cloud' : 'external'} small />
                  {isUrl ? t('publish.new') : t('publish.connectUrl')}
                </button>
                <span className="sp" />
                {(block || (problem && (isUrl ? f.url : ok))) && <span className="prerr">{block ?? problem}</span>}
                {(isUrl || ok) && (
                  <button
                    type="submit"
                    className="btn pri"
                    disabled={!!problem || !!block}
                    onMouseEnter={() => setPreview(cmd, what)}
                    onMouseLeave={() => setPreview(null)}
                  >
                    {what}…
                  </button>
                )}
              </span>
            )}
          </form>
        </div>
      </section>
    </div>
  )
}
