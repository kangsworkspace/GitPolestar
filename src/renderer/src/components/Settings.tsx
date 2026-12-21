import { useEffect, useRef, useState, type ReactNode } from 'react'
import { shortHome } from '@shared/home'
import { t, type Lang } from '@shared/i18n'
import { FETCH_CHOICES, parseProtect } from '@shared/rules'
import { selectThemeId, useStore } from '../store'
import { resolveLook, themeName, themeNote, THEMES, type Theme } from '../theme'
import { Icon, type IconName } from './Icon'
import { Motion } from './Motion'
import { AccountSection } from './Account'
import { UpdateSettings } from './Update'
import { motions } from '@shared/motion'
import type { Probe } from '@shared/types'
import { term, tx } from './Term'

/**
 * 「설정」 (⌘,): a sheet over the window. Sections are a list: 테마 · 움직임 (M4c — 별자리 움직임
 * 켜기 / 줄이기 / 맥 설정 따라, and every motion to look at) · 저장소 (M4b — push 금지 · 강제 push 금지 ·
 * 보호 브랜치 · 자동 fetch, per repository, saved in the app's settings file) · 일반 · 계정 (12-14 — GitHub
 * through gh · git name · email).
 */
interface Section {
  id: string
  name: string
  icon: IconName
  body: () => ReactNode
}

/** undefined = the Mac's language */
const LANGS: (Lang | undefined)[] = [undefined, 'ko', 'en']

const minutes = (m: number): string => (m ? t('settings.minutes', { n: m }) : t('common.off'))

const sections = (): Section[] => [
  { id: 'theme', name: t('theme.title'), icon: 'eye', body: () => <ThemeSection /> },
  { id: 'motion', name: t('settings.motion'), icon: 'sparkle', body: () => <MotionSection /> },
  { id: 'repo', name: t('common.repo'), icon: 'lock', body: () => <RepoSection /> },
  { id: 'general', name: t('settings.general'), icon: 'sliders', body: () => <GeneralSection /> },
  { id: 'account', name: t('account.title'), icon: 'user', body: () => <AccountSection /> }
]

