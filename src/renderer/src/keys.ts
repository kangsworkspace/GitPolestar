import type { KeyboardEvent } from 'react'

/** A file row reached with Tab: Enter opens it, ↑ ↓ go to the next one, and the menu key has something to be about. */
export function fileKeys(open: () => void) {
  return {
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      // A button inside the row keeps its own keys.
      if (e.target !== e.currentTarget) return
      const to = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.key === 'ArrowUp' ? e.currentTarget.previousElementSibling : null
      if (to instanceof HTMLElement) to.focus()
      else if (e.key === 'Enter') open()
      else return
      e.preventDefault()
    }
  }
}
