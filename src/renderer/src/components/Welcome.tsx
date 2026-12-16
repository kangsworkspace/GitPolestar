import { useEffect, useMemo, useRef, useState } from 'react'
import { APP_NAME } from '@shared/brand'
import { cloneFolder, cloneUrl, type GhRepo } from '@shared/account'
import { folderFromUrl, looksCloneable } from '@shared/frame'
import type { Progress } from '@shared/gitErrors'
import { t } from '@shared/i18n'
import { useAccount } from '../account'
import { useStore } from '../store'
import { Avatar, IdentityFields, LoginBox } from './Account'
import { Icon, Scene } from './Icon'
import { OpenBand, RepoActions } from './Empty'

/**
 * 시작 화면 (결정 2026-12-14 — 「일반 앱처럼 등록」). The account is the GitHub account: no server of
 * ours, no sign-up form. First run only (settings have no `welcome`):
 *   ① 별자리 · 이름 · 「GitHub로 시작하기」 (gh 설치 first when gh is missing) · 건너뛰기
 *   ② 프로필: avatar · name · id · the name · email commits will carry → 완료
 *   ③ 첫 저장소: 내 GitHub 저장소에서 복제 · 폴더 열기 · 새 저장소
 * No sentences — picture, name, buttons.
 */
export function Welcome() {
  const step = useAccount((s) => s.welcome)
  const auth = useAccount((s) => s.auth)
  const flow = useAccount((s) => s.flow)
  const set = useAccount((s) => s.setWelcome)
  const finish = useAccount((s) => s.finishWelcome)
  const was = useRef(auth?.kind)
  // Logged in from this screen → the profile. Already logged in when the app started (auth just not read yet) is not that.
  useEffect(() => {
    if (step === 'start' && was.current && was.current !== 'ok' && auth?.kind === 'ok') set('profile')
    was.current = auth?.kind
  }, [auth?.kind, step, set])
  if (!step) return null
  const user = auth?.kind === 'ok' ? auth.user : undefined
  return (
    <div className="wl" role="dialog" aria-modal="true" aria-label={t('welcome.title')}>
      <div className="wlin" data-step={step}>
        {step === 'start' && (
          <>
            <Scene scene="empty" size="lg" />
            <h1 className="wlname">{APP_NAME}</h1>
            {auth?.kind === 'ok' ? (
              <button className="btn pri big" autoFocus onClick={() => set('profile')}>
                <Avatar user={user} size="sm" />
                {t('welcome.github')}
              </button>
            ) : (
              <LoginBox label={t('welcome.github')} big />
            )}
            {flow.phase !== 'code' && (
              <button className="btn ghost sm wlskip" onClick={() => finish('skipped')}>
                {t('welcome.skip')}
              </button>
            )}
          </>
        )}
        {step === 'profile' && (
          <>
            <span className="wlme">
              <Avatar user={user} size="lg" />
              <b>{user?.name ?? user?.login}</b>
              {user && <span className="mono dim">{user.login}</span>}
            </span>
            <div className="wlcard">
              <IdentityFields submit={t('welcome.done')} always autoFocus onSaved={() => set('repo')} />
            </div>
          </>
        )}
        {step === 'repo' && <FirstRepo />}
      </div>
    </div>
  )
}

/** ③ 첫 저장소 — the 새 탭 screen's form (창 틀 12-15): small buttons · a band when a folder is not a repository. */
function FirstRepo() {
  const finish = useAccount((s) => s.finishWelcome)
  return (
    <div className="ntin wlnt">
      <Scene scene="empty" size="md" />
      <OpenBand onOpened={() => finish('done')} />
      <RepoActions onOpened={() => finish('done')} />
      <button className="btn ghost sm wlskip" onClick={() => finish('done')}>
        {t('welcome.skip')}
      </button>
    </div>
  )
}

/**
 * 「복제」: the account's repositories (gh repo list) + a filter → a folder → `git clone` → a tab.
 * From the 시작 화면 ③, the empty screen (logged in) and ⌘K.
 */
