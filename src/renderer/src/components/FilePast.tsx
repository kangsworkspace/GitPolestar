import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { t } from '@shared/i18n'
import type { BlameLine, FileRev } from '@shared/types'
import { shortDate, shortHash } from '../format'
import { copy, popup, SEP, type Entry } from '../menuKit'
import { useStore, type DiffState, type FileView, type Tab } from '../store'
import { DiffView } from './DiffView'
import { Icon } from './Icon'
import { tx } from './Term'
import '../past.css'

/** One file over time, in the middle (우클릭, 12-16): the commits that changed it, or who wrote each line. */
export function FilePast({ tab, file }: { tab: Tab; file: FileView }) {
  const openFile = useStore((s) => s.openFile)
  const tabs: { mode: FileView['mode']; key: 'file.log' | 'file.blame' }[] = [
    { mode: 'log', key: 'file.log' },
    { mode: 'blame', key: 'file.blame' }
  ]
  return (
    <section className="diffv wide past" aria-label={t(file.mode === 'log' ? 'file.log' : 'file.blame')}>
      <div className="dfh">
        <Icon name={file.mode === 'log' ? 'clock' : 'user'} small />
        <span className="dfp mono" title={file.path}>
          {file.path}
        </span>
        {file.rev && <span className="dtag mono">{shortHash(file.rev)}</span>}
        <span className="sp" />
        <span className="seg" role="group" aria-label={t('diff.view')}>
          {tabs.map((x) => (
            <button key={x.mode} className={file.mode === x.mode ? 'on' : ''} aria-pressed={file.mode === x.mode} onClick={() => openFile(tab.root, { ...file, mode: x.mode })}>
              {tx(x.key)}
            </button>
          ))}
        </span>
        <button className="ib" title={t('common.closeEsc')} aria-label={t('file.close')} onClick={() => openFile(tab.root, undefined)}>
          <Icon name="x" small />
        </button>
      </div>
      {file.mode === 'log' ? <Log tab={tab} file={file} /> : <Blame tab={tab} file={file} />}
    </section>
  )
}

/** What a commit offers here; the rest is on its row in the graph. */
function revItems(tab: Tab, hash: string): Entry[] {
  return [
    { label: t('file.menu.goTo'), run: () => void useStore.getState().reveal(tab.root, hash) },
    SEP,
    copy(t('commit.menu.copyHash'), hash)
  ]
}

