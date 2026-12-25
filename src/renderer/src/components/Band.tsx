import { useEffect, useRef, useState, type ReactNode } from 'react'
import { commandFor, shownArg, type WriteAction } from '@shared/commands'
import { branchNameProblem } from '@shared/commands'
import { APP_NAME } from '@shared/brand'
import { blockedBy, preview, pushAction } from '../actions'
import { useStore, WIP, type Band as BandT, type Tab } from '../store'
import { Icon } from './Icon'
import { BandArt } from './BandArt'
import { useConflict } from '../conflict'
import { ConflictBand } from './ConflictBand'
import { PredictBand } from './PredictBand'
import { StashBand } from './StashBand'
import { useBandItem } from '../predict'
import { gapParts, gapWords, needsFetch, pushWay, type PushGap } from '@shared/pushGap'
import { pushedDown } from '@shared/stash'
import { loginFixes } from '@shared/account'
import { t } from '@shared/i18n'
import { loginInSettings } from '../account'
import { tx } from './Term'

/**
 * The band between the toolbar and the list. One at a time:
 * running write (progress · slow · 중단) › the tab's band (confirm · input · choices · failure · notice).
 */
export function Band({ tab }: { tab: Tab }) {
  const running = useDelayed(!!tab.repo?.running, 400)
  const stopped = useConflict((s) => !!s.repos[tab.root]?.c)
  const clash = useBandItem(tab)
  if (tab.repo?.running && (running || tab.repo.slow)) return <Running tab={tab} />
  // Stopped on conflicts (M4a): the conflict band stands in for 「충돌로 멈췄습니다」 and stays
  // under every other band (a confirm · notice shows first, then it comes back).
  const handOver = tab.band?.k === 'fail' && tab.band.result.failure?.kind === 'conflict'
  if (stopped && (!tab.band || handOver)) return <ConflictBand tab={tab} />
  // 충돌 미리 알림 (M4c) is the quietest band: only when nothing else has something to say.
  if (!tab.band) return clash && !tab.repo?.running ? <PredictBand tab={tab} item={clash} /> : null
  return <TabBand tab={tab} band={tab.band} />
}

function useDelayed(on: boolean, ms: number): boolean {
  const [v, setV] = useState(false)
  useEffect(() => {
    if (!on) {
      setV(false)
      return
    }
    const t = setTimeout(() => setV(true), ms)
    return () => clearTimeout(t)
  }, [on, ms])
  return v
}

function Running({ tab }: { tab: Tab }) {
  const r = tab.repo!
  const p = r.progress
  const cancel = () => window.tail.cancel(tab.root)
  const cmd = useStore((s) => s.commands.find((c) => c.repo === tab.root && c.running && c.write))
  if (r.slow) {
    return (
      <div className="strip warn anim" role="status">
        <Icon name="warn" />
        <b title={t('band.slow.tip')}>{t('band.slow.title', { what: r.running ?? '' })}</b>
        <span className="sp" />
        <span className="bx">
          <button className="btn sm pri" onClick={() => void window.tail.openTerminal(tab.root)}>
            <Icon name="terminal" small />
            {t('band.openTerminal')}
          </button>
          <button className="btn sm" onClick={cancel}>
            {t('common.stop')}
          </button>
        </span>
        {cmd && <Cmd text={preview(null, cmd.args)} />}
      </div>
    )
  }
  return (
    <div className="strip neu anim run" role="status" aria-live="polite">
      <BandArt scene={/^(fetch|pull)$/.test(r.kind ?? '') ? 'fetch' : 'busy'} />
      <b>{r.running}</b>
      <div className={p?.percent !== undefined ? 'track' : 'track loop'} aria-hidden="true">
        <div className="rail" />
        <div className="done" style={p?.percent !== undefined ? { width: `${p.percent}%` } : undefined} />
      </div>
      <span className="pg mono">
        {p ? `${p.phase}${p.count ? ` ${p.count}` : ''}` : ''}
        {r.waiting > 0 ? ` · ${t('band.waiting', { n: r.waiting })}` : ''}
      </span>
      <button className="btn sm ghost" onClick={cancel}>
        {t('common.stop')}
      </button>
      {cmd && <Cmd text={preview(null, cmd.args)} />}
    </div>
  )
}

