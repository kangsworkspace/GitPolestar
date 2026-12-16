import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { t } from '@shared/i18n'
import type { BranchRef } from '@shared/types'
import { colorVar } from '../graph/render'
import { parseTrack } from '../format'
import { branchMenu, stashMenu, switchToRef } from '../menus'
import { useStore, type Tab } from '../store'
import { Icon, type IconName } from './Icon'
import { ghNotice, type PullRequest } from '@shared/pr'
import { loginInSettings } from '../account'
import { usePr } from '../pr'
import { ClashMark } from './Motion'
import { useClashMap } from '../predict'
import { clashTitle } from '@shared/predict'

/** Group → the icon each item gets (local items get their lane colour dot instead). */
const GROUPS: { kind: 'local' | 'remote' | 'tag'; icon: IconName | null }[] = [
  { kind: 'local', icon: null },
  { kind: 'remote', icon: 'cloud' },
  { kind: 'tag', icon: 'tag' }
]

export function Sidebar({ tab, laneCount }: { tab: Tab; laneCount: number }) {
  const reveal = useStore((s) => s.reveal)
  const setFocus = useStore((s) => s.setFocus)
  const collapsed = useStore((s) => s.settings.collapsed) ?? []
  const toggleGroup = useStore((s) => s.toggleGroup)
  const fold = (key: string, label: ReactNode, n?: number) => {
    const shut = collapsed.includes(key)
    return (
      <h3 className="sgh">
        <button className="sgb" aria-expanded={!shut} onClick={() => toggleGroup(key)} title={shut ? t('sidebar.expand') : t('sidebar.collapse')}>
          <Icon name={shut ? 'chevron-right' : 'chevron-down'} small />
          {label}
          {n !== undefined && <span className="n">{n}</span>}
        </button>
      </h3>
    )
  }
  const open = (key: string) => !collapsed.includes(key)
  const [q, setQ] = useState('')
  const [miss, setMiss] = useState<string | null>(null)
  const refs = tab.refs?.refs ?? []
  const clashes = useClashMap(tab.root)
  const stashes = tab.refs?.stashes ?? []
  const remotes = tab.refs?.remotes ?? []
  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase()
    return k ? refs.filter((r) => r.name.toLowerCase().includes(k)) : refs
  }, [refs, q])

  const go = async (r: BranchRef) => {
    setMiss(null)
    const found = await reveal(tab.root, r.target)
    if (!found) setMiss(r.full)
  }

  return (
    <nav className="sb" aria-label={t('sidebar.title')}>
      <label className="sflt">
        <Icon name="search" small />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('sidebar.filter')} aria-label={t('sidebar.filter.aria')} />
      </label>
      {GROUPS.map((g) => {
        const items = filtered.filter((r) => r.kind === g.kind)
        if (!items.length && g.kind !== 'local') return null
        return (
          <section className="sg" key={g.kind}>
            {fold(g.kind, g.kind === 'remote' && remotes.length === 1 ? `${t('sidebar.remote')} · ${remotes[0]}` : t(`sidebar.${g.kind}`), items.length)}
            {open(g.kind) && items.map((r) => {
              const idx = tab.index.get(r.target)
              const row = idx === undefined ? undefined : tab.rows[idx]
              const style = { '--c': row ? colorVar(row.color, laneCount) : 'transparent' } as CSSProperties
              const cur = r.kind === 'local' && tab.refs?.head.branch === r.name
              const tr = parseTrack(r.track)
              return (
                <button
                  key={r.full}
                  className={['si', cur && 'cur', miss === r.full && 'miss'].filter(Boolean).join(' ')}
                  onClick={() => void go(r)}
                  onDoubleClick={() => (r.kind === 'local' || r.kind === 'remote') && switchToRef(tab, r)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    branchMenu(tab, { kind: r.kind, name: r.name, target: r.target })
                  }}
                  onMouseEnter={() => setFocus(tab.root, r.target)}
                  onMouseLeave={() => setFocus(tab.root, null)}
                  title={miss === r.full ? t('sidebar.notLoaded') : `${r.full}${r.kind !== 'tag' && !cur ? t('sidebar.switchTip') : ''}`}
                >
                  {g.icon ? <Icon name={g.icon} small /> : <i className="lc" style={style} />}
                  <span className="nm">{g.kind === 'remote' && remotes.length === 1 ? r.name.replace(`${remotes[0]}/`, '') : r.name}</span>
                  {r.kind === 'local' && (tr.ahead > 0 || tr.behind > 0) && (
                    <span className="mt">
                      {tr.ahead > 0 && `↑${tr.ahead}`}
                      {tr.behind > 0 && `↓${tr.behind}`}
                    </span>
                  )}
                  {clashes.has(r.name) && <ClashMark title={clashTitle(tab.refs?.head.branch ?? 'HEAD', clashes.get(r.name)!)} />}
                  {r.kind === 'local' && r.upstream && !tr.ahead && !tr.behind && !tr.gone && (
                    <span className="mt ok" title={t('chip.upToDate', { name: r.upstream })}>
                      <Icon name="cloud" small />
                    </span>
                  )}
                </button>
              )
            })}
          </section>
        )
      })}
      <section className="sg">
        {fold('stash', t('sidebar.stash'), stashes.length)}
        {open('stash') && stashes.map((x) => (
          <button
            key={x.hash}
            className="si"
            onClick={() => void reveal(tab.root, x.hash)}
            onContextMenu={(e) => {
              e.preventDefault()
              stashMenu(tab, x.ref)
            }}
            title={`${x.ref}${x.branch ? ` · ${x.branch}` : ''}`}
          >
            <Icon name="stash" small />
            <span className="nm">{x.message || x.ref}</span>
            <span className="mt">{x.ref.replace('stash@', '')}</span>
          </button>
        ))}
      </section>
      <PrSection tab={tab} open={open('pr')} fold={fold} />
    </nav>
  )
}