/** 설정 › 일반 (M5): which git · 앱 기본 자동 fetch · 편집기. Empty fields = the app finds them. */
function GeneralSection() {
  const s = useStore((x) => x.settings)
  const active = useStore((x) => x.active)
  const [git, setGit] = useState(s.gitPath ?? '')
  const [editor, setEditor] = useState(s.editor ?? '')
  const [probe, setProbe] = useState<Probe | null>(null)
  const ask = () => void window.tail.probe(active ?? undefined).then(setProbe)
  useEffect(ask, [active])
  const save = (patch: Partial<typeof s>) => {
    useStore.setState((x) => ({ settings: { ...x.settings, ...patch } }))
    void window.tail.setSettings(patch).then(ask)
  }
  const fetch = s.autoFetchMinutes
  return (
    <div className="rscard" aria-label={t('settings.general')}>
      <div className="rsblk" role="radiogroup" aria-label={t('settings.language')}>
        <span className="rsl">{t('settings.language')}</span>
        <span className="rsseg">
          {LANGS.map((l) => (
            <button key={l ?? 'mac'} role="radio" aria-checked={s.lang === l} className={s.lang === l ? 'seg on' : 'seg'} onClick={() => save({ lang: l })}>
              {t(`settings.language.${l ?? 'mac'}`)}
            </button>
          ))}
        </span>
      </div>
      <label className="rsblk">
        <span className="rsl">git</span>
        <input
          className="in"
          value={git}
          spellCheck={false}
          placeholder="git"
          aria-label={t('settings.general.git')}
          onChange={(e) => setGit(e.target.value)}
          onBlur={() => git.trim() !== (s.gitPath ?? '') && save({ gitPath: git.trim() || undefined })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        {probe && (
          <span className={probe.git.version ? 'rsnote mono' : 'rsnote er'} data-testid="git-version">
            {probe.git.version ?? t('settings.general.gitMissing', { bin: probe.git.bin })}
          </span>
        )}
      </label>
      <div className="rsblk" role="radiogroup" aria-label={t('settings.general.fetch.aria')}>
        <span className="rsl" title={t('settings.general.fetch.tip')}>{tx('settings.autoFetch')}</span>
        <span className="rsseg">
          {FETCH_CHOICES.map((m) => (
            <button key={m} role="radio" aria-checked={fetch === m} className={fetch === m ? 'seg on' : 'seg'} onClick={() => save({ autoFetchMinutes: m })}>
              {minutes(m)}
            </button>
          ))}
        </span>
      </div>
      <label className="rsblk">
        <span className="rsl" title={t('settings.general.editor.tip')}>{t('settings.general.editor')}</span>
        <input
          className="in"
          value={editor}
          spellCheck={false}
          placeholder={probe && !s.editor ? probe.editor.name : 'code'}
          aria-label={t('settings.general.editor.aria')}
          onChange={(e) => setEditor(e.target.value)}
          onBlur={() => editor.trim() !== (s.editor ?? '') && save({ editor: editor.trim() || undefined })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <div className="rsblk">
        <label className="rsck">
          <input type="checkbox" checked={s.replay !== false} onChange={(e) => save({ replay: e.target.checked })} />
          <span>
            <b>{t('settings.replay')}</b>
          </span>
        </label>
      </div>
      <UpdateSettings />
    </div>
  )
}

export function SettingsSheet() {
  const close = useStore((s) => s.toggleSettings)
  const first = useStore((s) => s.settingsSection)
  const [at, setAt] = useState(first ?? 'theme')
  const ref = useRef<HTMLElement>(null)
  const list = sections()
  const section = list.find((s) => s.id === at) ?? list[0]

  useEffect(() => {
    ref.current?.focus()
    // Capture: Esc closes the sheet and nothing under it (band, diff, 기록).
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close(false)
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [close])

  return (
    <div className="setbg" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <section className="sets" role="dialog" aria-modal="true" aria-label={t('settings.title')} tabIndex={-1} ref={ref}>
        <nav className="setnav" aria-label={t('settings.nav')}>
          <b className="setttl">{t('settings.title')}</b>
          {list.map((s) => (
            <button key={s.id} className="setitem" aria-current={s.id === at ? 'page' : undefined} onClick={() => setAt(s.id)}>
              <Icon name={s.icon} small />
              {s.name}
            </button>
          ))}
        </nav>
        <div className="setmain">
          <header className="seth">
            <b>{section.name}</b>
            <span className="sp" />
            <button className="ib" aria-label={t('settings.close')} title={t('common.closeEsc')} onClick={() => close(false)}>
              <Icon name="x" small />
            </button>
          </header>
          <div className="setbody">{section.body()}</div>
        </div>
      </section>
    </div>
  )
}

/** 설정 › 저장소: rules of one open repository. Nothing is written into the repository. */
function RepoSection() {
  const tabs = useStore((s) => s.tabs)
  const active = useStore((s) => s.active)
  const repos = useStore((s) => s.settings.repos)
  const appFetch = useStore((s) => s.settings.autoFetchMinutes)
  const setRules = useStore((s) => s.setRepoRules)
  const [root, setRoot] = useState(active ?? tabs[0]?.root ?? '')
  const rules = repos?.[root] ?? {}
  const [protect, setProtect] = useState((rules.protect ?? []).join('\n'))
  useEffect(() => setProtect((repos?.[root]?.protect ?? []).join('\n')), [root, repos])
  if (!tabs.length) return null
  const name = tabs.find((t) => t.root === root)?.name ?? root
  const noPush = rules.push === false
  const fetch = rules.autoFetch
  const saveProtect = () => {
    const list = parseProtect(protect)
    setRules(root, { protect: list.length ? list : undefined })
  }
  return (
    <>
      {tabs.length > 1 && (
        <label className="rsrow">
          <span className="rsl">{t('common.repo')}</span>
          <select className="in rssel" value={root} onChange={(e) => setRoot(e.target.value)} aria-label={t('settings.repo.pick')}>
            {tabs.map((t) => (
              <option key={t.root} value={t.root}>
                {t.name} — {shortHome(t.root)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="rscard" aria-label={t('settings.repo.rules', { name })}>
        <b className="rsname" title={shortHome(root)}>
          {name}
        </b>
        <label className="rsck">
          <input type="checkbox" checked={noPush} onChange={(e) => setRules(root, { push: e.target.checked ? false : undefined })} />
          <span title={t('settings.repo.noPush.tip')}>
            <b>{tx('settings.repo.noPush')}</b>
          </span>
        </label>
        <label className="rsck" data-off={noPush || undefined}>
          <input
            type="checkbox"
            checked={noPush || rules.forcePush === false}
            disabled={noPush}
            onChange={(e) => setRules(root, { forcePush: e.target.checked ? false : undefined })}
          />
          <span title="--force-with-lease">
            <b>{tx('settings.repo.noForce')}</b>
          </span>
        </label>
        <div className="rsblk">
          <label className="rsl" htmlFor="rs-protect" title={t('settings.repo.protect.tip')}>
            {t('settings.repo.protect')}
          </label>
          <textarea
            id="rs-protect"
            className="in rsta"
            rows={3}
            value={protect}
            placeholder={'main\nrelease/*'}
            onChange={(e) => setProtect(e.target.value)}
            onBlur={saveProtect}
          />
        </div>
        <div className="rsblk" role="radiogroup" aria-label={t('settings.autoFetch')}>
          <span className="rsl">{tx('settings.autoFetch')}</span>
          <span className="rsseg">
            <button role="radio" aria-checked={fetch === undefined} className={fetch === undefined ? 'seg on' : 'seg'} onClick={() => setRules(root, { autoFetch: undefined })}>
              {t('settings.repo.fetchDefault', { what: minutes(appFetch) })}
            </button>
            {FETCH_CHOICES.map((m) => (
              <button key={m} role="radio" aria-checked={fetch === m} className={fetch === m ? 'seg on' : 'seg'} onClick={() => setRules(root, { autoFetch: m })}>
                {minutes(m)}
              </button>
            ))}
          </span>
        </div>
      </div>
    </>
  )
}

/** 설정 › 움직임 (M4c). Unset = the Mac's 「동작 줄이기」 decides; the two buttons override it. */
function MotionSection() {
  const motion = useStore((s) => s.settings.motion)
  const setMotion = useStore((s) => s.setMotion)
  const [replay, setReplay] = useState<Record<string, number>>({})
  const choices: { v: 'on' | 'reduce' | undefined; label: string }[] = [
    { v: undefined, label: t('settings.followMac') },
    { v: 'on', label: t('settings.motion.on') },
    { v: 'reduce', label: t('settings.motion.reduce') }
  ]
  return (
    <>
      <div className="rsblk" role="radiogroup" aria-label={t('settings.motion')}>
        <span className="rsl">{t('settings.motion')}</span>
        <span className="rsseg">
          {choices.map((c) => (
            <button key={c.label} role="radio" aria-checked={motion === c.v} className={motion === c.v ? 'seg on' : 'seg'} onClick={() => setMotion(c.v)}>
              {c.label}
            </button>
          ))}
        </span>
      </div>
      <div className="mvgrid" aria-label={t('settings.motion.list')}>
        {motions().map((m) => (
          <button key={m.kind} className="mvc" title={m.words} onClick={() => setReplay((r) => ({ ...r, [m.kind]: (r[m.kind] ?? 0) + 1 }))}>
            <Motion key={replay[m.kind] ?? 0} kind={m.kind} />
            <span className="mvt">
              <b>{term(m.git)}</b>
            </span>
          </button>
        ))}
      </div>
    </>
  )
}

function ThemeSection() {
  const themeId = useStore(selectThemeId)
  const follow = useStore((s) => !!s.settings.themeFollowSystem)
  const setTheme = useStore((s) => s.setTheme)
  const setFollow = useStore((s) => s.setFollowSystem)

  return (
    <>
      <div className="thgrid" role="radiogroup" aria-label={t('theme.title')}>
        {THEMES.map((x) => (
          <ThemeCard key={x.id} theme={x} on={!follow && x.id === themeId} auto={follow && x.id === themeId} pick={() => setTheme(x.id)} />
        ))}
      </div>
      <label className="thsys" data-on={follow}>
        <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
        <span className="thsys-t" title={t('settings.theme.follow.tip')}>
          <b>{t('settings.followMac')}</b>
        </span>
      </label>
    </>
  )
}

/** A small picture of the theme in its own colours: chrome · panel · list with lanes · one row selected. */
function ThemeCard({ theme, on, auto, pick }: { theme: Theme; on: boolean; auto: boolean; pick: () => void }) {
  const c = theme.c
  const lanes = theme.L.slice(0, 4)
  // The opaque dot colour under the list (look.dotBg).
  const under = resolveLook(theme).dotBg
  return (
    <button className="thc" role="radio" aria-checked={on} data-auto={auto || undefined} onClick={pick} title={themeNote(theme.id)}>
      <span className="thp" style={{ background: under, borderColor: c.line }} aria-hidden="true">
        <span className="thp-top" style={{ background: c.chrome, borderColor: c.line }}>
          <i style={{ background: c.acc }} />
        </span>
        <span className="thp-side" style={{ background: c.p1, borderColor: c.line }}>
          <i style={{ background: c.mute }} />
          <i style={{ background: c.mute }} />
          <i style={{ background: c.mute }} />
        </span>
        <span className="thp-list" style={{ background: c.bg }}>
          {lanes.map((l, i) => (
            <span key={l + i} className="thp-row" style={i === 1 ? { background: c.p3 } : undefined}>
              <i className="thp-dot" style={{ background: l }} />
              <i className="thp-txt" style={{ background: i === 1 ? c.ink : c.ink2 }} />
            </span>
          ))}
        </span>
      </span>
      <span className="thn">
        <b>{themeName(theme.id)}</b>
        <span className="thlanes" aria-hidden="true">
          {theme.L.slice(0, 6).map((l, i) => (
            <i key={l + i} style={{ background: l }} />
          ))}
        </span>
        {on && <Icon name="check" small className="thok" />}
        {auto && <span className="thauto">{t('settings.theme.auto')}</span>}
      </span>
    </button>
  )
}
