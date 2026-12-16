import { useEffect, useState } from 'react'
import { shownArg } from '@shared/commands'
import { formatCommand } from '@shared/gitParse'
import { APP_NAME } from '@shared/brand'
import { prStatus, zoomPercent } from '@shared/frame'
import { shortHome } from '@shared/home'
import { t } from '@shared/i18n'
import { DARK_THEME_ID, getTheme, LIGHT_THEME_ID, resolveLook } from '../theme'
import { usePr } from '../pr'
import { canPublish, publishLabel, startPublish } from '../publish'
import { loginInSettings, useAccount } from '../account'
import { useShortcuts } from './Shortcuts'
import { selectThemeId, useStore, type Tab } from '../store'
import { Icon } from './Icon'

/** A write stays on the command line this long even if reads (the reload) come after it. */
const WRITE_STICKY_MS = 15_000

/**
 * Bottom line: what the hovered button would run; else the running write; else the last write
 * (for a while — its reload's reads come right after it); else empty. Reads are in 기록.
 */
export function CommandLine({ tab }: { tab: Tab | null }) {
  const preview = useStore((s) => s.preview)
  const label = useStore((s) => s.previewLabel)
  const historyOpen = useStore((s) => s.historyOpen)
  const toggleHistory = useStore((s) => s.toggleHistory)
  const commands = useStore((s) => s.commands)
  const mine = tab ? commands.filter((c) => c.repo === tab.root) : commands
  const write = mine.find((c) => c.write)
  const recentWrite = write && (write.running || Date.now() - (write.startedAt + write.ms) < WRITE_STICKY_MS) ? write : undefined
  // Re-render when the write's sticky time runs out, so the hint comes back by itself.
  const [, tick] = useState(0)
  const left = write && !write.running ? write.startedAt + write.ms + WRITE_STICKY_MS - Date.now() : 0
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => tick((n) => n + 1), left + 50)
    return () => clearTimeout(t)
  }, [left > 0, write?.id])
  // Reads (graph, status) are not news: after a while only the hint stays. They are in 기록.
  const last = recentWrite
  const queued = tab?.repo?.waiting ?? 0
  const prompt = resolveLook(getTheme(useStore(selectThemeId))).prompt
  const hist = tab ? (
    <button
      className={historyOpen ? 'hbt on' : 'hbt'}
      title={t('history.button')}
      aria-label={t('history.title')}
      aria-pressed={historyOpen}
      onClick={() => toggleHistory()}
    >
      <Icon name="clock" small />
    </button>
  ) : null

  if (preview) {
    return (
      <div className="cmdl" aria-live="polite">
        <span className="pr">{prompt}</span>
        <span className="cs" title={label ?? undefined}>{preview}</span>
        {hist}
      </div>
    )
  }
  if (!last) {
    return (
      <div className="cmdl idle">
        {hist}
      </div>
    )
  }
  if (last.blocked) {
    return (
      <div className="cmdl" aria-live="polite">
        <span className="x">{t('common.notRun')}</span>
        <span className="cs">{formatCommand(last.args, last.tool)}</span>
        <span className="rt">{last.blocked}</span>
        {hist}
      </div>
    )
  }
  if (last.running) {
    return (
      <div className="cmdl" aria-live="polite">
        <span className="pr">{prompt}</span>
        <span className="cs">{formatCommand(last.args, last.tool)}</span>
        <span className="rt">
          <i className="busy" /> {t('common.running')}
          {queued ? ` · ${t('band.waiting', { n: queued })}` : ''}
        </span>
        {hist}
      </div>
    )
  }
  const ok = last.code === 0
  return (
    <div className="cmdl" aria-live="polite" title={last.stderr ?? ''}>
      <span className="pr">{prompt}</span>
      <span className="cs">{formatCommand(last.args.map(shownArg), last.tool)}</span>
      <span className="rt">
        <span className={ok ? 'ok' : 'x'}>
          {ok ? '✓' : '✕'} {last.code ?? t('common.stopped')}
        </span>{' '}
        · {last.ms < 1000 ? `${last.ms}ms` : t('common.seconds', { n: (last.ms / 1000).toFixed(1) })}
      </span>
      {hist}
    </div>
  )
}

