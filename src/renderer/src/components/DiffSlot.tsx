import { useLinger } from '../linger'
import type { DiffState, Tab } from '../store'
import { DiffView } from './DiffView'

/** The diff under a file list: unfolds when a file is opened, folds when it is closed (motion.css). */
export function DiffSlot({ tab, diff, place }: { tab: Tab; diff: DiffState | undefined; place: string }) {
  const d = useLinger(diff, `${tab.root}:${place}`)
  if (!d.value) return null
  return (
    <div className={d.leaving ? 'dslot shut' : 'dslot'} inert={d.leaving}>
      <DiffView tab={tab} diff={d.value} />
    </div>
  )
}
