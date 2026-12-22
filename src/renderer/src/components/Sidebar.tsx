import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { isHidden, show, withTwin } from '@shared/graphView'
import { t } from '@shared/i18n'
import type { BranchRef } from '@shared/types'
import { colorVar } from '../graph/render'
import { parseTrack } from '../format'
import { groupMenu } from '../menuPlaces'
import { worktreeOf } from '../actions'
import { tipAttrs } from '../tip'
import { shortHome } from '@shared/home'
import { branchMenu, stashMenu, switchToRef } from '../menus'
import { stashTitle } from '@shared/stash'
import { useStore, type Tab } from '../store'
import { Icon, type IconName } from './Icon'
import { filterPrs, ghNotice, PR_FILTERS } from '@shared/pr'
import { loginInSettings, useAccount } from '../account'
import { usePr } from '../pr'
import { prMenu } from '../prMenu'
import { CheckMark, prTip, ReviewMark } from './PrMarks'
import { ClashMark } from './Motion'
import { useClashMap } from '../predict'
import { clashTitle } from '@shared/predict'
import { tx } from './Term'

/** Group → the icon each item gets (local items get their lane colour dot instead). */
const GROUPS: { kind: 'local' | 'remote' | 'tag'; icon: IconName | null }[] = [
  { kind: 'local', icon: null },
  { kind: 'remote', icon: 'cloud' },
  { kind: 'tag', icon: 'tag' }
]

/** Open the folded sidebar with this group unfolded and in view. */
export function openSidebar(group: string): void {
  const s = useStore.getState()
  if (s.settings.layout.rail) s.setLayout({ rail: false })
  if ((s.settings.collapsed ?? []).includes(group)) s.toggleGroup(group)
  requestAnimationFrame(() => document.querySelector(`section.sg[data-group="${group}"]`)?.scrollIntoView({ block: 'nearest' }))
}

export function Sidebar(p: { tab: Tab; laneCount: number }) {
  const rail = useStore((s) => !!s.settings.layout.rail)
  return rail ? <Rail tab={p.tab} /> : <Groups {...p} />
}

/** Folded (결정 2026-12-16): each group's icon and its number. Pressing one opens the pane there. */
function Rail({ tab }: { tab: Tab }) {
  const refs = tab.refs?.refs ?? []
  const pr = usePr((s) => s.repos[tab.root])
  const count = (kind: string) => refs.filter((r) => r.kind === kind).length
  const items: { key: string; icon: IconName; label: string; n?: number }[] = [
    { key: 'local', icon: 'branch', label: t('sidebar.local'), n: count('local') },
    { key: 'remote', icon: 'cloud', label: t('sidebar.remote'), n: count('remote') },
    { key: 'tag', icon: 'tag', label: t('sidebar.tag'), n: count('tag') },
    { key: 'stash', icon: 'stash', label: t('sidebar.stash'), n: (tab.refs?.stashes ?? []).length },
    { key: 'pr', icon: 'pr', label: t('toolbar.pr'), n: pr?.state?.kind === 'ok' ? pr.prs.length : undefined }
  ]
  return (
    <nav className="sb rail" aria-label={t('sidebar.title')}>
      {items
        .filter((x) => x.n || (x.key !== 'remote' && x.key !== 'tag'))
        .map((x) => {
          const name = x.n === undefined ? x.label : `${x.label} ${x.n}`
          return (
            <button key={x.key} className="rli" title={name} aria-label={name} onClick={() => openSidebar(x.key)}>
              <Icon name={x.icon} />
              {x.n !== undefined && <span className="n">{x.n}</span>}
            </button>
          )
        })}
    </nav>
  )
}