/** PR · gh (M4b): open PRs of this repository through the logged-in gh. One line when gh can't. */
function PrSection({ tab, open, fold }: { tab: Tab; open: boolean; fold: (key: string, label: ReactNode, n?: number) => ReactNode }) {
  const r = usePr((s) => s.repos[tab.root])
  const pr = usePr.getState
  const reveal = useStore((s) => s.reveal)
  const head = tab.refs?.head.branch
  const notice = r?.state ? ghNotice(r.state) : null
  const prs = r?.prs ?? []
  const mine = head ? prs.find((p) => p.head === head) : undefined
  const menu = async (p: PullRequest) => {
    const id = await window.tail.popupMenu([
      { id: 'web', label: t('pr.menu.open') },
      { id: 'num', label: t('pr.menu.copyNumber', { n: p.number }) },
      { id: 'url', label: t('pr.menu.copyUrl') }
    ])
    if (id === 'web') window.open(p.url, '_blank')
    else if (id === 'num') void navigator.clipboard.writeText(`#${p.number}`)
    else if (id === 'url') void navigator.clipboard.writeText(p.url)
  }
  return (
    <section className="sg" aria-label={t('toolbar.pr')} data-group="pr">
      <div className="sghr">
        {fold('pr', t('toolbar.pr'), r?.state?.kind === 'ok' ? prs.length : undefined)}
        <button className="ib sm" aria-label={t('pr.refresh.aria')} title={t('common.refresh')} onClick={() => void pr().refresh(tab.root)}>
          <Icon name="reload" small />
        </button>
        <button
          className="ib sm"
          aria-label={t('pr.create')}
          title={!head ? t('pr.create.detached') : mine ? `#${mine.number}` : t('pr.create.tip', { what: head })}
          disabled={!head || !!mine}
          onClick={() => pr().openForm(tab.root)}
        >
          <Icon name="plus" small />
        </button>
      </div>
      {open &&
        (r?.loading && !r.state ? (
          <p className="sbnote">{t('common.loading')}</p>
        ) : r?.state?.kind === 'login' || r?.state?.kind === 'missing' ? (
          // 계정 (12-14): the button, not a sentence. The code shows in 설정 › 계정.
          <p className="sbnote sblog">
            <button className="lnk" onClick={() => (r.state?.kind === 'login' ? loginInSettings() : useStore.getState().toggleSettings(true, 'account'))}>
              <Icon name={r.state.kind === 'login' ? 'user' : 'download'} small />
              {r.state.kind === 'login' ? t('account.login') : t('account.installGh')}
            </button>
          </p>
        ) : notice ? (
          <p className="sbnote">{notice}</p>
        ) : null)}
      {open &&
        !notice &&
        prs.map((p) => {
          const local = tab.refs?.refs.find((x) => x.kind === 'local' && x.name === p.head)
          const remote = tab.refs?.refs.find((x) => x.kind === 'remote' && x.name.endsWith('/' + p.head))
          const target = (local ?? remote)?.target
          return (
            <button
              key={p.number}
              className={['si', 'pr', p.head === head && 'cur'].filter(Boolean).join(' ')}
              title={`#${p.number} ${p.title}\n${p.head} → ${p.base}${p.author ? ` · ${p.author}` : ''}${p.draft ? t('pr.draftMark') : ''}\n${p.url}`}
              onClick={() => target && void reveal(tab.root, target)}
              onContextMenu={(e) => {
                e.preventDefault()
                void menu(p)
              }}
            >
              <span className="prn">#{p.number}</span>
              <span className="nm">{p.title}</span>
              {p.draft && <span className="mt">{t('pr.draftTag')}</span>}
            </button>
          )
        })}
    </section>
  )
}
