import { useEffect, type CSSProperties } from 'react'
import { dustMs, ROW_STEP, specksFor } from '../dust'
import { useStore, type Tab } from '../store'
import { FilePath } from './FilePath'
import { Star } from './Star'

/**
 * Discard, or a stash dropped in the Pop list, after it was confirmed and git did it: each row trembles, is wiped away and leaves as
 * stars, where it was (12-22, as on the landing page). Drawn over the window, because the list — or, with the last file, the whole
 * panel — is already gone. Nothing with 「움직임 줄이기」.
 */
export function Dust({ tab }: { tab: Tab }) {
  const clear = useStore((s) => s.clearDust)
  const d = tab.dust
  useEffect(() => {
    if (!d) return
    const end = Math.max(...d.rows.map((r) => r.at + dustMs(r.n)))
    const h = setTimeout(() => clear(tab.root), Math.max(0, end - Date.now()))
    return () => clearTimeout(h)
  }, [d, tab.root, clear])
  if (!d || document.documentElement.dataset.motion !== 'on') return null
  return (
    <>
      {d.rows.map((r) => (
        <div key={`${r.at}:${r.path}`} className="dust" aria-hidden="true" style={{ left: r.x, top: r.y, width: r.w, height: r.h, '--late': `${r.i * ROW_STEP}s` } as CSSProperties}>
          {/* The same words in the same place as in the list: only then does it look like the row itself trembling. */}
          <div className={r.letter ? 'was fl' : 'was'} style={{ paddingLeft: r.pad }}>
            {r.letter ? <b className={`stl ${r.letter === 'N' ? 'A' : r.letter}`}>{r.letter}</b> : <span className="nm">{r.path}</span>}
            {r.letter && <FilePath path={r.path} />}
          </div>
          {specksFor(r.n).map((s, i) => (
            <span key={i} className="sp" style={{ left: `${s.left}%`, top: `${s.top}%`, '--dx': s.dx, '--dy': s.dy, '--size': s.size, '--late': `${(s.delay + r.i * ROW_STEP).toFixed(2)}s` } as CSSProperties}>
              <Star />
            </span>
          ))}
        </div>
      ))}
    </>
  )
}
