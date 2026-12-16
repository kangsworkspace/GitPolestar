import { useEffect, useReducer, useRef } from 'react'

/** motion.css: the diff's way out takes this long. */
const LEAVE_MS = 170

/**
 * Something that was just closed, kept a moment so it can leave the screen instead of vanishing.
 * `place` = what it belongs to: elsewhere (another commit, another tab) nothing is kept.
 * With 「움직임 줄이기」 it is gone at once.
 */
export function useLinger<T>(value: T | undefined, place: string): { value: T | undefined; leaving: boolean } {
  const kept = useRef<{ value: T; place: string } | null>(null)
  const [, again] = useReducer((n: number) => n + 1, 0)
  const shut = value === undefined
  if (value !== undefined) kept.current = { value, place }
  else if (kept.current && (kept.current.place !== place || document.documentElement.dataset.motion !== 'on')) kept.current = null
  useEffect(() => {
    if (!shut || !kept.current) return
    const h = setTimeout(() => {
      kept.current = null
      again()
    }, LEAVE_MS)
    return () => clearTimeout(h)
  }, [shut])
  return { value: value ?? kept.current?.value, leaving: shut && !!kept.current }
}