export function CloneSheet() {
  const close = () => useAccount.getState().toggleClone(false)
  const [repos, setRepos] = useState<GhRepo[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const loggedIn = useAccount((s) => s.auth?.kind === 'ok')
  const [url, setUrl] = useState('')

  useEffect(() => {
    input.current?.focus()
    let live = true
    // Not logged in: the URL row only (창 틀 12-15).
    if (useAccount.getState().auth?.kind === 'ok')
      void window.tail.ghRepos(useStore.getState().active ?? undefined).then((r) => {
        if (!live) return
        if (r.ok) setRepos(r.value)
        else setErr(r.error)
      })
    const off = window.tail.onCloneProgress(setProgress)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', esc, true)
    return () => {
      live = false
      off()
      window.removeEventListener('keydown', esc, true)
    }
  }, [])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (repos ?? []).filter((r) => !s || r.name.toLowerCase().includes(s) || (r.description ?? '').toLowerCase().includes(s))
  }, [repos, q])

  const clone = (r: GhRepo) => cloneFrom(r.name, cloneUrl(r), cloneFolder(r))
  const cloneByUrl = () => {
    const folder = folderFromUrl(url)
    if (!looksCloneable(url) || !folder) return setErr(t('clone.err.url', { url: url.trim() }))
    void cloneFrom(url.trim(), url.trim(), folder)
  }
  const cloneFrom = async (key: string, src: string, folder: string) => {
    if (busy) return
    setErr(null)
    const parent = await window.tail.pickFolder('clone')
    if (!parent) return
    setBusy(key)
    setProgress(null)
    const res = await window.tail.clone(parent, src, folder)
    setBusy(null)
    if (!res.ok) return setErr(res.error)
    await useStore.getState().open(res.value)
    close()
    if (useAccount.getState().welcome) useAccount.getState().finishWelcome('done')
  }

  return (
    <div className="setbg clbg" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <section className="sets cls" role="dialog" aria-modal="true" aria-label={t('clone.do')}>
        <div className="setmain">
          <header className="seth">
            <Icon name="cloud" small />
            <b>{t('clone.do')}</b>
            <span className="sp" />
            <button className="ib" aria-label={t('clone.close')} title={t('common.closeEsc')} disabled={!!busy} onClick={close}>
              <Icon name="x" small />
            </button>
          </header>
          <div className="setbody">
            <form
              className="clu"
              onSubmit={(e) => {
                e.preventDefault()
                cloneByUrl()
              }}
            >
              <input
                ref={loggedIn ? undefined : input}
                className="in mono"
                value={url}
                placeholder="https://github.com/…  ·  git@…"
                spellCheck={false}
                aria-label="URL"
                onChange={(e) => setUrl(e.target.value)}
              />
              <button className="btn" type="submit" disabled={!!busy || !url.trim()}>
                {busy && busy === url.trim() ? (progress ? `${progress.phase}${progress.percent !== undefined ? ` ${progress.percent}%` : ''}` : 'clone…') : t('clone.do')}
              </button>
            </form>
            {loggedIn && (
              <label className="clq">
                <Icon name="search" small />
                <input ref={input} className="in" value={q} placeholder={t('common.repo')} spellCheck={false} aria-label={t('clone.filter.aria')} onChange={(e) => setQ(e.target.value)} />
              </label>
            )}
            {err && (
              <p className="rsnote er mono" role="alert">
                {err}
              </p>
            )}
            {loggedIn && !repos && !err && <p className="rsnote">…</p>}
            <ul className="cll" aria-label={t('clone.list')}>
              {shown.map((r) => (
                <li key={r.name}>
                  <button className="clr" disabled={!!busy} title={`git clone ${cloneUrl(r)}`} onClick={() => void clone(r)}>
                    <Icon name={r.private ? 'lock' : 'folder'} small />
                    <b className="mono">{r.name}</b>
                    {r.description && <span className="dim">{r.description}</span>}
                    {busy === r.name && (
                      <span className="clp mono">{progress ? `${progress.phase}${progress.percent !== undefined ? ` ${progress.percent}%` : ''}` : 'clone…'}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  )
}
