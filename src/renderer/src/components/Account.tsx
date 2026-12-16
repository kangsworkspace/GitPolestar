import { useEffect, useState } from 'react'
import { emailOk, GH_SITE, identityProblem, LOGIN_ARGS, suggestIdentity, type GhUser } from '@shared/account'
import { formatCommand } from '@shared/gitParse'
import { t } from '@shared/i18n'
import { useAccount, loginInSettings } from '../account'
import { useStore } from '../store'
import { Icon } from './Icon'

/**
 * 계정 (12-14). No sentences: an empty field, a button, the code, the avatar say it.
 * The account is the GitHub account through gh — the app has no sign-up and holds no token.
 */

/** The GitHub picture; the first letter when it does not load (offline, the visual check). */
export function Avatar({ user, size = 'md' }: { user?: GhUser; size?: 'sm' | 'md' | 'lg' }) {
  const [bad, setBad] = useState(false)
  const letter = (user?.name || user?.login || '?').slice(0, 1).toUpperCase()
  return (
    <span className={`av av-${size}`} aria-hidden="true">
      {user?.avatar && !bad ? <img src={user.avatar} alt="" onError={() => setBad(true)} /> : <b>{letter}</b>}
    </span>
  )
}

/** gh missing: 「gh 설치」 (brew install gh) when Homebrew is there, else the gh site. */
export function GetGh({ big }: { big?: boolean }) {
  const auth = useAccount((s) => s.auth)
  const installing = useAccount((s) => s.installing)
  const err = useAccount((s) => s.installError)
  const install = useAccount((s) => s.install)
  const setPreview = useStore((s) => s.setPreview)
  if (auth?.kind !== 'missing') return null
  const cls = big ? 'btn pri big' : 'btn pri'
  return (
    <span className="acgh">
      {auth.brew ? (
        <button
          className={cls}
          disabled={installing}
          onMouseEnter={() => setPreview('brew install gh', t('account.installGh'))}
          onMouseLeave={() => setPreview(null)}
          onClick={() => void install()}
        >
          <Icon name="download" small />
          {installing ? t('account.installing') : t('account.installGh')}
        </button>
      ) : (
        <button className={cls} title={GH_SITE} onClick={() => window.tail.openUrl(GH_SITE)}>
          <Icon name="download" small />
          cli.github.com
        </button>
      )}
      {err && <span className="rsnote er">{err}</span>}
    </span>
  )
}

/** The one-time code, big, with 복사 · 브라우저 열기 (which copies too) · 취소. */
export function CodeBox() {
  const flow = useAccount((s) => s.flow)
  const cancel = useAccount((s) => s.cancel)
  const [copied, setCopied] = useState(false)
  if (flow.phase !== 'code') return null
  const copy = () => {
    void navigator.clipboard.writeText(flow.code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="acode" role="group" aria-label={t('account.code')}>
      <span className="acode-c mono" data-testid="login-code">
        {flow.code}
      </span>
      <span className="acode-b">
        <button className="btn" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} small />
          {copied ? t('common.copied') : t('common.copy')}
        </button>
        <button
          className="btn pri"
          autoFocus
          title={flow.url}
          onClick={() => {
            copy()
            window.tail.openUrl(flow.url)
          }}
        >
          <Icon name="external" small />
          {t('account.openBrowser')}
        </button>
        <button className="btn ghost" onClick={cancel}>
          {t('common.cancel')}
        </button>
      </span>
      <span className="acode-w" aria-hidden="true">
        <i />
      </span>
    </div>
  )
}

/**
 * Whatever the login needs next: gh 설치 · 「GitHub 로그인」 · the code · a failure (+ 터미널 when gh
 * wanted to ask something the app cannot answer). `label` is the button's word (시작 화면:
 * 「GitHub로 시작하기」). `here` = run the login in place (else in 설정 › 계정).
 */