/**
 * 아래 상태 막대 — always visible, thin (결정 2026-12-15). Data and icons only:
 *   왼쪽  PR 상태 · 브랜치 ↑a ↓b · (문제 있을 때만) 자동 fetch 멈춤 · 읽기 오류
 *   오른쪽 단축키 · 확대 % · 테마 · 버전
 * The 새 탭 screen keeps only 확대 · 버전.
 */
export function StatusBar({ tab }: { tab: Tab | null }) {
  const zoom = useStore((s) => s.settings.zoom)
  const themeId = useStore(selectThemeId)
  const version = useVersion()
  const s = useStore.getState
  const pr = usePr((x) => (tab ? x.repos[tab.root] : undefined))
  const stop = tab?.repo?.autoFetchError
  const err = tab?.error
  const st = tab?.status
  const head = tab?.refs?.head
  const prs = prStatus(pr?.state, pr?.prs.length ?? 0)
  // No remote: there can be no PR. The same button as in Push's place.
  const publish = !!tab && canPublish(tab) && !head?.detached
  useAccount((x) => x.auth?.kind)
  const up = publishLabel()
  const dark = getTheme(themeId).mode === 'dark'
  const openPr = () => {
    if (!tab || !prs) return
    if (prs.act === 'login') return loginInSettings()
    // 사이드바 PR 칸: unfold it and bring it into view.
    if ((s().settings.collapsed ?? []).includes('pr')) s().toggleGroup('pr')
    requestAnimationFrame(() => document.querySelector('section.sg[data-group="pr"]')?.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <footer className="stbar" aria-label={t('status.title')}>
      {tab && publish && (
        <button className="sbi" title={up} onClick={() => startPublish(tab.root)}>
          <Icon name="cloud" small />
          {up}
        </button>
      )}
      {tab && prs && !publish && (
        <button className="sbi" title={prs.act === 'pr' ? t('toolbar.pr') : prs.text} onClick={openPr}>
          <Icon name="pr" small />
          {prs.text}
        </button>
      )}
      {tab && head && (
        <span className="sbt mono" title={st?.upstream ?? undefined}>
          <Icon name="branch" small />
          {head.detached ? (head.hash ?? '').slice(0, 7) : head.branch}
          {st?.upstream && (
            <span className="sbab">
              ↑{st.ahead ?? 0} ↓{st.behind ?? 0}
            </span>
          )}
        </span>
      )}
      {stop && (
        <span className="er" title={t('status.fetchStoppedTip', { why: shortHome(stop) })}>
          {t('status.fetchStopped')}
        </span>
      )}
      {err && (
        <span className="er" title={shortHome(err)}>
          {shortHome(err.split('\n')[0])}
        </span>
      )}
      <span className="sp" />
      {tab && (
        <button className="sbi" aria-label={t('shortcuts.title')} title={t('shortcuts.title')} onClick={() => useShortcuts.getState().toggle(true)}>
          <Icon name="keyboard" small />
        </button>
      )}
      <button className="sbi mono" aria-label={t('status.zoom')} title={t('status.zoomTip')} onClick={() => s().zoom(0)}>
        <Icon name="zoom" small />
        {zoomPercent(zoom)}
      </button>
      {tab && (
        <button
          className="sbi"
          aria-label={t('theme.title')}
          title={dark ? t('status.toLight') : t('status.toDark')}
          onClick={() => s().setTheme(dark ? LIGHT_THEME_ID : DARK_THEME_ID)}
        >
          <Icon name="contrast" small />
        </button>
      )}
      <button className="sbi mono sbv" aria-label={t('status.version')} title={t('status.about', { app: APP_NAME })} onClick={() => window.tail.about()}>
        {version}
      </button>
    </footer>
  )
}

let versionCache = ''
function useVersion(): string {
  const [v, setV] = useState(versionCache)
  useEffect(() => {
    if (versionCache) return
    void window.tail.appVersion().then((x) => {
      versionCache = x
      setV(x)
    })
  }, [])
  return v
}