function Cmd({ text }: { text: string }) {
  return <span className="cmdp">{text}</span>
}

function TabBand({ tab, band }: { tab: Tab; band: BandT }) {
  const setBand = useStore((s) => s.setBand)
  const run = useStore((s) => s.run)
  const undo = useStore((s) => s.undo)
  const close = () => setBand(tab.root, undefined)
  const root = tab.root

  useEffect(() => {
    if (band.k !== 'notice') return
    const t = setTimeout(close, 5000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [band])

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && band.k !== 'input' && close()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [band])

  switch (band.k) {
    case 'notice':
      return (
        <div className="strip neu anim" role="status">
          <Icon name="info" />
          <span>{band.text}</span>
          <span className="sp" />
          <button className="btn sm ghost" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      )
    case 'first-commit': {
      const files = tab.status?.files.length ?? 0
      const write = async () => {
        close()
        await useStore.getState().select(root, WIP)
        requestAnimationFrame(() => document.getElementById('commit-summary')?.focus())
      }
      return (
        <div className="strip anim" role="alertdialog" aria-label={t('band.firstCommit.title')}>
          <div className="sl">
            <Icon name="commit" className="acc" />
            <span className="tx">
              <b>{t('band.firstCommit.title')}</b> — {files ? t('common.changes', { n: files }) : t('common.noCommits')}
            </span>
            <span className="sp" />
            <span className="bx">
              {files > 0 && (
                <button className="btn sm pri" autoFocus onClick={() => void write()}>
                  {t('band.firstCommit.go')}
                </button>
              )}
              <button className="btn sm ghost" onClick={close}>
                {t('common.close')}
              </button>
            </span>
          </div>
        </div>
      )
    }
    case 'confirm':
      // severe (reset --hard, throwing changes away): red band, and Enter lands on 취소, not on the act.
      return (
        <div className={band.severe ? 'strip err anim' : 'strip anim'} role="alertdialog" aria-label={t('common.confirm')}>
          <div className="sl">
            <Icon name={band.severe ? 'alert' : 'warn'} className={band.severe ? 'er' : 'acc'} />
            <span className="tx">
              <b>{band.ok}</b> — {band.text}
            </span>
            <span className="sp" />
            <span className="bx">
              <button
                className="btn sm danger"
                autoFocus={!band.severe}
                onClick={() => void run(root, band.action, { confirmed: true, then: band.then })}
              >
                {band.ok}
              </button>
              <button className="btn sm ghost" autoFocus={band.severe} onClick={close}>
                {t('common.cancel')}
              </button>
            </span>
          </div>
          {band.action.kind === 'push-force' && <Lost tab={tab} a={band.action} />}
          <Cmd text={[band.action, ...(band.then ?? [])].map((a) => preview(a)).join('  →  ')} />
        </div>
      )
    case 'undo': {
      const u = tab.repo?.undo
      if (!u || u.off) return null
      return (
        <div className="strip anim" role="alertdialog" aria-label={t('band.undo.do')}>
          <div className="sl">
            <Icon name="undo" className="acc" />
            <span className="tx" title={u.reflog ? `${u.text} · reflog ${u.reflog}` : u.text}>
              <b>{t('band.undo.title', { what: u.label ?? '' })}</b>
            </span>
            <span className="sp" />
            <span className="bx">
              <button className="btn sm pri" autoFocus onClick={() => void undo(root)}>
                {t('band.undo.do')}
              </button>
              <button className="btn sm ghost" onClick={close}>
                {t('common.cancel')}
              </button>
            </span>
          </div>
          <Cmd text={(u.steps ?? []).join('  →  ')} />
        </div>
      )
    }
    case 'switch-dirty': {
      const stash: WriteAction = { kind: 'stash-push', message: t('band.switch.stashMessage', { branch: tab.refs?.head.branch ?? 'HEAD' }) }
      const go = [band.action, ...(band.then ?? [])].map((a) => preview(a)).join(' → ')
      return (
        <div className="strip anim" role="alertdialog" aria-label={t('band.switch.title')}>
          <Icon name="warn" className="acc" />
          <span>
            <b>{band.target}</b> {t('band.switch.text', { n: band.files })}
          </span>
          <span className="sp" />
          <span className="bx">
            <button className="btn sm pri" autoFocus onClick={() => void run(root, band.action, { confirmed: true, then: band.then })}>
              {t('band.switch.carry')}
            </button>
            <button className="btn sm" onClick={() => void run(root, stash, { then: [band.action, ...(band.then ?? [])] })}>
              {tx('band.switch.stash')}
            </button>
            <button className="btn sm ghost" onClick={close}>
              {t('common.cancel')}
            </button>
          </span>
          <Cmd text={`${go}   ·   ${preview(stash)} → ${go}`} />
        </div>
      )
    }
    case 'diverged': {
      const st = tab.status
      return (
        <div className="strip anim" role="alertdialog" aria-label={t('band.diverged.title')}>
          <Icon name="branch" className="acc" />
          <span>
            <b>{st?.head ?? 'HEAD'}</b> ↔ <b>{st?.upstream ?? t('common.remote')}</b> {t('band.diverged.text')}
            {st?.ahead || st?.behind ? ` · ↑${st?.ahead ?? 0} ↓${st?.behind ?? 0}` : ''}
          </span>
          <span className="sp" />
          <span className="bx">
            <button className="btn sm pri" autoFocus onClick={() => void run(root, { kind: 'pull', mode: 'merge' })}>
              {tx('band.diverged.merge')}
            </button>
            <button className="btn sm" onClick={() => void run(root, { kind: 'pull', mode: 'rebase' })}>
              {tx('band.diverged.rebase')}
            </button>
            <button className="btn sm ghost" onClick={close}>
              {t('common.cancel')}
            </button>
          </span>
          <Cmd text={`${preview({ kind: 'pull', mode: 'merge' })}   ·   ${preview({ kind: 'pull', mode: 'rebase' })}`} />
        </div>
      )
    }
    case 'stash':
    case 'stash-rename':
    case 'stash-branch':
    case 'stash-left':
      return <StashBand tab={tab} band={band} />
    case 'input':
      return <InputBand tab={tab} band={band} />
    case 'fail':
      return <FailBand tab={tab} band={band} />
  }
}

function InputBand({ tab, band }: { tab: Tab; band: Extract<BandT, { k: 'input' }> }) {
  const setBand = useStore((s) => s.setBand)
  const run = useStore((s) => s.run)
  const ref = useRef<HTMLInputElement>(null)
  const [v, setV] = useState(band.value)
  const [note, setNote] = useState('')
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [band.what])

  const name = v.trim()
  const action: WriteAction =
    band.what === 'branch'
      ? { kind: 'branch-create', name, start: band.start }
      : band.what === 'rename'
        ? { kind: 'branch-rename', from: band.from ?? '', to: name }
        : { kind: 'tag-create', name, hash: band.start ?? 'HEAD', ...(note.trim() ? { message: note.trim() } : {}) }
  const problem = name ? branchNameProblem(name) : null
  const exists = tab.refs?.refs.some((r) => r.kind === (band.what === 'tag' ? 'tag' : 'local') && r.name === name) && name !== band.from
  const can = !!name && !problem && !exists && name !== band.from
  const label = band.what === 'branch' ? t('band.input.branch') : band.what === 'rename' ? t('band.input.rename', { name: band.from ?? '' }) : t('band.input.tag')
  const where = band.what !== 'rename' && band.start ? t('band.input.start', { at: band.start.length === 40 ? band.start.slice(0, 7) : band.start }) : ''
  const go = () => can && void run(tab.root, action)
  const fallback =
    band.what === 'branch' ? ['switch', '-c', `<${t('common.name')}>`, ...(band.start ? [band.start] : [])] : band.what === 'tag' ? ['tag', `<${t('common.name')}>`, ...(band.start ? [band.start] : [])] : ['branch', '-m', band.from ?? '', t('band.input.newName')]

  return (
    <form
      className="strip neu anim"
      onSubmit={(e) => {
        e.preventDefault()
        go()
      }}
    >
      <Icon name={band.what === 'tag' ? 'tag' : 'branch'} />
      <label className="inl">
        <span>
          {label}
          {where}
        </span>
        <input
          ref={ref}
          className="in"
          value={v}
          spellCheck={false}
          placeholder={band.what === 'tag' ? 'v1.0.0' : t('band.input.example')}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setBand(tab.root, undefined)}
          aria-invalid={!!problem || !!exists}
        />
      </label>
      {band.what === 'tag' && (
        <input
          className="in note"
          value={note}
          placeholder={t('band.input.tagMessage')}
          aria-label={t('band.input.tagMessage')}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setBand(tab.root, undefined)}
        />
      )}
      {(problem || exists) && <span className="er">{problem ?? t(band.what === 'tag' ? 'band.input.tagExists' : 'band.input.exists')}</span>}
      <span className="sp" />
      <span className="bx">
        <button className="btn sm pri" type="submit" disabled={!can}>
          {t(band.what === 'branch' ? 'band.input.createGo' : band.what === 'rename' ? 'band.input.renameGo' : 'band.input.tagGo')}
        </button>
        <button className="btn sm ghost" type="button" onClick={() => setBand(tab.root, undefined)}>
          {t('common.cancel')}
        </button>
      </span>
      <Cmd text={preview(can ? action : null, fallback)} />
    </form>
  )
}

