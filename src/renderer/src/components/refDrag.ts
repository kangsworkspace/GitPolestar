// The HTML5 drag of a branch, the same for its label (Chips) and the star at its tip (Grab).
import type { DragEvent } from 'react'
import type { DropRef } from '@shared/drop'
import { canLand, useDrop } from '../drop'

const DRAG_TYPE = 'application/x-gitpolestar-ref'

/** Nothing under the pointer but the line itself. Made once: an image that isn't loaded yet is not used. */
const NO_GHOST = new Image()
NO_GHOST.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

/** Most the menu moves away from the pointer */
const ASIDE = 80
/** Where the menu opens: just past the graph column, so the line it is about stays in sight. */
const beside = (e: DragEvent): number => {
  const edge = e.currentTarget.closest('.row')?.querySelector('.gwrap')?.getBoundingClientRect().right ?? 0
  return Math.max(e.clientX, Math.min(edge, e.clientX + ASIDE))
}

/** `at` = the commit row the branch sits on */
export function refSource(root: string, r: DropRef, at: string, ghost = true) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(DRAG_TYPE, r.name)
      e.dataTransfer.effectAllowed = 'move'
      if (!ghost) e.dataTransfer.setDragImage(NO_GHOST, 0, 0)
      useDrop.getState().start(root, r, at)
    },
    onDragEnd: () => useDrop.getState().end()
  }
}

/** `pick`: the branch a drop here means, with its label's key (asked at that moment). undefined = none. */
export function refTarget(pick: () => { key: string; ref: DropRef } | undefined, at: string) {
  const land = () => {
    const x = pick()
    return x && canLand(x.ref) ? x : undefined
  }
  return {
    onDragEnter: (e: DragEvent) => {
      const x = land()
      if (!x) return
      e.preventDefault()
      useDrop.getState().enter(x.key, x.ref, at)
    },
    onDragOver: (e: DragEvent) => {
      const x = land()
      if (!x) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      if (useDrop.getState().over !== x.key) useDrop.getState().enter(x.key, x.ref, at)
    },
    // Moving onto its own text / icon is not leaving it.
    onDragLeave: (e: DragEvent) => {
      if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
      const x = pick()
      if (x) useDrop.getState().leave(x.key)
    },
    onDrop: (e: DragEvent) => {
      const x = e.dataTransfer.types.includes(DRAG_TYPE) ? land() : undefined
      if (!x) return
      e.preventDefault()
      e.stopPropagation()
      useDrop.getState().drop(x.ref, at, beside(e), e.clientY)
    }
  }
}
