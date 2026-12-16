import type { CSSProperties } from 'react'
import { laneOf } from '../cols'

/**
 * Who made a commit: a circle with the first letter on its dot. The fill is the person's colour (always the
 * same), the ring the line's. `shy`: only while the row is pointed at or selected (styles.css).
 */
export function Face({ author, email, lanes, line, x, shy }: { author: string; email: string; lanes: number; line: string; x: number; shy: boolean }) {
  return (
    <i className={shy ? 'face shy' : 'face'} style={{ '--c': `var(--l${laneOf({ author, email }, lanes)})`, '--line-c': line, '--x': `${x}px` } as CSSProperties}>
      {(Array.from(author.trim())[0] ?? '?').toUpperCase()}
    </i>
  )
}