function Groups({ tab, laneCount }: { tab: Tab; laneCount: number }) {
  const reveal = useStore((s) => s.reveal)
  const select = useStore((s) => s.select)
  const hidden = useStore((s) => s.settings.hiddenStashes?.[tab.root]) ?? []
  const setFocus = useStore((s) => s.setFocus)
  const collapsed = useStore((s) => s.settings.collapsed) ?? []
  const toggleGroup = useStore((s) => s.toggleGroup)
  const fold = (key: string, label: ReactNode, n?: number) => {
    const shut = collapsed.includes(key)
    return (
      <h3
        className="sgh"
        onContextMenu={(e) => {
          if (key === 'pr') return
          e.preventDefault()
          groupMenu(tab, key)
        }}
      >
        <button className="sgb" aria-expanded={!shut} onClick={() => toggleGroup(key)} title={shut ? t('sidebar.expand') : t('sidebar.collapse')}>
          <Icon name={shut ? 'chevron-right' : 'chevron-down'} small />
          {label}
          {n !== undefined && <span className="n">{n}</span>}
        </button>
      </h3>
    )
  }
  const open = (key: string) => !collapsed.includes(key)
  // 숨기기 · 이것만 보기 (12-16): an eye on what is left out · shown alone. Pressing it brings the rest back.
  const view = useStore((s) => s.settings.graphView?.[tab.root])
  const setView = useStore((s) => s.setGraphView)
  const eye = (full: string) => {
    if (!isHidden(view, full) && !view?.only) return null
    const off = isHidden(view, full)
    if (off && view?.only) return null
    return (
      <span
        className={off ? 'veye' : 'veye on'}
        title={t(off ? 'view.show' : 'view.all')}
        onClick={(e) => {
          e.stopPropagation()
          void setView(tab.root, off ? show(view, withTwin(refs, full)) : undefined)
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Icon name={off ? 'eye-off' : 'eye'} small />
      </span>
    )
  }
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
    // Pressing a hidden one asks to see it.
    if (isHidden(view, r.full) && !view?.only) await setView(tab.root, show(view, withTwin(refs, r.full)))
    usePr.getState().closeView(tab.root)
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
          <section className="sg" key={g.kind} data-group={g.kind}>
            {fold(g.kind, g.kind === 'remote' && remotes.length === 1 ? `${t('sidebar.remote')} · ${remotes[0]}` : t(`sidebar.${g.kind}`), items.length)}
            {open(g.kind) && items.map((r) => {
              const idx = tab.index.get(r.target)
              const row = idx === undefined ? undefined : tab.rows[idx]
              const style = { '--c': row ? colorVar(row.color, laneCount) : 'transparent' } as CSSProperties
              const cur = r.kind === 'local' && tab.refs?.head.branch === r.name
              const tr = parseTrack(r.track)
              const folder = worktreeOf(tab, r)?.path
              const tip = folder ? t('sidebar.openTip', { path: shortHome(folder) }) : r.kind !== 'tag' && !cur ? t('sidebar.switchTip') : ''
              return (
                <button
                  key={r.full}
                  className={['si', cur && 'cur', miss === r.full && 'miss', isHidden(view, r.full) && 'off'].filter(Boolean).join(' ')}
                  onClick={() => void go(r)}
                  onDoubleClick={() => (r.kind === 'local' || r.kind === 'remote') && switchToRef(tab, r)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    branchMenu(tab, { kind: r.kind, name: r.name, target: r.target })
                  }}
                  onMouseEnter={() => setFocus(tab.root, r.target)}
                  onMouseLeave={() => setFocus(tab.root, null)}
                  title={miss === r.full ? t('sidebar.notLoaded') : `${r.full}${tip}`}
                >
                  {g.icon ? <Icon name={g.icon} small /> : <i className="lc" style={style} />}
                  <span className="nm">{g.kind === 'remote' && remotes.length === 1 ? r.name.replace(`${remotes[0]}/`, '') : r.name}</span>
                  {r.kind === 'local' && (tr.ahead > 0 || tr.behind > 0) && (
                    <span className="mt">
                      {tr.ahead > 0 && `↑${tr.ahead}`}
                      {tr.behind > 0 && `↓${tr.behind}`}
                    </span>
                  )}
                  {r.kind === 'local' && folder && (
                    <span className="mt wtree" title="" role="img" aria-label={t('sidebar.elsewhere')} {...tipAttrs({ title: t('sidebar.elsewhere'), does: t('tip.elsewhere'), note: shortHome(folder) })}>
                      <Icon name="folder" small />
                    </span>
                  )}
                  {eye(r.full)}
                  {clashes.has(r.name) && <ClashMark title={clashTitle(tab.refs?.head.branch ?? 'HEAD', clashes.get(r.name)!)} />}
                  {r.kind === 'local' && r.upstream && !tr.ahead && !tr.behind && !tr.gone && (
                    <span className="mt" title={t('chip.upToDate', { name: r.upstream })}>
                      <Icon name="cloud" small />
                    </span>
                  )}
                </button>
              )
            })}
          </section>
        )
      })}
      <section className="sg" data-group="stash">
        {fold('stash', tx('sidebar.stash'), stashes.length)}
        {open('stash') && stashes.map((x) => (
          <button
            key={x.hash}
            className={['si', tab.selected === x.hash && 'on', view?.only ? 'off' : hidden.includes(x.hash) && 'hid'].filter(Boolean).join(' ')}
            onClick={() => {
              usePr.getState().closeView(tab.root)
              void (hidden.includes(x.hash) ? select : reveal)(tab.root, x.hash)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              stashMenu(tab, x.ref)
            }}
            title={[stashTitle(x), x.ref, x.branch].filter(Boolean).join(' · ')}
          >
            <Icon name="stash" small />
            <span className="nm">{stashTitle(x)}</span>
            <span className="mt">{x.ref.replace('stash@', '')}</span>
          </button>
        ))}
      </section>
      <PrSection tab={tab} open={open('pr')} fold={fold} q={q} />
    </nav>
  )
}

