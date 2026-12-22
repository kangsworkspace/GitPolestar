import { starPath } from '../graph/render'

/** The four-point star that flies: the Pop list's, and the dust of 「버리기」. */
export const Star = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path d={starPath(12, 12, 11, 0.26)} />
  </svg>
)