/** Read again when the repository changed (tab.gen); an answer that comes too late is dropped. */
function useRead<T>(read: () => Promise<{ ok: true; value: T } | { ok: false; error: string }>, key: string): { value?: T; error?: string } {
  const [got, setGot] = useState<{ value?: T; error?: string }>({})
  useEffect(() => {
    let live = true
    void read().then((r) => live && setGot(r.ok ? { value: r.value } : { error: r.error }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return got
}

function Log({ tab, file }: { tab: Tab; file: FileView }) {
  const { value: revs, error } = useRead<FileRev[]>(() => window.tail.fileLog(tab.root, file.path, file.rev), `${tab.root}:${file.path}:${file.rev}:${tab.gen}`)
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const rev = revs?.[Math.min(at, revs.length - 1)]
  const [diff, setDiff] = useState<DiffState>()
  useEffect(() => {
    if (!rev) return
    let live = true
    const req = { kind: 'commit' as const, hash: rev.hash, path: rev.path, from: rev.from }
    setDiff({ req, sel: [] })
    void window.tail.diff(tab.root, req).then((r) => live && setDiff(r.ok ? { req, sel: [], value: r.value.file, truncated: r.value.truncated } : { req, sel: [], error: r.error }))
    return () => {
      live = false
    }
  }, [tab.root, rev?.hash, rev?.path])
  useEffect(() => list.current?.focus(), [!!revs])
  useEffect(() => {
    // Braces on purpose: scrollIntoView returns a promise now, and an effect may not.
    void list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  if (error) return <p className="derr dpad">{error}</p>
  if (!revs) return <p className="dim dpad">{t('common.loading')}</p>
  if (!revs.length) return <p className="dim dpad">{t('file.noLog')}</p>
  const key = (e: KeyboardEvent) => {
    const d = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[e.key]
    if (!d) return
    e.preventDefault()
    setAt((i) => Math.max(0, Math.min(revs.length - 1, i + d)))
  }
  const menu = (e: MouseEvent, r: FileRev, i: number) => {
    e.preventDefault()
    setAt(i)
    void popup([
      ...revItems(tab, r.hash),
      SEP,
      {
        label: t('file.blame'),
        enabled: r.status !== 'D',
        run: () => useStore.getState().openFile(tab.root, { path: r.path, mode: 'blame', rev: r.hash })
      },
      {
        label: t('file.menu.restore'),
        // Only under the name it has now: an old name would come back as another file.
        enabled: r.status !== 'D' && r.path === file.path,
        run: () =>
          void useStore.getState().run(tab.root, { kind: 'restore-file', hash: r.hash, path: r.path, dirty: !!tab.status?.files.some((f) => f.path === r.path && f.kind !== 'ignored') })
      }
    ])
  }
  return (
    <div className="pastb">
      <ul className="revs" ref={list} role="listbox" tabIndex={0} aria-label={t('file.log')} onKeyDown={key}>
        {revs.map((r, i) => (
          <li
            key={r.hash}
            role="option"
            aria-selected={r === rev}
            className={r === rev ? 'on' : ''}
            title={`${r.subject}\n${r.author} · ${shortHash(r.hash)}${r.path === file.path ? '' : `\n${r.path}`}`}
            onClick={() => setAt(i)}
            onDoubleClick={() => void useStore.getState().reveal(tab.root, r.hash)}
            onContextMenu={(e) => menu(e, r, i)}
          >
            <span className="rsub">{r.subject}</span>
            <span className="rby">
              {r.author} · {shortDate(r.time)}
              <span className="mono">{shortHash(r.hash)}</span>
            </span>
          </li>
        ))}
      </ul>
      {diff && <DiffView tab={tab} diff={diff} wide bare />}
    </div>
  )
}

function Blame({ tab, file }: { tab: Tab; file: FileView }) {
  const { value: lines, error } = useRead<BlameLine[]>(() => window.tail.blame(tab.root, file.path, file.rev), `${tab.root}:${file.path}:${file.rev}:${tab.gen}`)
  const box = useRef<HTMLDivElement>(null)
  // Row height comes from the theme (--rh-blame = the diff's line), so it is measured, not written here.
  const [h, setH] = useState(0)
  const probe = useRef<HTMLDivElement>(null)
  useEffect(() => setH(probe.current?.getBoundingClientRect().height ?? 0), [!!lines])
  const virt = useVirtualizer({ count: lines?.length ?? 0, getScrollElement: () => box.current, estimateSize: () => h || 1, overscan: 30, enabled: h > 0 })
  useEffect(() => virt.measure(), [h, virt])
  useEffect(() => box.current?.focus(), [!!lines])

  if (error) return <p className="derr dpad">{error}</p>
  if (!lines) return <p className="dim dpad">{t('common.loading')}</p>
  if (!lines.length) return <p className="dim dpad">{t('common.noChanges')}</p>
  const go = (l: BlameLine) => l.hash && void useStore.getState().reveal(tab.root, l.hash)
  const menu = (e: MouseEvent, l: BlameLine) => {
    e.preventDefault()
    const text = window.getSelection()?.toString() || l.text
    void popup([...(l.hash ? revItems(tab, l.hash) : []), copy(t('diff.menu.copyLine'), text), SEP, { label: t('common.openEditor'), run: () => void window.tail.openEditor(tab.root, file.path, l.line) }])
  }
  return (
    <div className="blame" ref={box} tabIndex={0} role="table" aria-label={t('file.blame')}>
      <div className="bl probe" ref={probe} aria-hidden="true">
        <span className="btx">0</span>
      </div>
      <div className="bls" style={{ height: virt.getTotalSize() }}>
        {virt.getVirtualItems().map((it) => {
          const l = lines[it.index]
          // Who and when once per run of lines from the same commit.
          const first = it.index === 0 || lines[it.index - 1].hash !== l.hash
          return (
            <div key={it.index} className={['bl', first && 'first', !l.hash && 'fresh'].filter(Boolean).join(' ')} role="row" style={{ transform: `translateY(${it.start}px)` }} onContextMenu={(e) => menu(e, l)}>
              <button className="bwho" tabIndex={-1} disabled={!l.hash} title={l.hash ? `${l.subject}\n${l.author} · ${shortHash(l.hash)}` : undefined} onClick={() => go(l)}>
                {first && (
                  <>
                    <span className="bau">{l.hash ? l.author : t('file.notCommitted')}</span>
                    {l.hash && <span className="bat">{shortDate(l.time)}</span>}
                  </>
                )}
              </button>
              <span className="no">{l.line}</span>
              <span className="btx">{l.text.replace(/\t/g, '    ')}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
