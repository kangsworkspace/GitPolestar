import { useMemo, type CSSProperties } from 'react'
import { t } from '@shared/i18n'
import type { ChangedFile } from '@shared/types'
import { colorVar } from '../graph/render'
import { chipsFor, firstLine, fullDate, shortHash } from '../format'
import { branchMenu, stashMenu } from '../menus'
import { commitFileMenu } from '../menuFiles'
import { fileKeys } from '../keys'
import { Compare } from './Compare'
import { useStore, WIP, type Tab } from '../store'
import { Chips } from './Chips'
import { CommitPanel } from './CommitPanel'
import { ConflictPanel } from './ConflictPanel'
import { useConflict } from '../conflict'
import { DiffSlot } from './DiffSlot'
import { Icon } from './Icon'
import { WorkStrip } from './WorkStrip'
import { tx } from './Term'

/** The right pane: the 「바뀐 파일」 strip, then what is selected. */
export function Detail(p: { tab: Tab; laneCount: number }) {
  return (
    <div className="rpane">
      <WorkStrip tab={p.tab} />
      <Selected {...p} />
    </div>
  )
}

function Selected({ tab, laneCount }: { tab: Tab; laneCount: number }) {
  const select = useStore((s) => s.select)
  const reveal = useStore((s) => s.reveal)
  const toggleDiff = useStore((s) => s.toggleDiff)
  const wide = useStore((s) => !!s.settings.diff?.wide)
  const sel = tab.selected
  const stopped = useConflict((s) => !!s.repos[tab.root]?.c)

  if (!sel) return <aside className="detail empty-detail" />
  // While stopped on conflicts the uncommitted row is the conflict list (M4a).
  if (sel === WIP) return stopped ? <ConflictPanel tab={tab} /> : <CommitPanel tab={tab} />

  const idx = tab.index.get(sel)
  const commit = idx === undefined ? undefined : tab.list[idx]
  const color = idx === undefined ? 'var(--mute)' : colorVar(tab.rows[idx].color, laneCount)
  const d = tab.detail?.hash === sel ? tab.detail : undefined
  const v = d?.value

  if (tab.compare?.hash === sel) return <Compare tab={tab} compare={tab.compare} wide={wide} />

  if (commit?.stash) return <StashDetail tab={tab} hash={sel} stashRef={commit.stash} subject={commit.subject} files={v?.files} wide={wide} />

  return (
    <aside className="detail" aria-live="polite">
      <div className="dh">
        <span className="hash mono sel-text" title={sel}>
          {shortHash(sel)}
        </span>
        <span className="sp" />
        <button className="ib" title={t('common.terminal')} aria-label={t('common.terminal')} onClick={() => void window.tail.openTerminal(tab.root)}>
          <Icon name="terminal" small />
        </button>
      </div>
      <h2 className="dsum">{v ? firstLine(v.message) : commit?.subject}</h2>
      {v?.message.includes('\n') && <pre className="dbody">{v.message.slice(v.message.indexOf('\n') + 1).trim()}</pre>}
      {commit && <DetailChips refs={commit.refs} tab={tab} color={color} />}
      {d?.error && <p className="derr">{d.error}</p>}
      {v && (
        <>
          <dl className="kv">
            <dt>{t('detail.author')}</dt>
            <dd>
              <i className="av" style={{ '--c': color } as CSSProperties}>
                {v.author.slice(0, 1).toLowerCase()}
              </i>
              <span title={`${v.author} <${v.email}>`}>
                {v.author} · {fullDate(v.authorTime)}
              </span>
            </dd>
            <dt>{t('detail.commit')}</dt>
            <dd className="mono sel-text">{v.hash}</dd>
            {(v.committer !== v.author || v.commitTime !== v.authorTime) && (
              <>
                <dt>{t('detail.committer')}</dt>
                <dd>
                  {v.committer} · {fullDate(v.commitTime)}
                </dd>
              </>
            )}
            <dt>{t('detail.parent')}</dt>
            <dd className="mono">
              {v.parents.length === 0 && t('common.none')}
              {v.parents.map((p) => (
                <button key={p} className="lnk mono" onClick={async () => {
                  if (!(await reveal(tab.root, p))) await select(tab.root, p)
                }}>
                  {shortHash(p)}
                </button>
              ))}
            </dd>
          </dl>
          <div className="dsec">
            <span title={v.parents.length > 1 ? t('detail.firstParent') : undefined}>{t('common.changedFiles')}</span> <span className="n">{v.files.length}</span>
            <Totals files={v.files} />
          </div>
          <FileList
            files={v.files}
            open={tab.diff?.req.kind === 'commit' && tab.diff.req.hash === v.hash ? tab.diff.req.path : undefined}
            onOpen={(f) => toggleDiff(tab.root, { kind: 'commit', hash: v.hash, path: f.path, from: f.from })}
            onMenu={(f) => commitFileMenu(tab, v.hash, f)}
          />
          <DiffSlot tab={tab} diff={tab.diff?.req.kind === 'commit' && tab.diff.req.hash === v.hash && !wide ? tab.diff : undefined} place={v.hash} />
        </>
      )}
      {!v && !d?.error && <p className="dim">{t('common.loading')}</p>}
    </aside>
  )
}

