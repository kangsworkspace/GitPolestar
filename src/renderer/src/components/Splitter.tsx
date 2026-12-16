import { useCallback, useRef } from 'react'

/** Pointer-drag helper: calls onMove with the x delta since the drag started. */
export function useDrag(onMove: (dx: number) => void) {
  const ref = useRef(onMove)
  ref.current = onMove
  return useCallback((e: React.PointerEvent) => {
    e.preventDefault()
    const x0 = e.clientX
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    document.body.classList.add('resizing')
    let raf = 0
    const move = (ev: PointerEvent) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => ref.current(ev.clientX - x0))
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing')
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }, [])
}

/** Vertical splitter between panes. `sign` = +1 if dragging right grows the pane. */
export function Splitter({ value, min, max, sign, onChange, onStart, onFold, label }: {
  value: number
  min: number
  max: number
  sign: 1 | -1
  onChange: (v: number) => void
  /** The drag begins */
  onStart?: () => void
  /** Double click on the edge */
  onFold?: () => void
  label: string
}) {
  const start = useRef(value)
  const drag = useDrag((dx) => onChange(Math.max(min, Math.min(max, start.current + sign * dx))))
  return (
    <div
      className="split"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      onPointerDown={(e) => {
        start.current = value
        onStart?.()
        drag(e)
      }}
      onDoubleClick={onFold}
    />
  )
}
