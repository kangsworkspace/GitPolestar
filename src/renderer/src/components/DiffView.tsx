import { Fragment, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import type { WriteAction } from '@shared/commands'
import { buildPatch, changedSpan, changeKeys, diffPath, lineKey, partialOk, splitRows, type DiffLine, type FileDiff, type Hunk } from '@shared/diff'
import { imageType } from '@shared/images'
import { t } from '@shared/i18n'
import { preview } from '../actions'
import { pastItems } from '../menuFiles'
import { copy, popup, SEP } from '../menuKit'
import { useStore, type DiffState, type Tab } from '../store'
import { Icon } from './Icon'
import { ImageDiff } from './ImageDiff'
import { tx } from './Term'

/** Lines drawn before 「나머지 보기」: a huge generated file shouldn't freeze the window. */
const LINE_CAP = 3000

/**
 * One file's diff (M3). Own renderer instead of Monaco — see docs/references.md 「diff」:
 * hunks and lines are git's, so they can be picked for stage / unstage / discard.
 * `wide` = drawn over the graph column; else inside the detail pane. `fixed` = part of a screen that
 * always shows a file (a PR): nothing to close.
 */
export function DiffView({ tab, diff, wide, bare, fixed }: { tab: Tab; diff: DiffState; wide?: boolean; /** Inside another view that has its own header (파일 기록) */ bare?: boolean; fixed?: boolean }) {
  const view = useStore((s) => s.settings.diff) ?? { split: false, wide: false }
  const setView = useStore((s) => s.setDiffView)
  const close = useStore((s) => s.closeDiff)
  const pick = useStore((s) => s.pickLines)
  const run = useStore((s) => s.run)
  const setPreview = useStore((s) => s.setPreview)
  const [all, setAll] = useState(false)
  const f = diff.value
  const req = diff.req
  const work = req.kind === 'work'
  const busy = !!tab.repo?.running
  // Without the white space it is not the file's own diff: no lines of it can be staged.
  const ws = !!view.ws && !bare && !fixed
  const canPick = work && !!f && partialOk(f) && !req.untracked && !ws
  const split = view.split && wide
  const sel = useMemo(() => new Set(diff.sel), [diff.sel])

  const hover = (a: WriteAction | null, label?: string) => ({
    onMouseEnter: () => setPreview(a ? preview(a) : null, label),
    onMouseLeave: () => setPreview(null)
  })
  const act = (a: WriteAction | null) => () => a && !busy && void run(tab.root, a)

  /** The write for some lines of this file. Unstaged → stage / discard; staged → unstage. */
  const patchAction = (keys: Set<string> | undefined, mode: 'stage' | 'unstage' | 'discard', what: string): WriteAction | null => {
    if (!f) return null
    const patch = buildPatch(f, keys, mode !== 'stage')
    if (!patch) return null
    return { kind: 'apply', patch, to: mode === 'discard' ? 'worktree' : 'index', reverse: mode !== 'stage', what }
  }

  const path = f ? diffPath(f) : req.path

  /** Right click (12-16): what the buttons do, for the line · hunk under the pointer, and the file itself. */
  const menu = (at?: { hi: number; key?: string; line?: DiffLine }) => (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const staged = req.kind === 'work' && req.staged
    const mode = staged ? 'unstage' : 'stage'
    const item = (label: string, a: WriteAction | null) => ({ label, enabled: !!a && !busy, run: act(a) })
    const picked = !!at?.key && sel.has(at.key)
    const keys = !at?.key ? null : picked ? sel : at.line?.t === ' ' ? null : new Set([at.key])
    const what = t('common.lines', { n: keys?.size ?? 0 })
    const hunk = at && f ? new Set(changeKeys(f, at.hi)) : null
    const text = window.getSelection()?.toString() || at?.line?.text
    void popup([
      ...(canPick && keys
        ? [
            item(picked ? t(staged ? 'diff.unstageLines' : 'diff.stageLines', { n: keys.size }) : t(staged ? 'diff.menu.unstageLine' : 'diff.menu.stageLine'), patchAction(keys, mode, what)),
            ...(staged ? [] : [item(t(picked ? 'diff.discardLines' : 'diff.menu.discardLine'), patchAction(keys, 'discard', what))])
          ]
        : []),
      SEP,
      ...(canPick && hunk
        ? [
            item(t(staged ? 'diff.unstageHunk' : 'diff.stageHunk'), patchAction(hunk, mode, `hunk ${at!.hi + 1}`)),
            ...(staged ? [] : [item(`${t('diff.discardHunk')}…`, patchAction(hunk, 'discard', `hunk ${at!.hi + 1}`))])
          ]
        : []),
      SEP,
      ...(text ? [copy(t(window.getSelection()?.toString() ? 'common.copy' : 'diff.menu.copyLine'), text)] : []),
      copy(t('file.menu.copyPath'), path),
      SEP,
      ...(req.kind === 'range' ? [] : pastItems(tab, path, { rev: req.kind === 'commit' ? req.hash : undefined, fresh: req.kind === 'work' && req.untracked, gone: f?.status === 'D' })),
      SEP,
      { label: t('common.openEditor'), run: () => void window.tail.openEditor(tab.root, path, at?.line?.new ?? (at && f?.hunks[at.hi]?.newStart)) }
    ])
  }
  const head = (
    <div className="dfh">
      <Icon name="diff" small />
      <span className="dfp mono" title={path}>
        {f?.status === 'R' && f.oldPath ? `${f.oldPath} → ` : ''}
        {path}
      </span>
      {f && !f.binary && (
        <span className="dfn mono">
          <span className="ad">+{f.adds}</span> <span className="de">−{f.dels}</span>
        </span>
      )}
      <span className="sp" />
      {work && <span className="dtag">{req.untracked ? t('diff.newFile') : req.staged ? tx('commit.staged') : t('diff.worktree')}</span>}
      {req.kind === 'range' && req.label && (
        <span className="dtag mono" title={`git diff ${req.base.slice(0, 7)}...${req.tip.slice(0, 7)}`}>
          {req.label}
        </span>
      )}
      {!fixed && !wide && !f?.binary && (
        <button className={ws ? 'ib wsb on' : 'ib wsb'} aria-pressed={ws} aria-label={t('diff.ws')} title={`${t('diff.ws')} · git diff -w`} onClick={() => setView({ ws: !ws })}>
          ␣
        </button>
      )}
      {!fixed && wide && !f?.binary && (
        <span className="seg">
          <button className={ws ? 'on' : ''} aria-pressed={ws} title="git diff -w" onClick={() => setView({ ws: !ws })}>
            {t('diff.ws')}
          </button>
        </span>
      )}
      {wide && (
        <span className="seg" role="group" aria-label={t('diff.view')}>
          <button className={split ? '' : 'on'} onClick={() => setView({ split: false })}>
            {t('diff.inline')}
          </button>
          <button className={split ? 'on' : ''} onClick={() => setView({ split: true })}>
            {t('diff.split')}
          </button>
        </span>
      )}
      {work && !req.staged && (
        <button
          className="ib"
          title={t('common.openEditor')}
          aria-label={t('common.openEditor')}
          onClick={() => void window.tail.openEditor(tab.root, req.path, f?.hunks[0]?.newStart)}
        >
          <Icon name="file" small />
        </button>
      )}
      {req.kind !== 'range' && <button
        className="ib"
        title={wide ? t('diff.narrow') : t('diff.wide')}
        aria-label={wide ? t('diff.narrow.aria') : t('diff.wide.aria')}
        onClick={() => setView({ wide: !wide })}
      >
        <Icon name={wide ? 'sidebar' : 'eye'} small />
      </button>}
      {!fixed && <button className="ib" title={t('common.closeEsc')} aria-label={t('diff.close')} onClick={() => close(tab.root)}>
        <Icon name="x" small />
      </button>}
    </div>
  )

  let body: ReactNode
  if (diff.error) body = <p className="derr">{diff.error}</p>
  else if (f === undefined) body = <p className="dim dpad">{t('common.loading')}</p>
  else if (f === null) body = <p className="dim dpad">{t(ws ? 'diff.wsOnly' : 'common.noChanges')}</p>
  else body = renderBody()

  // File-level actions of an uncommitted file.
  const fileActs: ReactNode = (() => {
    if (!work || (!f && !(ws && f === null))) return null
    const p = req.path
    const n = diff.sel.length
    if (req.staged) {
      const lines = n ? patchAction(sel, 'unstage', t('common.lines', { n })) : null
      return (
        <div className="dfa">
          <button className="btn sm" disabled={busy} onClick={act({ kind: 'unstage', paths: req.from ? [p, req.from] : [p], unborn: !tab.refs?.head.hash })} {...hover({ kind: 'unstage', paths: [p], unborn: false }, t('diff.unstageFile'))}>
            <Icon name="minus" small />
            {tx('diff.unstageFile')}
          </button>
          {canPick && lines && (
            <button className="btn sm pri" disabled={busy} onClick={act(lines)} {...hover(lines, t('diff.unstageLines.tip'))}>
              {tx('diff.unstageLines', { n })}
            </button>
          )}
        </div>
      )
    }
    const stage: WriteAction = { kind: 'stage', paths: [p] }
    const discard: WriteAction = req.untracked ? { kind: 'clean', paths: [p] } : { kind: 'discard', paths: [p] }
    const lines = n ? patchAction(sel, 'stage', t('common.lines', { n })) : null
    const linesOut = n ? patchAction(sel, 'discard', t('common.lines', { n })) : null
    return (
      <div className="dfa">
        <button className="btn sm" disabled={busy} onClick={act(stage)} {...hover(stage, t('diff.stageFile'))}>
          <Icon name="plus" small />
          {tx('diff.stageFile')}
        </button>
        {canPick && lines && (
          <>
            <button className="btn sm pri" disabled={busy} onClick={act(lines)} {...hover(lines, t('diff.stageLines.tip'))}>
              {tx('diff.stageLines', { n })}
            </button>
            <button className="btn sm ghost" disabled={busy || !linesOut} onClick={act(linesOut)} {...hover(linesOut, t('diff.discardLines.tip'))}>
              {tx('diff.discardLines')}
            </button>
          </>
        )}
        <button className="btn sm ghost" disabled={busy} onClick={act(discard)} {...hover(discard, t('diff.discardFile.tip'))}>
          {tx('diff.discardFile')}
        </button>
      </div>
    )
  })()

  function renderBody() {
    const file = f as FileDiff
    if (file.binary && imageType(path) && !fixed) return <ImageDiff key={`${tab.root}:${path}`} root={tab.root} req={req} file={file} />
    if (file.binary) return <p className="dim dpad">{t('diff.binary')}</p>
    const notes: string[] = []
    if (file.status === 'R') notes.push(t('diff.renamed', { more: file.similarity !== undefined ? ` · ${file.similarity}%` : '' }))
    if (file.oldMode && file.newMode && file.oldMode !== file.newMode) notes.push(t('diff.mode', { from: file.oldMode, to: file.newMode }))
    if (diff.truncated) notes.push(t('diff.truncated'))
    if (!file.hunks.length) notes.push(t('diff.noContent'))
    let budget = all ? Infinity : LINE_CAP
    let hidden = 0
    return (
      <>
        {notes.length > 0 && <p className="dfnote">{notes.join(' · ')}</p>}
        <div className={split ? 'dft sbs' : 'dft'} role="table" aria-label={`${path} diff`}>
          {file.hunks.map((h, hi) => {
            if (budget <= 0) {
              hidden += h.lines.length
              return null
            }
            const shown = Math.min(h.lines.length, budget)
            budget -= shown
            if (shown < h.lines.length) hidden += h.lines.length - shown
            return <Fragment key={hi}>{renderHunk(h, hi, shown)}</Fragment>
          })}
        </div>
        {hidden > 0 && (
          <button className="lnk dmore" onClick={() => setAll(true)}>
            {t('diff.showRest', { n: hidden.toLocaleString() })}
          </button>
        )}
      </>
    )
  }

  function renderHunk(h: Hunk, hi: number, limit: number) {
    const file = f as FileDiff
    const keys = new Set(changeKeys(file, hi))
    const hunkSel = canPick ? patchAction(keys, req.kind === 'work' && req.staged ? 'unstage' : 'stage', `hunk ${hi + 1}`) : null
    const hunkOut = canPick && req.kind === 'work' && !req.staged ? patchAction(keys, 'discard', `hunk ${hi + 1}`) : null
    const lines = h.lines.slice(0, limit)
    const pairs = pairSpans(h)
    return (
      <>
        <div className="dhk" role="row" onContextMenu={menu({ hi })}>
          <span className="mono">
            @@ −{h.oldStart},{h.oldLines} +{h.newStart},{h.newLines} @@ <span className="dim">{h.section}</span>
          </span>
          <span className="sp" />
          {hunkSel && (
            <button className="hbtn" title={t(req.kind === 'work' && req.staged ? 'diff.unstageHunk' : 'diff.stageHunk')} disabled={busy} onClick={act(hunkSel)} {...hover(hunkSel, t(req.kind === 'work' && req.staged ? 'diff.unstageHunk' : 'diff.stageHunk'))}>
              {tx(req.kind === 'work' && req.staged ? 'diff.unstageHunk' : 'diff.stageHunk')}
            </button>
          )}
          {hunkOut && (
            <button className="hbtn ghost" title={t('diff.discardHunk')} disabled={busy} onClick={act(hunkOut)} {...hover(hunkOut, t('diff.discardHunk'))}>
              {tx('common.discardAsk')}
            </button>
          )}
          {canPick && (
            <button className="hbtn ghost" onClick={() => pick(tab.root, { set: diff.sel.some((k) => keys.has(k)) ? diff.sel.filter((k) => !keys.has(k)) : [...diff.sel, ...keys] })}>
              {diff.sel.some((k) => keys.has(k)) ? t('diff.unpickLines') : t('diff.pickLines')}
            </button>
          )}
        </div>
        {split
          ? splitRows({ ...h, lines }).map((r, i) => (
              <div className="dl2" role="row" key={i}>
                {cell(r.left, r.li === undefined ? undefined : lineKey(hi, r.li), 'l', r.li === undefined ? undefined : pairs.get(r.li))}
                {cell(r.right, r.ri === undefined ? undefined : lineKey(hi, r.ri), 'r', r.ri === undefined ? undefined : pairs.get(r.ri))}
              </div>
            ))
          : lines.map((l, li) => row(l, lineKey(hi, li), pairs.get(li)))}
      </>
    )
  }

  function clickLine(k: string, l: DiffLine, shift: boolean) {
    if (!canPick || l.t === ' ') return
    pick(tab.root, shift ? { range: k } : { toggle: k })
  }

  function row(l: DiffLine, k: string, span?: [number, number]) {
    const on = sel.has(k)
    const cls = ['dl', l.t === '+' ? 'add' : l.t === '-' ? 'del' : '', on ? 'pick' : '', canPick && l.t !== ' ' ? 'pk' : ''].filter(Boolean).join(' ')
    return (
      <div key={k} className={cls} role="row" onClick={(e) => clickLine(k, l, e.shiftKey)} onContextMenu={menu({ hi: hunkOf(k), key: k, line: l })} aria-selected={on || undefined}>
        <span className="no">{l.old ?? ''}</span>
        <span className="no">{l.new ?? ''}</span>
        <span className="sn">{l.t === ' ' ? '' : l.t === '+' ? '+' : '−'}</span>
        <Text text={l.text} span={span} noEol={l.noEol} />
      </div>
    )
  }

  function cell(line: DiffLine | undefined, k: string | undefined, side: 'l' | 'r', span?: [number, number]) {
    if (!line) return <div className="dc empty" />
    const on = !!k && sel.has(k)
    const kind = line.t === '+' ? 'add' : line.t === '-' ? 'del' : ''
    return (
      <div
        className={['dc', kind, on ? 'pick' : '', canPick && line.t !== ' ' ? 'pk' : ''].filter(Boolean).join(' ')}
        onClick={(e) => k && clickLine(k, line, e.shiftKey)}
        onContextMenu={k ? menu({ hi: hunkOf(k), key: k, line }) : undefined}
      >
        <span className="no">{side === 'l' ? line.old : line.new}</span>
        <Text text={line.text} span={span} noEol={line.noEol} />
      </div>
    )
  }

  return (
    <section className={wide ? 'diffv wide' : 'diffv'} aria-label="diff" onContextMenu={menu()}>
      {!bare && head}
      {fileActs}
      <div className="dfb">{body}</div>
    </section>
  )
}

const hunkOf = (key: string) => Number(key.split(':')[0])

function Text({ text, span, noEol }: { text: string; span?: [number, number]; noEol?: boolean }) {
  const shown = text.replace(/\t/g, '    ')
  return (
    <span className="tx">
      {span ? (
        <Fragment>
          {shown.slice(0, span[0])}
          <mark>{shown.slice(span[0], span[1])}</mark>
          {shown.slice(span[1])}
        </Fragment>
      ) : (
        shown
      )}
      {noEol && <span className="eol" title={t('diff.noEol')}>⏎̸</span>}
    </span>
  )
}

/** For each '-' / '+' line paired with its counterpart, the changed span to highlight (word-level light). */
function pairSpans(h: Hunk): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>()
  for (const r of splitRows(h)) {
    if (r.li === undefined || r.ri === undefined || r.li === r.ri) continue
    const a = h.lines[r.li].text.replace(/\t/g, '    ')
    const b = h.lines[r.ri].text.replace(/\t/g, '    ')
    const s = changedSpan(a, b)
    if (!s) continue
    out.set(r.li, [s[0], s[1]])
    out.set(r.ri, [s[0], s[2]])
  }
  return out
}