function FailBand({ tab, band }: { tab: Tab; band: Extract<BandT, { k: 'fail' }> }) {
  const setBand = useStore((s) => s.setBand)
  const run = useStore((s) => s.run)
  const rules = useStore((s) => s.settings.repos?.[tab.root])
  const r = band.result
  const f = r.failure ?? { kind: 'other' as const, title: t('fail.other') }
  const root = tab.root
  const a = band.action
  const close = () => setBand(root, undefined)
  const terminal = (
    <button className="btn sm pri" onClick={() => void window.tail.openTerminal(root)}>
      <Icon name="terminal" small />
      {t('band.openTerminal')}
    </button>
  )
  const retry = a ? (
    <button className="btn sm" onClick={() => void run(root, a, { confirmed: true })}>
      {t('band.fail.retry')}
    </button>
  ) : null

  // Push rejected (M5): someone else pushed → pull, then push · I rebased and the remote still has
  // the old commits → force push with lease or cancel (pull would merge the old commits back in).
  const gap = useGap(tab, f.kind === 'behind' && a?.kind === 'push' ? a : null)
  // 계정 (12-14): an HTTPS github.com remote is fixed by 「GitHub 로그인」 (gh becomes git's helper);
  // an SSH remote needs a key, so it keeps 「터미널」. Told apart by the remote's URL.
  const viaLogin = useLoginFixes(tab, f.kind === 'auth' ? remoteOfAction(a, tab) : null)
  const way = f.kind === 'behind' ? pushWay(gap, needsFetch(r.stderr) && !band.fetched) : null
  let title = f.title
  // What is seen of the title: `core` whole at any width, `rest` as far as it fits.
  let core = f.title
  let rest = ''
  let buttons: ReactNode = null
  switch (f.kind) {
    case 'behind': {
      // A branch that is not checked out (우클릭 › 올리기): pull and push that one, not the current.
      const other = a?.kind === 'push' && a.branch !== tab.refs?.head.branch ? a : null
      const push = other ?? pushAction(tab)
      const pull: WriteAction = other ? { kind: 'pull-into', remote: other.remote, from: other.branch, branch: other.branch } : { kind: 'pull', mode: 'ff-only' }
      const force: WriteAction | null = a?.kind === 'push' ? { kind: 'push-force', remote: a.remote, branch: a.branch } : null
      if (gap && way && way !== 'fetch') {
        const p = gapParts(gap, way)
        title = t('band.fail.rejected', { why: gapWords(gap, way) })
        core = t('band.fail.rejected', { why: p.core })
        rest = p.rest
      }
      buttons = (
        <>
          {way === 'fetch' && a?.kind === 'push' && (
            <button className="btn sm pri" onClick={() => void run(root, { kind: 'fetch' }).then(() => setBand(root, { ...band, fetched: true }))}>
              {tx('toolbar.fetch')}
            </button>
          )}
          {(way === 'pull' || way === 'none') && push && (
            <button className="btn sm pri" onClick={() => void run(root, pull, { then: [push] })}>
              {tx('band.fail.pullPush')}
            </button>
          )}
          {way === 'force' && force && !blockedBy(force, rules) && (
            <button className="btn sm pri" title="--force-with-lease" onClick={() => void run(root, force)}>
              {tx('band.fail.forcePush')}
            </button>
          )}
          {way === 'terminal' && (
            <button className="btn sm pri" onClick={() => void window.tail.openTerminal(root)}>
              <Icon name="terminal" small />
              {t('common.terminal')}
            </button>
          )}
          {(way === 'force' || way === 'terminal') && (
            <button className="btn sm ghost" onClick={close}>
              {t('common.cancel')}
            </button>
          )}
        </>
      )
      break
    }
    case 'auth':
      buttons = viaLogin ? (
        <>
          <button className="btn sm pri" title="gh auth login --web · gh auth setup-git" onClick={loginInSettings}>
            <Icon name="user" small />
            {t('account.login')}
          </button>
          <button
            className="btn sm ghost"
            aria-label={t('common.more')}
            aria-haspopup="menu"
            title={t('common.terminal')}
            onClick={() => void window.tail.popupMenu([{ id: 'terminal', label: t('band.openTerminal') }]).then((id) => id && void window.tail.openTerminal(root))}
          >
            <Icon name="more" small />
          </button>
        </>
      ) : (
        terminal
      )
      break
    case 'identity':
      buttons = (
        <button className="btn sm pri" onClick={() => useStore.getState().toggleSettings(true, 'account')}>
          <Icon name="user" small />
          {t('band.fail.identity')}
        </button>
      )
      break
    case 'ssh-host':
    case 'unseen':
    case 'sign':
    case 'timeout':
      buttons = terminal
      break
    case 'not-merged':
      if (a?.kind === 'branch-delete')
        buttons = (
          <button className="btn sm danger" onClick={() => void run(root, { ...a, force: true })}>
            {t('band.fail.forceDelete')}
          </button>
        )
      break
    case 'dirty':
      if (a)
        buttons = (
        <button className="btn sm pri" onClick={() => void run(root, { kind: 'stash-push', message: t('band.fail.stashMessage', { app: APP_NAME, what: commandFor(a).label }) }, { then: [underStash(a)] })}>
          {tx('band.fail.stashRetry')}
        </button>
      )
      break
    case 'network':
    case 'locked':
      buttons = retry
      break
    case 'conflict':
    case 'hook':
      buttons = (
        <button className="btn sm" onClick={() => void window.tail.openTerminal(root)}>
          <Icon name="terminal" small />
          {t('common.openTerminal')}
        </button>
      )
      break
  }

  const icon = f.kind === 'auth' || f.kind === 'ssh-host' ? 'key' : f.kind === 'identity' ? 'user' : f.kind === 'blocked' || f.kind === 'protected' ? 'lock' : 'alert'
  const out = (r.stderr || r.stdout).replace(/\nTail: (canceled|timeout)\s*$/, '').trim()
  // First line never wraps: the title and git's line shrink (…) so the buttons stay on it. A push rejection is the
  // exception (`.keep`): its title is what decides the button, so when both don't fit the buttons take the next line.
  const keep = f.kind === 'behind'
  return (
    <div className={f.kind === 'canceled' ? 'strip neu anim' : 'strip err anim'} role="alert">
      <div className={keep ? 'sl keep' : 'sl'}>
        {f.kind === 'canceled' ? <Icon name={icon} /> : <BandArt scene="conflict" />}
        <Icon name={icon} className="er" />
        <b className="tt" title={[f.hint ? `${title} — ${f.hint}` : title, keep && r.line].filter(Boolean).join('\n')}>
          {keep ? <span className="core">{core}</span> : title}
          {rest && <span className="rest">{rest}</span>}
        </b>
        {r.line && !keep && f.kind !== 'canceled' && (
          <span className="mono kl" title={r.line}>
            {r.line}
          </span>
        )}
        <span className="sp" />
        <span className="bx">
          {buttons}
          {f.kind === 'blocked' && (
            <button className="btn sm" onClick={() => useStore.getState().toggleSettings(true, 'repo')}>
              {t('band.fail.repoSettings')}
            </button>
          )}
          {out && (
            <button className="btn sm ghost" onClick={() => setBand(root, { ...band, open: !band.open })} aria-expanded={!!band.open}>
              {band.open ? t('common.collapse') : t('band.fail.output')}
            </button>
          )}
          <button className="ib" onClick={close} aria-label={t('common.close')} title={t('common.closeEsc')}>
            <Icon name="x" small />
          </button>
        </span>
      </div>
      {r.args.length > 0 && (
        <Cmd text={`${f.kind === 'blocked' ? `${t('common.notRun')} · ` : ''}${preview(null, r.args.map(shownArg))}  ·  ${t('band.fail.exit', { code: r.code ?? '—' })}`} />
      )}
      {band.open && out && <pre className="errout">{out}</pre>}
    </div>
  )
}