export function LoginBox({ label = t('account.login'), big, here = true, root }: { label?: string; big?: boolean; here?: boolean; root?: string }) {
  const auth = useAccount((s) => s.auth)
  const flow = useAccount((s) => s.flow)
  const login = useAccount((s) => s.login)
  const setPreview = useStore((s) => s.setPreview)
  if (!auth) return null
  if (auth.kind === 'missing') return <GetGh big={big} />
  if (auth.kind === 'ok') return null
  if (flow.phase === 'code' && here) return <CodeBox />
  const start = () => (here ? void login() : loginInSettings())
  return (
    <span className="aclog">
      <button
        className={big ? 'btn pri big' : 'btn pri'}
        disabled={flow.phase === 'starting'}
        onMouseEnter={() => setPreview(formatCommand(LOGIN_ARGS, 'gh'), label)}
        onMouseLeave={() => setPreview(null)}
        onClick={start}
      >
        <Icon name="user" small={!big} />
        {flow.phase === 'starting' ? `${label}…` : label}
      </button>
      {flow.phase === 'fail' && (
        <span className="aclog-f">
          <span className="rsnote er mono" title={flow.line}>
            {flow.line}
          </span>
          {flow.prompt && (
            <button className="btn sm" title={formatCommand(LOGIN_ARGS, 'gh')} onClick={() => void window.tail.openTerminal(root ?? '')}>
              <Icon name="terminal" small />
              {t('common.terminal')}
            </button>
          )}
        </span>
      )}
    </span>
  )
}

/**
 * git's name · email. Shows the global values; when they are empty and GitHub is logged in, the
 * GitHub name and noreply address are filled in (not saved until the button). A repository's own
 * (--local) value wins there: a small mark says so.
 */
export function IdentityFields({
  repo,
  effective,
  submit = t('common.save'),
  always,
  onSaved,
  autoFocus,
  disabled
}: {
  repo?: string
  /** Fill from what git would use in the repository (commit panel) rather than the global values */
  effective?: boolean
  submit?: string
  /** The button works with nothing changed too (a step of something bigger) */
  always?: boolean
  onSaved?: () => void
  autoFocus?: boolean
  /** The submit waits for something else too (commit panel: a summary, staged files) */
  disabled?: boolean
}) {
  const identity = useAccount((s) => s.identities[repo ?? ''])
  const user = useAccount((s) => (s.auth?.kind === 'ok' ? s.auth.user : undefined))
  const save = useAccount((s) => s.saveIdentity)
  const load = useAccount((s) => s.loadIdentity)
  const repoName = useStore((s) => s.tabs.find((t) => t.root === repo)?.name)
  const setPreview = useStore((s) => s.setPreview)
  const base = effective ? { name: identity?.name, email: identity?.email } : identity?.global
  const fill = suggestIdentity(base, user)
  const [name, setName] = useState(fill.name)
  const [email, setEmail] = useState(fill.email)
  const [touched, setTouched] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => void load(repo), [repo, load])
  // New values from git or GitHub fill the fields until the user types.
  useEffect(() => {
    if (touched) return
    setName(fill.name)
    setEmail(fill.email)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill.name, fill.email])

  if (!identity) return null
  const problem = identityProblem(name, email)
  const same = name.trim() === (identity.global.name ?? '') && email.trim() === (identity.global.email ?? '')
  const can = !problem && !busy && !disabled && (!same || always)
  const go = async () => {
    if (!can) return
    setBusy(true)
    const e = await save(name, email, repo)
    setBusy(false)
    setErr(e)
    if (!e) {
      setTouched(false)
      onSaved?.()
    }
  }
  const local = (k: 'name' | 'email') =>
    identity.local[k] ? (
      <span className="acl" title={`${repoName ?? t('account.thisRepo')} · --local · ${identity.local[k]}`} data-testid={`local-${k}`}>
        <Icon name="folder" small />
        {repoName ?? 'local'}
      </span>
    ) : null
  const cmd = `git config --global user.name ${JSON.stringify(name.trim())} · git config --global user.email ${email.trim()}`
  return (
    <form
      className="acid"
      aria-label={t('account.identity')}
      onSubmit={(e) => {
        e.preventDefault()
        void go()
      }}
    >
      <label className="acf">
        <span className="rsl">{t('common.name')}</span>
        <input
          className="in"
          value={name}
          autoFocus={autoFocus}
          spellCheck={false}
          aria-label={t('account.name.aria')}
          aria-invalid={!!name && !name.trim()}
          onChange={(e) => {
            setTouched(true)
            setName(e.target.value)
          }}
        />
        {local('name')}
      </label>
      <label className="acf">
        <span className="rsl">{t('common.email')}</span>
        <input
          className="in mono"
          value={email}
          spellCheck={false}
          aria-label={t('account.email.aria')}
          aria-invalid={!!email && !emailOk(email)}
          onChange={(e) => {
            setTouched(true)
            setEmail(e.target.value)
          }}
        />
        {local('email')}
      </label>
      <span className="acid-b">
        {err && <span className="rsnote er">{err}</span>}
        <span className="sp" />
        <button className="btn pri" type="submit" disabled={!can} onMouseEnter={() => setPreview(cmd, submit)} onMouseLeave={() => setPreview(null)}>
          {busy ? `${submit}…` : submit}
        </button>
      </span>
    </form>
  )
}

