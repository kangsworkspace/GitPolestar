import { useLayoutEffect, useRef, useState } from 'react'
import { fitLead, pathParts } from '@shared/filePath'

let pen: CanvasRenderingContext2D | null | undefined

/** The width of `s` drawn in the CSS font `font`; nothing to measure with (no canvas) → 0, and all is drawn. */
function widthIn(font: string): (s: string) => number {
  if (pen === undefined) pen = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  return (s) => {
    if (!pen) return 0
    pen.font = font
    return pen.measureText(s).width
  }
}

const fontOf = (e: Element): string => {
  const c = getComputedStyle(e)
  return `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`
}

/**
 * A path in a file row (결정 2026-12-19): the name is bright and bold and stays; the folders are dim, lose their end
 * first (`apps/api/s…/`), and leave when there is no room for a few letters of them. The whole path stays in the
 * text (the row's tooltip, a reader, a search); only what is drawn changes (styles.css .fl .fp).
 */
export function FilePath({ path, from }: { path: string; from?: string }) {
  const { lead, sep, name } = pathParts(path, from)
  const box = useRef<HTMLSpanElement>(null)
  const [keep, setKeep] = useState(lead.length)

  useLayoutEffect(() => {
    const el = box.current
    const b = el?.querySelector('b')
    if (!el || !b || !lead) return
    const fit = (): void => {
      const room = el.clientWidth - Math.ceil(widthIn(fontOf(b))(name) + widthIn(fontOf(el))(sep)) - 1
      setKeep(fitLead(lead, room, widthIn(fontOf(el))))
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [lead, sep, name])

  const cut = keep < lead.length
  return (
    <span className="pth fp" ref={box}>
      {lead && (
        <span className={keep === 0 ? 'pd gone' : cut ? 'pd cut' : 'pd'}>
          <span className="pdh">{cut ? lead.slice(0, keep) : lead}</span>
          {cut && <span className="pdr">{lead.slice(keep)}</span>}
          {sep}
        </span>
      )}
      <b>{name}</b>
    </span>
  )
}