/**
 * PR · gh (M4b): open PRs of this repository through the logged-in gh. One line when gh can't. Pressing one
 * opens it; 전체 · 내 PR · 리뷰 요청 pick which are listed (GitKraken 결, 12-16).
 */
function PrSection({ tab, open, fold, q }: { tab: Tab; open: boolean; fold: (key: string, label: ReactNode, n?: number) => ReactNode; q: string }) {
  const r = usePr((s) => s.repos[tab.root])
  const shown = usePr((s) => s.views[tab.root]?.n)
  const pr = usePr.getState
  const me = useAccount((s) => (s.auth?.kind === 'ok' ? s.auth.user?.login : undefined))
  const saved = useStore((s) => s.settings.prFilter) ?? 'all'
  const filter = me ? saved : 'all'
  const head = tab.refs?.head.branch
  const notice = r?.state ? ghNotice(r.state) : null
  const prs = r?.prs ?? []
  const listed = filterPrs(prs, filter, me, q)
  const mine = head ? r?.byBranch.get(head) : undefined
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
      {open && !notice && me && prs.length > 0 && (
        <span className="seg prfl" role="radiogroup" aria-label={t('pr.filter')}>
          {PR_FILTERS.map((x) => (
            <button key={x} role="radio" aria-checked={filter === x} className={filter === x ? 'on' : ''} onClick={() => pr().setFilter(x)}>
              {t(`pr.filter.${x}`)} {filterPrs(prs, x, me).length}
            </button>
          ))}
        </span>
      )}
      {open && !notice && listed.map((p) => {
          return (
            <button
              key={p.number}
              className={['si', 'pr', (shown === undefined ? p === mine : p.number === shown) && 'cur'].filter(Boolean).join(' ')}
              title={prTip(p)}
              onClick={() => pr().openView(tab.root, p.number)}
              onContextMenu={(e) => {
                e.preventDefault()
                prMenu(tab, p)
              }}
            >
              <span className="prn">#{p.number}</span>
              <span className="nm">{p.title}</span>
              <span className="mt">
                {p.draft && t('pr.draftTag')}
                {p.checks && <CheckMark state={p.checks} />}
                {p.review && <ReviewMark review={p.review} />}
              </span>
            </button>
          )
        })}
    </section>
  )
}