/** 설정 › 계정: GitHub (avatar · id · 로그아웃, or the login) and git's name · email. */
export function AccountSection() {
  const auth = useAccount((s) => s.auth)
  const logout = useAccount((s) => s.logout)
  const refresh = useAccount((s) => s.refresh)
  const active = useStore((s) => s.active)
  useEffect(() => void refresh(), [refresh])
  const user = auth?.kind === 'ok' ? auth.user : undefined
  return (
    <>
      <div className="rscard" aria-label="GitHub">
        <span className="acrow">
          <Icon name="user" />
          <b className="rsname">GitHub</b>
          <span className="sp" />
          {auth?.kind === 'ok' && (
            <span className="acme" data-testid="account-me">
              <Avatar user={user} />
              <span className="acme-t">
                <b>{user?.name ?? user?.login ?? 'GitHub'}</b>
                {user && <span className="mono dim">{user.login}</span>}
              </span>
              <button className="btn sm ghost" title="gh auth logout" onClick={() => void logout()}>
                {t('account.logout')}
              </button>
            </span>
          )}
        </span>
        {auth && auth.kind !== 'ok' && <LoginBox root={active ?? undefined} />}
      </div>
      <div className="rscard" aria-label={t('account.commitIdentity')}>
        <span className="acrow">
          <Icon name="commit" />
          <b className="rsname">git</b>
        </span>
        <IdentityFields repo={active ?? undefined} />
      </div>
    </>
  )
}

/** Toolbar's right end, only when logged in: the avatar → 아이디 · 설정 › 계정 · 로그아웃. */
export function AccountButton() {
  const auth = useAccount((s) => s.auth)
  if (auth?.kind !== 'ok') return null
  const user = auth.user
  const open = async () => {
    const id = await window.tail.popupMenu([
      { id: 'me', label: user?.login ?? 'GitHub', enabled: false },
      { id: 'sep', label: '', separator: true },
      { id: 'settings', label: t('account.menu.settings') },
      { id: 'logout', label: t('account.logout') }
    ])
    if (id === 'settings') useStore.getState().toggleSettings(true, 'account')
    else if (id === 'logout') void useAccount.getState().logout()
  }
  return (
    <span className="tgrp">
      <button className="tb tb-av" aria-label={t('account.title')} aria-haspopup="menu" title={user?.login ?? 'GitHub'} onClick={() => void open()}>
        <Avatar user={user} size="sm" />
      </button>
    </span>
  )
}
