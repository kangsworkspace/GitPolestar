import { t } from '@shared/i18n'
import { useConflict } from '../conflict'
import { workLetters } from '../format'
import { useStore, WIP, type Tab } from '../store'
import { Icon } from './Icon'

/**
 * 바뀐 파일 띠 (결정 2026-12-16): one line in the accent colour on top of the right pane whenever there
 * are uncommitted files. Over a commit it is the way to the commit panel; there it is the title.
 * A star flies across it — at once when the number changes, then now and then (motion.css).
 */
export function WorkStrip({ tab }: { tab: Tab }) {
  const select = useStore((s) => s.select)
  const stopped = useConflict((s) => !!s.repos[tab.root]?.c)
  const files = (tab.status?.files ?? []).filter((f) => f.kind !== 'ignored')
  const here = tab.selected === WIP
  // Stopped on conflicts, the panel has its own title (M4a).
  if (!files.length || !tab.wip || (here && stopped)) return null
  const body = (
    <>
      <span className="sky" aria-hidden="true">
        <span className="comet" key={files.length}>
          <svg viewBox="0 0 96 24">
            <path d="M84 10.6L4 12L84 13.4Z" fill="currentColor" opacity="0.45" />
            <path d="M84 3L85.8 10.2L93 12L85.8 13.8L84 21L82.2 13.8L75 12L82.2 10.2Z" fill="currentColor" />
          </svg>
        </span>
      </span>
      <Icon name="sparkle" small className="lead" />
      <b>{t('work.changed', { n: files.length })}</b>
      <span className="kinds">
        {workLetters(files).map(([l, n]) => (
          <span key={l}>
            {l} {n}
          </span>
        ))}
      </span>
      {!here && <Icon name="chevron-right" small />}
    </>
  )
  return here ? (
    <div className="wstrip">{body}</div>
  ) : (
    <button className="wstrip" onClick={() => void select(tab.root, WIP)}>
      {body}
    </button>
  )
}