function DetailChips({ refs, tab, color }: { refs: Tab['list'][number]['refs']; tab: Tab; color: string }) {
  const chips = useMemo(() => chipsFor(refs, tab.refs), [refs, tab.refs])
  if (!chips.length) return null
  return (
    <div className="drefs">
      <Chips chips={chips} color={color} on={{ menu: (c) => branchMenu(tab, { kind: c.kind, name: c.name }) }} />
    </div>
  )
}

export function Totals({ files }: { files: ChangedFile[] }) {
  const a = files.reduce((n, f) => n + (f.adds ?? 0), 0)
  const d = files.reduce((n, f) => n + (f.dels ?? 0), 0)
  if (!a && !d) return null
  return (
    <span className="tot mono">
      <span className="ad">+{a}</span> <span className="de">−{d}</span>
    </span>
  )
}

export function FileList({ files, open, onOpen, onMenu }: { files: ChangedFile[]; open?: string; onOpen?: (f: ChangedFile) => void; onMenu?: (f: ChangedFile) => void }) {
  if (!files.length) return <p className="dim">{t('detail.noFiles')}</p>
  return (
    <ul className="fl">
      {files.map((f, i) => (
        <li
          key={i}
          title={f.from ? `${f.from} → ${f.path}` : f.path}
          className={[onOpen && 'op', open === f.path && 'on'].filter(Boolean).join(' ')}
          onClick={onOpen ? () => onOpen(f) : undefined}
          onContextMenu={
            onMenu &&
            ((e) => {
              e.preventDefault()
              onMenu(f)
            })
          }
          {...(onOpen ? fileKeys(() => onOpen(f)) : {})}
        >
          <b className={`stl ${f.status}`}>{f.status}</b>
          <span className="pth">
            {f.from ? `${f.from} → ` : ''}
            {dirOf(f.path)}
            <b>{baseOf(f.path)}</b>
          </span>
          {f.binary ? (
            <span className="fn mono dim">bin</span>
          ) : f.adds !== undefined ? (
            <span className="fn mono">
              {f.adds > 0 && <span className="ad">+{f.adds}</span>} {f.dels ? <span className="de">−{f.dels}</span> : null}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

function StashDetail(props: { tab: Tab; hash: string; stashRef: string; subject: string; files?: ChangedFile[]; wide: boolean }) {
  const { tab, hash, stashRef, subject, files, wide } = props
  const run = useStore((s) => s.run)
  const toggleDiff = useStore((s) => s.toggleDiff)
  const d = tab.diff?.req.kind === 'commit' && tab.diff.req.hash === hash ? tab.diff : undefined
  const e = tab.refs?.stashes?.find((x) => x.ref === stashRef)
  return (
    <aside className="detail" aria-live="polite">
      <div className="cph">
        <span className="sth">{t('stash.title')}</span>
        <b>{subject}</b>
      </div>
      <dl className="kv">
        <dt>{t('common.name')}</dt>
        <dd className="mono">{stashRef}</dd>
        {e?.branch && (
          <>
            <dt>{t('detail.branch')}</dt>
            <dd>{e.branch}</dd>
          </>
        )}
        {e && (
          <>
            <dt>{t('detail.created')}</dt>
            <dd>{fullDate(e.time)}</dd>
          </>
        )}
      </dl>
      <div className="acts">
        <button className="btn sm pri" onClick={() => void run(tab.root, { kind: 'stash-pop', ref: stashRef })}>
          <Icon name="pop" small />
          {tx('stash.pop')}
        </button>
        <button className="btn sm" onClick={() => void run(tab.root, { kind: 'stash-apply', ref: stashRef })}>
          {tx('stash.apply')}
        </button>
        <button className="btn sm ghost" onClick={() => stashMenu(tab, stashRef)}>
          {t('detail.more')}
        </button>
      </div>
      <div className="dsec">
        <span title={t('detail.stashTip')}>{t('common.changedFiles')}</span> <span className="n">{files?.length ?? '…'}</span>
      </div>
      {files ? (
        <FileList
          files={files}
          open={d?.req.path}
          onOpen={(f) => toggleDiff(tab.root, { kind: 'commit', hash, path: f.path, from: f.from })}
          onMenu={(f) => commitFileMenu(tab, hash, f, true)}
        />
      ) : (
        <p className="dim">{t('common.loading')}</p>
      )}
      <DiffSlot tab={tab} diff={wide ? undefined : d} place={hash} />
    </aside>
  )
}

const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1)
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