/** What was stopped is tried again after stashing the changes in its way: a stash it was about is one further down now. */
function underStash(a: WriteAction): WriteAction {
  return a.kind === 'stash-pop' || a.kind === 'stash-apply' ? { ...a, ref: pushedDown(a.ref) } : a
}

/** The remote an auth failure was about: the push's remote, else the upstream's, else origin. */
function remoteOfAction(a: WriteAction | undefined, tab: Tab): string {
  if (a && 'remote' in a && typeof a.remote === 'string' && a.remote) return a.remote
  return tab.status?.upstream?.split('/')[0] || 'origin'
}

/** Is 「GitHub 로그인」 the way out for this remote? (null = not asked / not yet known) */
function useLoginFixes(tab: Tab, remote: string | null): boolean | null {
  const [v, setV] = useState<boolean | null>(null)
  useEffect(() => {
    if (!remote) {
      setV(null)
      return
    }
    let live = true
    void window.tail.remoteUrl(tab.root, remote).then((url) => live && setV(loginFixes(url ?? undefined)))
    return () => {
      live = false
    }
  }, [tab.root, remote])
  return v
}

/** Old commits or someone else's? Asked again whenever the refs change (after a fetch). */
/** What a force push takes off the remote: each commit goes out like a star. */
function Lost({ tab, a }: { tab: Tab; a: Extract<WriteAction, { kind: 'push-force' }> }) {
  const gap = useGap(tab, a)
  const n = gap?.lostCount ?? 0
  if (!gap?.lost || !n) return null
  return (
    <ul className="lost" aria-label={t('band.lost', { n })}>
      <li className="lost-lh">{t('band.lost', { n })}</li>
      {gap.lost.map((c) => (
        <li key={c.hash} title={c.hash.slice(0, 7)}>
          <i aria-hidden="true" />
          <span className="lost-ls">{c.subject}</span>
          <span className="lost-lb">{c.author}</span>
        </li>
      ))}
      {n > gap.lost.length && <li className="lost-lb">+{n - gap.lost.length}</li>}
    </ul>
  )
}

function useGap(tab: Tab, a: { remote: string; branch: string } | null): PushGap | null {
  const [g, setG] = useState<PushGap | null>(null)
  const key = a ? `${a.remote}/${a.branch}` : ''
  useEffect(() => {
    if (!a) {
      setG(null)
      return
    }
    let live = true
    void window.tail.pushGap(tab.root, a.remote, a.branch).then((x) => live && setG(x))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.root, key, tab.gen])
  return g
}
