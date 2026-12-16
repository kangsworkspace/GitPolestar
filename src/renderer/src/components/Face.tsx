import type { CSSProperties } from 'react'
import { laneOf } from '../cols'

/** Who made a commit: a translucent circle with the first letter, always the same colour for one person. */
export function Face({ author, email, lanes }: { author: string; email: string; lanes: number }) {
  return (
    <i className="face" style={{ '--c': `var(--l${laneOf({ author, email }, lanes)})` } as CSSProperties}>
      {(Array.from(author.trim())[0] ?? '?').toUpperCase()}
    </i>
  )
}
