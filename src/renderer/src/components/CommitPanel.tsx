import type { WriteAction } from '@shared/commands'
import type { StatusFile } from '@shared/types'
import { isUnborn, preview } from '../actions'
import { useStore, type Tab } from '../store'
import { bothPaths as paths, discardAction, workFileMenu } from '../menuFiles'
import { fileKeys } from '../keys'
import { nextRow, pickedActions, pickedItems } from '../picks'
import { DiffSlot } from './DiffSlot'
import { Slide } from './Slide'
import { IdentityFields } from './Account'
import { useAccount } from '../account'
import { identityMissing } from '@shared/account'
import { t } from '@shared/i18n'
import { tipAttrs } from '../tip'
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { popup } from '../menuKit'
import { stashAction, stashNow, stashOff, stashWorkItems } from '../stash'
import { FilePath } from './FilePath'
import { Icon } from './Icon'
import { tx } from './Term'

/** Summary length after which the counter turns accent (2판). */
const SUMMARY_SOFT_MAX = 72

const letter = (c: string) => (c === '?' ? 'N' : c)

/** 「작업 중」 row selected: stage · unstage per file, commit · amend (2판 커밋 패널). */
export function CommitPanel({ tab }: { tab: Tab }) {
  const run = useStore((s) => s.run)
  const setDraft = useStore((s) => s.setDraft)
  const setPreview = useStore((s) => s.setPreview)
  const setHint = useStore((s) => s.setHint)
  const toggleDiff = useStore((s) => s.toggleDiff)
  const pane = useRef<HTMLElement>(null)
  const wide = useStore((s) => !!s.settings.diff?.wide)
  const files = (tab.status?.files ?? []).filter((f) => f.kind !== 'ignored')
  const dreq = tab.diff?.req.kind === 'work' ? tab.diff.req : undefined
  const show = (f: StatusFile, kind: 'u' | 's') =>
    toggleDiff(
      tab.root,
      kind === 's'
        ? { kind: 'work', path: f.path, staged: true, from: f.from }
        : { kind: 'work', path: f.path, staged: false, untracked: f.kind === 'untracked' }
    )
  const staged = files.filter((f) => f.x !== '.' && f.x !== '?' && f.kind !== 'unmerged')
  const unstaged = files.filter((f) => f.y !== '.')
  const unborn = isUnborn(tab)
  const d = tab.draft
  const busy = !!tab.repo?.running
  const message = d.body.trim() ? `${d.summary.trim()}\n\n${d.body.trim()}\n` : d.summary.trim()
  const commit: WriteAction = { kind: 'commit', message, amend: d.amend, ...(d.amend && d.of ? { of: d.of } : {}) }
  const can = !busy && (d.amend || (staged.length > 0 && !!d.summary.trim()))
  const st = tab.status
  const asked = (tab.band?.k === 'confirm' ? [tab.band.action, ...(tab.band.then ?? [])] : []).filter((a) => a.kind === 'discard' || a.kind === 'clean')
  // 계정 (12-14): no git name · email → ask here before the commit (git on a Mac would make one up).
  const loadIdentity = useAccount((s) => s.loadIdentity)
  const noIdentity = useAccount((s) => identityMissing(s.identities[tab.root]))
  useEffect(() => void loadIdentity(tab.root), [tab.root, loadIdentity])

  const hover = (a: WriteAction | null, label?: string) => ({
    onMouseEnter: () => setPreview(a ? preview(a) : null, label),
    onMouseLeave: () => setPreview(null)
  })
  const act = (a: WriteAction) => () => !busy && void run(tab.root, a)

  // ⌘↵ is the button: with no name · email there is none, and it goes to the fields that ask.
  const submit = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || !e.metaKey || !can) return
    if (noIdentity) pane.current?.querySelector<HTMLInputElement>('.cpid input')?.focus()
    else void run(tab.root, commit)
  }

  const amend = async (on: boolean) => {
    const head = tab.refs?.head.hash
    setDraft(tab.root, { amend: on, of: on ? head : undefined, filled: undefined })
    if (!on || !head || d.summary.trim() || d.body.trim()) return
    // Fill in the last commit's message (2판).
    const r = await window.tail.show(tab.root, head)
    if (!r.ok) return
    const msg = r.value.message
    const i = msg.indexOf('\n')
    const [summary, body] = [i < 0 ? msg : msg.slice(0, i), i < 0 ? '' : msg.slice(i + 1).trim()]
    // Moved on while it was read.
    if (useStore.getState().tabs.find((x) => x.root === tab.root)?.draft.of !== head) return
    setDraft(tab.root, { summary, body, filled: body ? `${summary}\n${body}` : summary })
  }

  // amend of a commit already on the remote: the next push has to be forced.
  const pushedNote = d.amend && !unborn && st?.upstream && !(st.ahead ?? 0) ? t('commit.amendPushed', { upstream: st.upstream }) : null

  // ⌘ click picks files one by one, ⇧ click up to here; right click is about all of them.
  const order = [...unstaged.map((f) => ({ key: `u:${f.path}`, f })), ...staged.map((f) => ({ key: `s:${f.path}`, f }))]
  const [picks, setPicks] = useState<string[]>([])
  const anchor = useRef<string | undefined>(undefined)
  const picked = order.filter((x) => picks.includes(x.key))
  const click = (e: MouseEvent, key: string, open: () => void) => {
    const at = order.findIndex((x) => x.key === key)
    const from = order.findIndex((x) => x.key === anchor.current)
    if (e.shiftKey && from >= 0) return setPicks(order.slice(Math.min(at, from), Math.max(at, from) + 1).map((x) => x.key))
    anchor.current = key
    if (e.metaKey) return setPicks(picks.includes(key) ? picks.filter((k) => k !== key) : [...picked.map((x) => x.key), key])
    setPicks([])
    open()
  }
  // Rows that left are not picked any more: the same file changed again later starts plain.
  const rows = order.map((x) => x.key).join('\n')
  useEffect(() => setPicks((p) => (p.every((k) => rows.split('\n').includes(k)) ? p : p.filter((k) => rows.split('\n').includes(k)))), [rows])

  // Space: this row to the other list, or all the picked ones of its list. The focus goes on to the next row
  // once the rows have left — by then nothing has it.
  const after = useRef<{ gone: string[]; to?: string } | undefined>(undefined)
  const move = async (key: string) => {
    if (busy) return
    const own = picked.some((x) => x.key === key) ? picked.filter((x) => x.key[0] === key[0]) : order.filter((x) => x.key === key)
    const { stage, unstage } = pickedActions(own, unborn)
    const a = stage ?? unstage
    if (!a) return
    const gone = own.map((x) => x.key)
    after.current = { gone, to: nextRow(order.map((x) => x.key), gone) }
    if (!(await run(tab.root, a))) after.current = undefined
  }
  useEffect(() => {
    const a = after.current
    if (!a || a.gone.some((k) => rows.split('\n').includes(k))) return
    after.current = undefined
    if (a.to && document.activeElement === document.body) pane.current?.querySelector<HTMLElement>(`[data-file="${CSS.escape(a.to)}"]`)?.focus()
  }, [rows])

  const fileMenu = (e: MouseEvent, key: string, f: StatusFile, kind: 'u' | 's') => {
    e.preventDefault()
    const many = picked.some((x) => x.key === key)
    if (!many) setPicks([])
    if (many && picked.length > 1) void popup(pickedItems(tab, picked))
    else workFileMenu(tab, f, kind)
  }

  const list = (arr: StatusFile[], kind: 'u' | 's') =>
    arr.length ? (
      <ul className="fl">
        {arr.map((f) => {
          const a: WriteAction =
            kind === 'u' ? { kind: 'stage', paths: paths(f, 'u') } : { kind: 'unstage', paths: paths(f, 's'), unborn }
          const l = kind === 'u' ? letter(f.y) : f.x
          const on = !!dreq && dreq.path === f.path && dreq.staged === (kind === 's')
          const discard = kind === 'u' ? discardAction(f) : null
          // Stays as hovered while it asks, so it is clear which file the question is about.
          const going = !!discard && asked.some((a) => a.kind === discard.kind && a.paths.includes(f.path))
          return (
            <li
              key={`${kind}:${f.path}`}
              title={f.from ? `${f.from} → ${f.path}` : f.path}
              data-file={`${kind}:${f.path}`}
              data-dust={discard ? f.path : undefined}
              className={['op', on && 'on', picks.includes(`${kind}:${f.path}`) && 'pick', going && 'going'].filter(Boolean).join(' ')}
              onClick={(e) => click(e, `${kind}:${f.path}`, () => show(f, kind))}
              onContextMenu={(e) => fileMenu(e, `${kind}:${f.path}`, f, kind)}
              {...fileKeys(() => show(f, kind), () => void move(`${kind}:${f.path}`))}
            >
              <b className={`stl ${l === 'N' ? 'A' : l}`}>{l}</b>
              <FilePath path={f.path} from={f.from} />
              {discard && <span className="specks" aria-hidden="true" />}
              {discard && (
                <button
                  className="sbtn del"
                  aria-label={t('commit.discardFile', { path: f.path })}
                  title={t('common.discardAsk')}
                  disabled={busy}
                  onClick={(e) => {
                    e.stopPropagation()
                    act(discard)()
                  }}
                  {...hover(discard, t('common.discard'))}
                >
                  <Icon name="x" small />
                </button>
              )}
              <button
                className="sbtn"
                aria-label={t(kind === 'u' ? 'commit.stageFile' : 'commit.unstageFile', { path: f.path })}
                title={`${t(kind === 'u' ? 'commit.stage' : 'commit.unstage')} · Space`}
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation()
                  act(a)()
                }}
                {...hover(a, t(kind === 'u' ? 'commit.stage' : 'commit.unstage'))}
              >
                <Icon name={kind === 'u' ? 'plus' : 'minus'} small />
              </button>
            </li>
          )
        })}
      </ul>
    ) : (
      null
    )

  const stageAll: WriteAction = { kind: 'stage-all' }
  const unstageAll: WriteAction = { kind: 'unstage-all', unborn }

  // Both headings stay while anything is changed: a staged file always has a place to land, in sight.
  // Each list scrolls by itself and keeps room for up to three of its rows (styles.css .cgroup).
  const group = (kind: 'u' | 's', arr: StatusFile[], all: WriteAction, allKey: 'commit.stageAll' | 'commit.unstageAll') => (
    <section className="cgroup" data-group={kind} style={{ '--rows': Math.min(arr.length, 3) } as CSSProperties}>
      <div className="dsec">
        <span className="sech">{tx(kind === 'u' ? 'commit.unstaged' : 'commit.staged')}</span> <span className="n">{arr.length}</span>
        {arr.length > 0 && (
          <button className="lnk" disabled={busy} onClick={act(all)} {...hover(all)}>
            {tx(allKey)}
          </button>
        )}
      </div>
      {list(arr, kind)}
    </section>
  )

  return (
    <aside className="detail cpanel" aria-label={t('commit.panel')} ref={pane}>
      {files.length > 0 && (
        <>
          {group('u', unstaged, stageAll, 'commit.stageAll')}
          {group('s', staged, unstageAll, 'commit.unstageAll')}
        </>
      )}
      <Slide pane={pane} rows={[...unstaged.map((f) => `u:${f.path}`), ...staged.map((f) => `s:${f.path}`)]} />
      <DiffSlot tab={tab} diff={dreq && !wide ? tab.diff : undefined} place="work" />
      <div className="cbox">
        <div className="dsec">{t('commit.title')}</div>
        <div className="msgbox">
          <div className="mlh">
            <label htmlFor="commit-summary">{t('commit.summary')}</label>
            <span className={d.summary.length > SUMMARY_SOFT_MAX ? 'cnt over' : 'cnt'}>
              {d.summary.length}/{SUMMARY_SOFT_MAX}
            </span>
          </div>
          <input
            id="commit-summary"
            className="in"
            aria-label={t('commit.summary.aria')}
            value={d.summary}
            onChange={(e) => setDraft(tab.root, { summary: e.target.value })}
            onKeyDown={submit}
          />
          <div className="mlh">
            <label htmlFor="commit-body">{t('commit.body')}</label>
          </div>
          <textarea
            id="commit-body"
            className="in"
            aria-label={t('commit.body.aria')}
            value={d.body}
            onChange={(e) => setDraft(tab.root, { body: e.target.value })}
            onKeyDown={submit}
          />
        </div>
        <label className="chk">
          <input type="checkbox" checked={d.amend} disabled={unborn} onChange={(e) => void amend(e.target.checked)} />
          {tx('commit.amend')}
        </label>
        {pushedNote && <span className="note2 warnt">{pushedNote}</span>}
        {(d.amend || staged.length > 0) && noIdentity && (
          <div className="cpid" aria-label={t('account.commitIdentity')}>
            <IdentityFields repo={tab.root} effective always submit={t('commit.saveAndCommit')} disabled={!can} onSaved={() => void run(tab.root, commit)} />
          </div>
        )}
        {(d.amend || staged.length > 0) && !noIdentity && (
          <button
            className="btn pri wide"
            disabled={!can}
            {...(d.amend ? { title: '⌘↵' } : tipAttrs({ title: t('commit.title'), does: t('tip.commit'), keys: '⌘↵', fx: 'commit' }))}
            onClick={() => void run(tab.root, commit)}
            onMouseEnter={() => {
              setPreview(can ? preview(commit) : null)
              setHint(can ? (d.amend ? 'amend' : 'commit') : null)
            }}
            onMouseLeave={() => {
              setPreview(null)
              setHint(null)
            }}
          >
            {d.amend ? tx('commit.amend') : t('commit.go', { n: staged.length })}
          </button>
        )}
        <div className="split2">
          <button className="btn wide" disabled={busy || !!stashOff(tab)} onClick={() => stashNow(tab)} {...hover(stashAction(tab))}>
            <Icon name="stash" small />
            {tx('stash.do')}
          </button>
          <button className="btn" aria-label={`${t('stash.title')} · ${t('common.more')}`} aria-haspopup="menu" title={t('stash.menu.message')} disabled={busy || !!stashOff(tab)} onClick={() => void popup(stashWorkItems(tab))}>
            <Icon name="more" small />
          </button>
        </div>
      </div>
    </aside>
  )
}
