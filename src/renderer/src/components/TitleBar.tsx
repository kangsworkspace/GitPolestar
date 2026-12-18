import { useLayoutEffect, useRef, useState } from 'react'
import { nextHiddenTabs, visibleTabs } from '@shared/frame'
import { shortHome } from '@shared/home'
import { t } from '@shared/i18n'
import { useStore, type Tab } from '../store'
import { useAccount } from '../account'
import { UpdateRestart } from './Update'
import { Avatar } from './Account'
import { Icon, Mark } from './Icon'

/**
 * 창 맨 위 한 줄 (창 틀 12-15): beside the traffic lights —
 *   [저장소 관리] [탭 … ] [+]            (빈 곳 = 창 끌기)            [⌄] [⚙] [아바타 아이디 ▾]
 * Tabs: drag to reorder · middle click closes · right click: 닫기 · 다른 탭 닫기 · Finder · 터미널.
 * Too many: they get narrower (CSS), then the last ones (never the active one) go to ⌄.
 */
export function TitleBar() {
  const tabs = useStore((s) => s.tabs)
  const active = useStore((s) => s.active)
  const zoom = useStore((s) => s.settings.zoom ?? 1)
  const s = useStore.getState
  const order = tabs.map((t) => t.root)

  // Overflow: after each render, while the strip is wider than its room, one more tab leaves.
  const strip = useRef<HTMLDivElement>(null)
  const [nHidden, setHidden] = useState(0)
  const [, remeasure] = useState(0)
  const shown = visibleTabs(order, active, nHidden)
  const hidden = order.filter((r) => !shown.includes(r))
  useLayoutEffect(() => {
    const el = strip.current
    if (!el) return
    const next = nextHiddenTabs(nHidden, el.scrollWidth > el.clientWidth + 1, order.length)
    if (next !== nHidden) setHidden(next)
  })
  useLayoutEffect(() => {
    // The bar, not the strip: the strip is as wide as its tabs, so only the bar grows with the window.
    const el = strip.current?.parentElement
    if (!el || typeof ResizeObserver === 'undefined') return
    let w = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > w) setHidden(0)
      else remeasure((x) => x + 1)
      w = el.clientWidth
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // A tab more or less: measure from the start.
  useLayoutEffect(() => setHidden(0), [order.length])

  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  const tabMenu = async (x: Tab) => {
    const id = await window.tail.popupMenu([
      { id: 'close', label: t('common.close'), accel: 'CmdOrCtrl+W' },
      { id: 'others', label: t('tabs.closeOthers'), enabled: tabs.length > 1 },
      { id: 'sep', label: '', separator: true },
      { id: 'finder', label: t('common.finder') },
      { id: 'terminal', label: t('common.terminal'), accel: 'Alt+CmdOrCtrl+T' },
      { id: 'path', label: t('file.menu.copyPath') }
    ])
    if (id === 'path') void navigator.clipboard.writeText(x.root)
    else if (id === 'close') s().close(x.root)
    else if (id === 'others') s().closeOthers(x.root)
    else if (id === 'finder') window.tail.reveal(x.root)
    else if (id === 'terminal') void window.tail.openTerminal(x.root)
  }

  const listMenu = async () => {
    const id = await window.tail.popupMenu(
      tabs.map((t, i) => ({ id: t.root, label: `${hidden.includes(t.root) ? '' : '· '}${t.name}`, accel: i < 9 ? `CmdOrCtrl+${i + 1}` : undefined }))
    )
    if (id) s().activate(id)
  }

  return (
    // The traffic lights stay where macOS puts them: their room grows back when the page is zoomed out.
    <header className="tbar" style={zoom !== 1 ? { paddingLeft: `calc(var(--traffic) / ${zoom})` } : undefined}>
      <button
        className={active === null ? 'tbi on' : 'tbi'}
        aria-label={t('common.repo')}
        aria-pressed={active === null}
        title={t('tabs.repoTip')}
        onClick={() => s().newTab()}
      >
        <Icon name="folder" small />
      </button>
      <span className="tbsep" />
      <div className="rtabs" role="tablist" aria-label={t('tabs.title')} ref={strip}>
        {shown.map((root) => {
          const x = tabs.find((y) => y.root === root)!
          const cls = ['rtab', drag === root && 'drag', over === root && drag && drag !== root && 'over'].filter(Boolean).join(' ')
          return (
            <div
              key={root}
              className={cls}
              role="tab"
              aria-selected={root === active}
              title={shortHome(root)}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-gitpolestar-tab', root)
                e.dataTransfer.effectAllowed = 'move'
                setDrag(root)
              }}
              onDragEnd={() => {
                setDrag(null)
                setOver(null)
              }}
              onDragOver={(e) => {
                if (!drag) return
                e.preventDefault()
                e.stopPropagation()
                if (over !== root) setOver(root)
              }}
              onDrop={(e) => {
                if (!drag) return
                e.preventDefault()
                e.stopPropagation()
                s().moveTab(drag, root)
                setDrag(null)
                setOver(null)
              }}
              onAuxClick={(e) => {
                if (e.button === 1) s().close(root)
              }}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault()
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                void tabMenu(x)
              }}
            >
              <button className="rtab-name" onClick={() => s().activate(root)}>
                <Mark />
                <span className="rtab-t">{x.name}</span>
                {(x.loading || x.repo?.running) && <i className="busy" aria-label={x.repo?.running ? t('tabs.running', { what: x.repo.running }) : t('tabs.loading')} />}
              </button>
              <button className="rtab-x" aria-label={t('tabs.close', { name: x.name })} title={t('tabs.close.tip')} onClick={() => s().close(root)}>
                <Icon name="x" small />
              </button>
            </div>
          )
        })}
        {active === null && (
          <div className="rtab newtab" role="tab" aria-selected="true">
            <span className="rtab-name">
              <span className="rtab-t">{t('tabs.new')}</span>
            </span>
            {tabs.length > 0 && (
              <button className="rtab-x" aria-label={t('tabs.new.close')} title={t('tabs.close.tip')} onClick={() => s().close()}>
                <Icon name="x" small />
              </button>
            )}
          </div>
        )}
      </div>
      <button className="tbi plus" aria-label={t('tabs.new')} title={t('tabs.new.tip')} onClick={() => s().newTab()}>
        <Icon name="plus" small />
      </button>
      <span className="tbfill" />
      {hidden.length > 0 && (
        <button className="tbi" aria-label={t('tabs.list')} aria-haspopup="menu" title={t('tabs.count', { n: tabs.length })} onClick={() => void listMenu()}>
          <Icon name="chevron-down" small />
          <span className="tbn">{hidden.length}</span>
        </button>
      )}
      <UpdateRestart />
      <button className="tbi" aria-label={t('settings.title')} title={t('settings.button')} onClick={() => s().toggleSettings(true)}>
        <Icon name="gear" small />
      </button>
      <AccountChip />
    </header>
  )
}

/** The GitHub account at the right end: avatar + 아이디 ▾ (only when logged in). */
function AccountChip() {
  const auth = useAccount((s) => s.auth)
  if (auth?.kind !== 'ok') return null
  const user = auth.user
  const open = async () => {
    const id = await window.tail.popupMenu([
      { id: 'me', label: user?.name ?? user?.login ?? 'GitHub', enabled: false },
      { id: 'sep', label: '', separator: true },
      { id: 'settings', label: t('account.menu.settings') },
      { id: 'logout', label: t('account.logout') }
    ])
    if (id === 'settings') useStore.getState().toggleSettings(true, 'account')
    else if (id === 'logout') void useAccount.getState().logout()
  }
  return (
    <button className="tbacc" aria-label={t('account.title')} aria-haspopup="menu" title={user?.login ?? 'GitHub'} onClick={() => void open()}>
      <Avatar user={user} size="sm" />
      <span className="mono">{user?.login ?? 'GitHub'}</span>
      <Icon name="chevron-down" small />
    </button>
  )
}
