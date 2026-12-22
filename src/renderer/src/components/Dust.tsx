import { useEffect } from 'react'
import { SPECKS } from '../dust'
import { useStore, type Tab } from '../store'
import { ICONS } from './Icon'

/** The whole scatter (motion.css: 0.28 s of delays + 0.7 s of drift). */
const DUST_MS = 1000

/**
 * Discard, or a stash dropped in the Pop list, after it was confirmed and git did it: each row turns to star dust where it was. Drawn over
 * the window, because the list — or, with the last file, the whole panel — is already gone.
 * Nothing with 「움직임 줄이기」.
 */
export function Dust({ tab }: { tab: Tab }) {
  const clear = useStore((s) => s.clearDust)
  const d = tab.dust
  useEffect(() => {
    if (!d) return
    const h = setTimeout(() => clear(tab.root), Math.max(0, d.at + DUST_MS - Date.now()))
    return () => clearTimeout(h)
  }, [d, tab.root, clear])
  if (!d || document.documentElement.dataset.motion !== 'on') return null
  return (
    <>
      {d.rows.map((r) => (
        <div key={`${d.at}:${r.path}`} className="dust" aria-hidden="true" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
          <div className="was">
            {r.letter && <b className={`stl ${r.letter === 'N' ? 'A' : r.letter}`}>{r.letter}</b>}
            <span className="pth">{r.path}</span>
          </div>
          {SPECKS.map((s, i) => (
            <svg
              key={i}
              viewBox="0 0 24 24"
              style={{ left: `${s.left}%`, top: `${s.top}%`, animationDelay: `${s.delay}s`, '--dx': s.dx, '--dy': s.dy, '--size': s.size } as React.CSSProperties}
              dangerouslySetInnerHTML={{ __html: ICONS.plus }}
            />
          ))}
        </div>
      ))}
    </>
  )
}
