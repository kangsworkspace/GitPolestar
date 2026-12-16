import { shortOf, show, STASHES } from '@shared/graphView'
import { t } from '@shared/i18n'
import { popup } from '../menuKit'
import { useStore, type Tab } from '../store'
import { Icon } from './Icon'

/** Over the graph while it does not draw everything (숨기기 · 이것만 보기, 12-16): what, and the way back. */
export function ViewBar({ tab }: { tab: Tab }) {
  const view = useStore((s) => s.settings.graphView?.[tab.root])
  const set = useStore((s) => s.setGraphView)
  if (!view) return null
  const refs = view.only ?? view.hide ?? []
  const name = (r: string) => (r === STASHES ? t('stash.title') : shortOf(r))
  // Which ones, each brought back on its own.
  const list = () => void popup(refs.map((r) => ({ label: name(r), run: () => void set(tab.root, show(view, [r])) })))
  return (
    <div className="vbar">
      <Icon name={view.only ? 'eye' : 'eye-off'} small />
      {view.only ? (
        <span className="vnm mono" title={refs.map(name).join('\n')}>
          {refs.map(name).join(' · ')}
        </span>
      ) : (
        <button className="lnk" aria-haspopup="menu" onClick={list}>
          {t('view.hidden', { n: refs.length })}
        </button>
      )}
      <span className="sp" />
      <button className="lnk" onClick={() => void set(tab.root, undefined)}>
        {t('view.all')}
      </button>
    </div>
  )
}
