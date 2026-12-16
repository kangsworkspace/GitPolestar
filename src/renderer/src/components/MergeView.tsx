import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  buildResult,
  conflicts,
  isLineMergeable,
  pickedLines,
  quickPick,
  remaining,
  resultRows,
  sideState,
  swapOrder,
  toggleLine,
  toggleSide,
  type BlobInfo,
  type Chunk,
  type ChunkPick,
  type ConflictState,
  type Quick,
  type Side,
  type ThreeWay,
  withPicks
} from '@shared/conflict'
import { t } from '@shared/i18n'
import { conflictFiles, keepFile, takeWhole, useConflict, type MergeEdit } from '../conflict'
import { useStore, type Tab } from '../store'
import { Band } from './Band'
import { Icon } from './Icon'

/** Same-text runs longer than this are folded in the top panes (first and last CONTEXT lines stay). */
const FOLD = 8
const CONTEXT = 3

/**
 * The 3-way merge view (M4a): mine | incoming on top, the result below.
 * Hunk boxes · line boxes · both (in the order picked) · nothing · edit the result by hand.
 * F7 / ⇧F7 move between conflicts, 1 · 2 · 3 · 0 pick for the focused one, ⌘S saves (+ git add).
 */
export function MergeView({ tab }: { tab: Tab }) {
  const m = useConflict((s) => s.merge[tab.root])
  const r = useConflict((s) => s.repos[tab.root])
  const st = useConflict.getState
  const root = tab.root
  const c = r?.c
  const wrap = useRef<HTMLDivElement>(null)
  // 「편집기에서 열기」 (M5): the file sent to the editor — 「편집기 내용으로 해결됨」 shows for it.
  const [ext, setExt] = useState<{ path: string; error?: string; markers?: boolean } | null>(null)

  // Keys (not while typing in the result).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (document.activeElement as HTMLElement | null)?.tagName === 'TEXTAREA'
      if (e.key === 's' && e.metaKey) {
        e.preventDefault()
        void st().save(root)
        return
      }
      if (e.key === 'F7') {
        e.preventDefault()
        st().move(root, e.shiftKey ? -1 : 1)
        return
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      const q: Record<string, Quick> = { '1': 'mine', '2': 'incoming', '3': 'both', '0': 'none' }
      const cur = st().merge[root]
      if (q[e.key] && cur?.picks.length && cur.edited === undefined) {
        e.preventDefault()
        st().setPick(root, cur.focus, (p) => quickPick(p, q[e.key]))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [root, st])

  // Keep the focused conflict in view in all three panes.
  useEffect(() => {
    if (!m) return
    wrap.current?.querySelectorAll(`[data-c="${m.focus}"]`).forEach((el) => el.scrollIntoView({ block: 'nearest' }))
  }, [m?.focus, m?.doc])

  if (!m || !c) return null
  const files = conflictFiles(tab, r)
  const open = files.filter((f) => !f.resolved)
  const idx = open.findIndex((f) => f.path === m.path)
  const slash = m.path.lastIndexOf('/')
  const doc = m.doc
  const w = doc?.merged
  const left = w ? remaining(m.picks) : 0
  const count = m.picks.length
  const sent = ext?.path === m.path
  const openEditor = async () => {
    // What is picked so far (or the hand-edited result) goes into the file, the rest as markers.
    const labels = { mine: c.mine.name || 'mine', incoming: c.incoming.name || 'incoming' }
    const content = w ? (m.edited !== undefined ? m.edited : m.picks.some((p) => p.decided) ? withPicks(w, m.picks, labels) : null) : null
    const r = await window.tail.editConflict(root, m.path, content)
    setExt({ path: m.path, error: r.ok ? undefined : r.error })
  }
  const takeEditor = async () => {
    const markers = await window.tail.conflictMarkers(root, m.path)
    if (markers) setExt({ path: m.path, error: t('merge.markersLeft'), markers: true })
    else if (markers === false) {
      setExt(null)
      keepFile(root, m.path)
    }
  }

  return (
    <section className="merge" ref={wrap} aria-label={t('merge.aria', { path: m.path })}>
      <Band tab={tab} />
      <div className="mvh">
        <button className="btn sm ghost" onClick={() => st().closeMerge(root)} title={t('merge.back.tip')}>
          <Icon name="chevron-right" small className="flip" />
          {t('merge.back')}
        </button>
        <span className="mfile mono" title={m.path}>
          <Icon name="file" small />
          {m.path.slice(0, slash + 1)}
          <b>{m.path.slice(slash + 1)}</b>
          <span className="mute">
            · {t('merge.fileOf', { i: idx + 1 || '–', n: open.length })}
          </span>
        </span>
        <span className="sp" />
        {doc && doc.kind === 'text' && (
          <button
            className="btn sm ghost"
            onClick={() => void openEditor()}
            title={m.edited !== undefined || m.picks.some((p) => p.decided) ? t('merge.editor.tip') : undefined}
          >
            <Icon name="file" small />
            {t('common.openEditor')}
          </button>
        )}
        {sent && !ext?.error && (
          <button className="btn sm" onClick={() => void takeEditor()} title="git add">
            <Icon name="check" small />
            {t('merge.editor.done')}
          </button>
        )}
        {w && count > 0 && (
          <span className="mnav">
            <span className="cnt">
              {t('merge.count', { n: count })} · <b>{left}</b> {t('conflict.panel.left')}
            </span>
            <button className="btn sm ghost" onClick={() => st().move(root, -1)} title={t('merge.prev.tip')} aria-label={t('merge.prev')}>
              ↑
            </button>
            <button className="btn sm ghost" onClick={() => st().move(root, 1)} title={t('merge.next.tip')} aria-label={t('merge.next')}>
              ↓
            </button>
          </span>
        )}
        {doc && isLineMergeable(doc.xy) && (
          <span className="mwhole">
            <button className="btn sm" onClick={() => takeWhole(root, m.path, 'mine')}>
              {t('merge.allMine')}
            </button>
            <button className="btn sm" onClick={() => takeWhole(root, m.path, 'incoming')}>
              {t('merge.allIncoming')}
            </button>
          </span>
        )}
        {w && (m.edited !== undefined || left === 0) && (
          <button className="btn sm pri" onClick={() => void st().save(root)} title="⌘S">
            <Icon name="check" small />
            {t('merge.save')}
          </button>
        )}
      </div>
      {m.problem && <div className="mproblem">{m.problem}</div>}
      {sent && ext?.error && (
        <div className="mproblem">
          {ext.error}
          {ext.markers && (
            <button className="btn sm ghost" onClick={() => void takeEditor()}>
              {t('merge.checkAgain')}
            </button>
          )}
        </div>
      )}
      {m.error && <div className="mproblem">{m.error}</div>}
      {!doc && !m.error && <div className="mload">{t('common.loading')}</div>}
      {doc && w && <ThreeWayView root={root} m={m} c={c} w={w} />}
      {doc && !w && <WholeCards root={root} path={m.path} xy={doc.xy} c={c} mine={doc.mine} incoming={doc.incoming} binary={doc.kind === 'binary'} />}
    </section>
  )
}

function ThreeWayView({ root, m, c, w }: { root: string; m: MergeEdit; c: ConflictState; w: ThreeWay }) {
  return (
    <>
      <div className="mtop">
        <Pane side="m" c={c} w={w} m={m} root={root} />
        <Pane side="i" c={c} w={w} m={m} root={root} />
      </div>
      <Result root={root} m={m} w={w} />
    </>
  )
}

function Pane({ side, c, w, m, root }: { side: Side; c: ConflictState; w: ThreeWay; m: MergeEdit; root: string }) {
  const setPick = useConflict((s) => s.setPick)
  const setFocus = useConflict((s) => s.setFocus)
  const sd = side === 'm' ? c.mine : c.incoming
  const cls = side === 'm' ? 'mine' : 'inc'
  const out: ReactNode[] = []
  let ci = 0
  w.chunks.forEach((ch, k) => {
    if (ch.k === 'same') {
      out.push(<Same key={`s${k}`} lines={ch.lines} first={k === 0} last={k === w.chunks.length - 1} />)
      return
    }
    const i = ci++
    const p = m.picks[i]
    const lines = side === 'm' ? ch.mine : ch.inc
    const state = p ? sideState(p, side) : 'none'
    const cur = m.focus === i
    out.push(
      <div key={`c${k}`} className={['mblock', cls, cur && 'cur', state === 'all' && 'picked'].filter(Boolean).join(' ')} data-c={i} onMouseDown={() => setFocus(root, i)}>
        <div className="mh">
          <button className={`box ${state}`} role="checkbox" aria-checked={state === 'all' ? true : state === 'some' ? 'mixed' : false} aria-label={t('merge.hunk', { i: i + 1, side: side === 'm' ? t('merge.mine') : t('merge.incoming') })} onClick={() => setPick(root, i, (x) => toggleSide(x, side))}>
            {state === 'all' ? <Icon name="check" small /> : state === 'some' ? <i className="dash" /> : null}
          </button>
          <span>{t('merge.conflictN', { i: i + 1 })}</span>
          {cur && <span className="now">{t('merge.now')}</span>}
          <span className="sp" />
          <span className="mute">{lines.length ? t('common.lines', { n: lines.length }) : t('merge.empty')}</span>
        </div>
        {lines.map((text, j) => {
          const on = !!p?.[side][j]
          return (
            <div key={j} className={['ml', 'ch', cls, on && 'pick'].filter(Boolean).join(' ')} onClick={() => setPick(root, i, (x) => toggleLine(x, side, j))}>
              <span className={on ? 'lb on' : 'lb'} role="checkbox" aria-checked={on}>
                {on && <Icon name="check" small />}
              </span>
              <code>{text || ' '}</code>
            </div>
          )
        })}
        {!lines.length && <div className="ml empty">—</div>}
      </div>
    )
  })
  return (
    <div className="mpane">
      <div className={`mph ${cls}`}>
        <i />
        {side === 'm' ? t('merge.myBranch') : t('merge.incoming')} <b className="mono">{sd.name}</b>
        {sd.hash && <span className="mute mono">{sd.hash.slice(0, 7)}</span>}
        <span className="sp" />
        <span className="mute mono" title={`git ${sd.stage === 2 ? '--ours' : '--theirs'} (:${sd.stage}:)`}>
          :{sd.stage}
        </span>
      </div>
      <div className="mcode">{out}</div>
    </div>
  )
}

function Same({ lines, first, last }: { lines: string[]; first: boolean; last: boolean }) {
  const row = (t: string, k: string) => (
    <div key={k} className="ml">
      <span className="lb ghost" />
      <code>{t || ' '}</code>
    </div>
  )
  if (lines.length <= FOLD) return <>{lines.map((t, j) => row(t, String(j)))}</>
  const head = first ? [] : lines.slice(0, CONTEXT)
  const tail = last ? [] : lines.slice(-CONTEXT)
  const hidden = lines.length - head.length - tail.length
  return (
    <>
      {head.map((t, j) => row(t, `h${j}`))}
      <div className="mfold">⋯ {t('common.lines', { n: hidden })}</div>
      {tail.map((t, j) => row(t, `t${j}`))}
    </>
  )
}

function Result({ root, m, w }: { root: string; m: MergeEdit; w: ThreeWay }) {
  const st = useConflict.getState
  const rows = useMemo(() => resultRows(w, m.picks), [w, m.picks])
  const chunks = useMemo(() => conflicts(w), [w])
  const editing = m.edited !== undefined
  const startEdit = () => {
    // Undecided conflicts become git-style markers, so nothing is lost and saving refuses them.
    const text = rows
      .map((r) => {
        if (!('gap' in r)) return r.text
        const ch = chunks[r.gap]
        return [t('merge.marker.mine'), ...ch.mine, '=======', ...ch.inc, t('merge.marker.incoming')].join('\n')
      })
      .join('\n')
    st().setEdited(root, text + (w.finalNewline ? '\n' : ''))
  }
  let n = 0
  const out: ReactNode[] = []
  let ci = 0
  w.chunks.forEach((ch, k) => {
    if (ch.k === 'same') {
      ch.lines.forEach((text, j) =>
        out.push(
          <div key={`${k}-${j}`} className="rl">
            <span className="ln">{++n}</span>
            <code>{text || ' '}</code>
          </div>
        )
      )
      return
    }
    const i = ci++
    const p = m.picks[i]
    if (!p?.decided) {
      out.push(
        <div key={k} className={m.focus === i ? 'rgap cur' : 'rgap'} data-c={i} onMouseDown={() => st().setFocus(root, i)}>
          <span className="gl">
            <Icon name="warn" small />
            {t('merge.conflictN', { i: i + 1 })}
          </span>
          <span className="sp" />
          <span className="qk">
            <QuickBtn root={root} i={i} how="mine" label={t('merge.mine')} k="1" />
            <QuickBtn root={root} i={i} how="incoming" label={t('merge.incoming')} k="2" />
            <QuickBtn root={root} i={i} how="both" label={t('merge.both')} k="3" />
          </span>
        </div>
      )
      return
    }
    const lines = pickedLines(ch, p)
    out.push(<PickHead key={`h${k}`} root={root} i={i} p={p} ch={ch} cur={m.focus === i} empty={!lines.length} />)
    lines.forEach((l, j) =>
      out.push(
        <div key={`${k}-${j}`} className={`rl from ${l.from === 'm' ? 'mine' : 'inc'}`}>
          <span className="ln">{++n}</span>
          <code>{l.text || ' '}</code>
        </div>
      )
    )
  })
  return (
    <div className={editing ? 'mres editing' : 'mres'}>
      <div className="mph res">
        <b>{t('merge.result')}</b>
        <span className="sp" />
        {editing ? (
          <>
            <button className="btn sm ghost" onClick={() => st().setEdited(root, undefined)}>
              {t('merge.backToPicks')}
            </button>
          </>
        ) : (
          <button className="btn sm" onClick={startEdit}>
            {t('merge.edit')}
          </button>
        )}
        <span className="legend">
          <i className="mine" />
          {t('merge.mine')}
          <i className="inc" />
          {t('merge.incoming')}
        </span>
      </div>
      {editing ? (
        <textarea className="rta mono" value={m.edited} spellCheck={false} autoFocus onChange={(e) => st().setEdited(root, e.target.value)} aria-label={t('merge.edit.aria')} />
      ) : (
        <div className="rcode">{out}</div>
      )}
    </div>
  )
}

function QuickBtn({ root, i, how, label, k }: { root: string; i: number; how: Quick; label: string; k: string }) {
  return (
    <button className="btn sm" title={k} onClick={() => useConflict.getState().setPick(root, i, (p) => quickPick(p, how))}>
      {label}
    </button>
  )
}

function PickHead(p: { root: string; i: number; p: ChunkPick; ch: Extract<Chunk, { k: 'conflict' }>; cur: boolean; empty?: boolean }) {
  const st = useConflict.getState
  const m = p.p.m.filter(Boolean).length
  const inc = p.p.i.filter(Boolean).length
  const all = (a: boolean[]) => a.length > 0 && a.every(Boolean)
  const name = (s: Side, nOn: number, arr: boolean[]) => {
    const who = s === 'm' ? t('merge.mine') : t('merge.incoming')
    return all(arr) ? who : `${who} ${t('common.lines', { n: nOn })}`
  }
  const parts = (p.p.first === 'm' ? (['m', 'i'] as Side[]) : (['i', 'm'] as Side[]))
    .filter((s) => (s === 'm' ? m : inc) > 0)
    .map((s) => name(s, s === 'm' ? m : inc, s === 'm' ? p.p.m : p.p.i))
  return (
    <div className={p.cur ? 'rhd cur' : 'rhd'} data-c={p.i} onMouseDown={() => st().setFocus(p.root, p.i)}>
      <span>
        {t('merge.conflictN', { i: p.i + 1 })} · {p.empty || !parts.length ? t('merge.emptied') : parts.join(' + ')}
      </span>
      <span className="sp" />
      {m > 0 && inc > 0 && (
        <button className="btn sm ghost" title={t('merge.swap')} aria-label={t('merge.swap')} onClick={() => st().setPick(p.root, p.i, swapOrder)}>
          ⇅
        </button>
      )}
      {!p.empty && (
        <button className="btn sm ghost" onClick={() => st().setPick(p.root, p.i, (x) => quickPick(x, 'none'))}>
          {t('merge.clear')}
        </button>
      )}
      {p.empty && (
        <button className="btn sm ghost" onClick={() => st().setPick(p.root, p.i, (x) => ({ ...quickPick(x, 'none'), decided: false }))}>
          {t('merge.pickAgain')}
        </button>
      )}
    </div>
  )
}

/** Binary · delete / add-only conflicts: two cards, one choice. */
function WholeCards(p: { root: string; path: string; xy: string; c: ConflictState; mine: BlobInfo | null; incoming: BlobInfo | null; binary: boolean }) {
  const run = useStore((s) => s.run)
  const setPreview = useStore((s) => s.setPreview)
  const card = (side: 'mine' | 'incoming', b: BlobInfo | null) => {
    const sd = side === 'mine' ? p.c.mine : p.c.incoming
    const cls = side === 'mine' ? 'mine' : 'inc'
    const gone = !b
    const label = gone ? t('merge.delete') : p.binary ? t('merge.useThis') : p.mine && p.incoming ? t('merge.useAllThis') : t('merge.keepModified')
    const act = () => {
      if (gone) return void run(p.root, { kind: 'resolve-delete', path: p.path })
      if (p.mine && p.incoming) return takeWhole(p.root, p.path, side)
      keepFile(p.root, p.path)
    }
    return (
      <div className={`pcard ${cls}`}>
        <div className="pch">
          <i />
          {gone ? `${t('merge.delete')} · ` : p.mine && p.incoming ? '' : `${t('merge.keep')} · `}
          {side === 'mine' ? t('merge.myBranch') : t('merge.incoming')} <b className="mono">{sd.name}</b> {t('merge.cardSide')}
        </div>
        {gone ? (
          <div className="pcb empty">
            <Icon name="x" />
            <span>{t('common.none')}</span>
          </div>
        ) : b!.binary ? (
          <div className="pcb bin">
            <Icon name="file" />
            <span className="mono">
              {t('merge.bytes', { n: b!.size.toLocaleString() })} · {b!.hash.slice(0, 7)}
            </span>
          </div>
        ) : (
          <pre className="pcb mono">{b!.head}</pre>
        )}
        <div className="pcf">
          <span className="sp" />
          <button
            className="btn sm pri"
            onClick={act}
            onMouseEnter={() => setPreview(gone ? `git rm -- ${p.path}` : p.mine && p.incoming ? `git checkout ${(side === 'mine' ? p.c.mine.stage : p.c.incoming.stage) === 2 ? '--ours' : '--theirs'} -- ${p.path}` : `git add -- ${p.path}`, label)}
            onMouseLeave={() => setPreview(null)}
          >
            {label}
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="mcards">
      <div className="pickgrid">
        {card('mine', p.mine)}
        {card('incoming', p.incoming)}
      </div>
    </div>
  )
}

export { buildResult }
