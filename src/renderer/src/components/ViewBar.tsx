import { shortOf, show } from '@shared/graphView'
import { t } from '@shared/i18n'
import { stashTitle } from '@shared/stash'
import { popup } from '../menuKit'
import { useStore, type Tab } from '../store'
import { Icon } from './Icon'

/** Over the graph while it does not draw everything (숨기기 · 이것만 보기, 12-16): what, and the way back. */
export function ViewBar({ tab }: { tab: Tab }) {
  const view = useStore((s) => s.settings.graphView?.[tab.root])
  const set = useStore((s) => s.setGraphView)
  const hidden = useStore((s) => s.settings.hiddenStashes?.[tab.root])
  const hideStashes = useStore((s) => s.hideStashes)
  const stashes = view?.only ? [] : (tab.refs?.stashes ?? []).filter((s) => hidden?.includes(s.hash))
  if (!view && !stashes.length) return null
  const refs = view?.only ?? view?.hide ?? []
  // Which ones, each brought back on its own.
  const list = () =>
    void popup([
      ...refs.map((r) => ({ label: shortOf(r), run: () => void set(tab.root, show(view, [r])) })),
      ...stashes.map((s) => ({ label: stashTitle(s), run: () => hideStashes(tab.root, [s.hash], false) }))
    ])
  const all = () => {
    if (stashes.length) hideStashes(tab.root, stashes.map((s) => s.hash), false)
    if (view) void set(tab.root, undefined)
  }
  return (
    <div className="vbar">
      <Icon name={view?.only ? 'eye' : 'eye-off'} small />
      {view?.only ? (
        <span className="vnm mono" title={refs.map(shortOf).join('\n')}>
          {refs.map(shortOf).join(' · ')}
        </span>
      ) : (
        <button className="lnk" aria-haspopup="menu" onClick={list}>
          {t('view.hidden', { n: refs.length + stashes.length })}
        </button>
      )}
      <span className="sp" />
      <button className="lnk" onClick={all}>
        {t('view.all')}
      </button>
    </div>
  )
}
