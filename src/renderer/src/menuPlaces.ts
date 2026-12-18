// Right click on places rather than things: a sidebar group's title, the list's header, an empty spot (12-16).
import { groupRefs, hide, isHidden, showGroup } from '@shared/graphView'
import { t } from '@shared/i18n'
import { runTool, tools } from './components/Toolbar'
import { popup, SEP, type Entry } from './menuKit'
import { stashGroupItems, stashWorkItems } from './stash'
import { useStore, type Tab } from './store'

const st = () => useStore.getState()

export function hideGroupItems(tab: Tab, kind: string): Entry[] {
  const view = st().settings.graphView?.[tab.root]
  const refs = groupRefs(tab.refs, kind)
  const off = refs.filter((r) => isHidden(view, r)).length
  return [
    { label: t('view.hideGroup'), enabled: off < refs.length && !view?.only, run: () => void st().setGraphView(tab.root, hide(view, refs)) },
    // While only some are shown, 「모두 보기」 ends that.
    { label: t('view.all'), enabled: off > 0 || !!view?.only, run: () => void st().setGraphView(tab.root, view?.only ? undefined : showGroup(view, kind)) }
  ]
}

/** 로컬 · 원격 · 태그 · 임시 보관. */
export function groupMenu(tab: Tab, kind: string): void {
  const tool = (op: 'fetch' | 'branch'): Entry => toolItem(tab, op)
  const first: Record<string, Entry[]> = {
    local: [tool('branch')],
    remote: [tool('fetch')],
    tag: [{ label: `${t('band.input.tagGo')}…`, enabled: !!tab.refs?.head.hash, run: () => st().setBand(tab.root, { k: 'input', what: 'tag', value: '', start: tab.refs?.head.hash }) }],
    stash: stashWorkItems(tab)
  }
  // Stashes are hidden one by one (stash.ts); while only some branches are shown, none are drawn anyway.
  const only = !!st().settings.graphView?.[tab.root]?.only
  void popup([...(first[kind] ?? []), SEP, ...(kind === 'stash' && !only ? stashGroupItems(tab) : hideGroupItems(tab, kind))])
}

function toolItem(tab: Tab, op: 'fetch' | 'pull' | 'push' | 'branch' | 'stash' | 'pop'): Entry {
  const x = tools(tab).find((y) => y.op === op)!
  return { label: op === 'branch' ? t('toolbar.newBranch') : x.label, enabled: !x.off, accel: x.accel, run: () => runTool(tab, op) }
}

/** The commit list's header. */
export function headMenu(): void {
  const l = st().settings.layout
  void popup([{ label: t('list.menu.autoWidth'), enabled: l.graph !== null || !!l.cols, run: () => st().setLayout({ graph: null, cols: undefined }) }])
}

/** An empty spot: what the toolbar has, and where the repository is. */
export function blankMenu(tab: Tab): void {
  void popup([
    toolItem(tab, 'fetch'),
    toolItem(tab, 'pull'),
    toolItem(tab, 'push'),
    SEP,
    toolItem(tab, 'branch'),
    toolItem(tab, 'stash'),
    toolItem(tab, 'pop'),
    SEP,
    { label: t('toolbar.reload'), accel: 'CmdOrCtrl+R', run: () => void st().refresh(tab.root) },
    { label: t('common.finder'), run: () => window.tail.reveal(tab.root) },
    { label: t('common.openTerminal'), accel: 'Alt+CmdOrCtrl+T', run: () => void window.tail.openTerminal(tab.root) }
  ])
}
