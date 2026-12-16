import { Component, type RefObject } from 'react'
import { crossings } from '../slide'

const MS = 260
const EASE = 'cubic-bezier(0.25, 0.8, 0.3, 1)'
/** More rows than this at once just change places. */
const MAX_ROWS = 40

interface Props {
  pane: RefObject<HTMLElement | null>
  /** The rows on screen, in order: `u:path` (not staged) · `s:path` (staged) — their data-file */
  rows: string[]
}

/**
 * Stage / unstage (12-16): the file's row slides from the list it left to the one it is in now, and the
 * rows around it close up. A class for getSnapshotBeforeUpdate: where the rows were, read just before
 * the list changes. Nothing with 「움직임 줄이기」.
 */
export class Slide extends Component<Props> {
  getSnapshotBeforeUpdate(prev: Props): Map<string, number> | null {
    if (document.documentElement.dataset.motion !== 'on' || !crossings(prev.rows, this.props.rows).size) return null
    return this.tops()
  }

  componentDidUpdate(prev: Props, _state: unknown, was: Map<string, number> | null): void {
    if (!was) return
    const from = crossings(prev.rows, this.props.rows)
    let n = 0
    for (const el of this.items()) {
      const key = el.dataset.file!
      const crossed = from.get(key)
      const old = was.get(crossed ?? key)
      const now = el.getBoundingClientRect().top
      if (old === undefined || old === now || (Math.min(old, now) > window.innerHeight) || n >= MAX_ROWS) continue
      n++
      const over = crossed ? { zIndex: 1, backgroundColor: 'var(--p2)' } : {}
      el.animate([{ transform: `translateY(${old - now}px)`, ...over }, { transform: 'none', ...over }], { duration: MS, easing: EASE, id: crossed ? 'file-crosses' : 'file-closes-up' })
    }
  }

  private items(): HTMLElement[] {
    return [...(this.props.pane.current?.querySelectorAll<HTMLElement>('[data-file]') ?? [])]
  }

  private tops(): Map<string, number> {
    return new Map(this.items().map((el) => [el.dataset.file!, el.getBoundingClientRect().top]))
  }

  render() {
    return null
  }
}
