import { starPath } from '../graph/render'

/** The polestar on its way to another row, with a fading trail (motion.css). `left` = where the graph column starts. */
export function Flight({ path, left, r }: { path: string; left: number; r: number }) {
  return (
    <div className="flight" style={{ left }} aria-hidden="true">
      <svg className="trail" width={1} height={1}>
        <path d={path} pathLength={1} />
      </svg>
      <svg className="fly" width={2 * r} height={2 * r} style={{ offsetPath: `path("${path}")` }}>
        <path d={starPath(r, r, r, 0.26)} />
      </svg>
    </div>
  )
}
