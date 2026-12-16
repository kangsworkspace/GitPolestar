import { useEffect, type ReactNode } from 'react'
import { diffPath } from '@shared/diff'
import { formatCommand } from '@shared/gitParse'
import { t } from '@shared/i18n'
import { headName, MERGE_HOWS, prActArgs, type PrAct, type PrDetail, type PrAnswer } from '@shared/pr'
import { useAccount } from '../account'
import { blockedBy, preview } from '../actions'
import { fullDate, shortDate, shortHash } from '../format'
import { dropAction, usePr, type PrOpen, type PrTab } from '../pr'
import { checkoutPr, isHere } from '../prMenu'
import { useStore, type Tab } from '../store'
import { Band } from './Band'
import { DiffView } from './DiffView'
import { Icon } from './Icon'
import { Md } from './Md'
import { CheckMark } from './PrMarks'
import { LabelDot } from './PrSheet'
import { tx } from './Term'
import { Toast } from './Toast'
import '../pr.css'

/**
 * A PR (GitKraken 결, 12-16), in place of the graph and the detail column: the conversation, its commits,
 * its files with their diffs — and beside them its checks, reviews and 「병합」. What changes something on
 * GitHub for good (merge · close) asks on a strip with the command first.
 */
export function PrView({ tab }: { tab: Tab }) {
  const root = tab.root
  const v = usePr((s) => s.views[root])
  const listed = usePr((s) => s.repos[root]?.prs.find((p) => p.number === v?.n))
  const st = usePr.getState

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      const cur = st().views[root]
      // A sheet · a menu over it closes first.
      if (e.key !== 'Escape' || !cur || document.querySelector('[role="dialog"], [role="menu"]')) return
      e.stopPropagation()
      const el = document.activeElement as HTMLElement | null
      if (cur.ask) st().setView(root, { ask: undefined })
      else if (el?.tagName === 'TEXTAREA') el.blur()
      else st().closeView(root)
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [root, st])

  if (!v) return null
  const d = v.d
  const p = d ?? listed
  const state = d && d.state !== 'open' ? d.state : p?.draft ? 'draft' : 'open'
  const seg = (id: PrTab, label: string, n?: number) => (
    <button role="tab" aria-selected={v.tab === id} className={v.tab === id ? 'on' : ''} onClick={() => st().showTab(root, id)}>
      {label}
      {n !== undefined && <span className="n">{n}</span>}
    </button>
  )
  return (
    <div className="merge pv" role="region" aria-label={`PR #${v.n}`}>
      <Band tab={tab} />
      <header className="pvh">
        <span className={`pvst ${state}`}>
          <Icon name={state === 'merged' ? 'merge' : 'pr'} small />
          {t(`pr.state.${state}`)}
        </span>
        <b className="pvt" title={p?.title}>
          <span className="pvn">#{v.n}</span> {p?.title}
        </b>
        <span className="sp" />
        {p && !isHere(tab, p) && state !== 'merged' && (
          <button className="btn sm" disabled={!!tab.repo?.running || !!v.busy} onClick={() => checkoutPr(tab, p)} title={p.head}>
            <Icon name="branch" small />
            {tx('pr.checkout')}
          </button>
        )}
        {p && (
          <button className="btn sm" onClick={() => window.open(p.url, '_blank')}>
            <Icon name="external" small />
            {t('pr.menu.open')}
          </button>
        )}
        <button className="ib" aria-label={t('common.refresh')} title={t('common.refresh')} disabled={v.loading} onClick={() => void st().read(root)}>
          <Icon name="reload" small />
        </button>
        <button className="ib" aria-label={t('common.close')} title={t('common.closeEsc')} onClick={() => st().closeView(root)}>
          <Icon name="x" small />
        </button>
      </header>
      <div className="pvsub">
        <span className="seg" role="tablist">
          {seg('talk', t('pr.tab.talk'), d?.talk.length)}
          {seg('commits', t('pr.tab.commits'), d?.commits.length)}
          {seg('files', t('common.changedFiles'), v.files?.length ?? d?.files)}
        </span>
        {p && (
          <span className="pvbr mono">
            <b title={headName(p)}>{headName(p)}</b> → <b title={p.base}>{p.base}</b>
          </span>
        )}
        {d && (
          <span className="pvby">
            {p?.author} · {shortDate(d.created)}
          </span>
        )}
      </div>
      {v.ask && d && <Ask tab={tab} v={v} d={d} />}
      {v.actError && (
        <div className="strip err" role="alert">
          <Icon name="warn" />
          <span className="tx">{v.actError}</span>
          <span className="sp" />
          <button className="ib" aria-label={t('common.close')} title={t('common.close')} onClick={() => st().setView(root, { actError: undefined })}>
            <Icon name="x" small />
          </button>
        </div>
      )}
      {!d ? (
        <p className={v.error ? 'derr pvpad' : 'dim pvpad'}>{v.error ?? t('common.loading')}</p>
      ) : v.tab === 'files' ? (
        <Files tab={tab} v={v} />
      ) : (
        <div className="pvbody">
          <div className="pvmain">{v.tab === 'talk' ? <Talk tab={tab} v={v} d={d} /> : <Commits tab={tab} d={d} />}</div>
          <Side tab={tab} v={v} d={d} />
        </div>
      )}
      <Toast tab={tab} />
    </div>
  )
}

/** 「병합」 · 「닫기」 — the last question, with the commands */
function Ask({ tab, v, d }: { tab: Tab; v: PrOpen; d: PrDetail }) {
  const root = tab.root
  const st = usePr.getState
  const how = useHow(root)
  const merge = v.ask === 'merge'
  const act: PrAct = merge ? { kind: 'merge', n: v.n, how, head: d.headOid } : { kind: 'close', n: v.n }
  const drop = merge && v.drop ? dropAction(tab, d) : null
  return (
    <div className="strip anim" role="alertdialog" aria-label={t(merge ? 'pr.merge.ask' : 'pr.closePr')}>
      <div className="sl">
        <Icon name={merge ? 'merge' : 'warn'} className="acc" />
        <span className="tx">
          <b>{merge ? tx(`pr.how.${how}`) : t('pr.closePr')}</b> — #{v.n} {merge ? `${headName(d)} → ${d.base}` : d.title}
        </span>
        <span className="sp" />
        <span className="bx">
          <button className={merge ? 'btn sm pri' : 'btn sm danger'} autoFocus disabled={!!v.busy} onClick={() => void st().act(root, act)}>
            {v.busy ? t('common.running') : merge ? tx('pr.merge.do') : t('pr.closePr')}
          </button>
          <button className="btn sm" disabled={!!v.busy} onClick={() => st().setView(root, { ask: undefined })}>
            {t('common.cancel')}
          </button>
        </span>
      </div>
      <span className="cmdp">{formatCommand(prActArgs(act), 'gh')}</span>
      {drop && <span className="cmdp">{preview(drop)}</span>}
    </div>
  )
}

/** The way of merging picked here, else the first the repository allows */
function useHow(root: string) {
  const picked = usePr((s) => s.hows[root])
  const hows = usePr((s) => s.rules[root]?.hows) ?? MERGE_HOWS
  return picked && hows.includes(picked) ? picked : hows[0]
}

function Side({ tab, v, d }: { tab: Tab; v: PrOpen; d: PrDetail }) {
  const root = tab.root
  const st = usePr.getState
  const how = useHow(root)
  const repo = usePr((s) => s.rules[root])
  const rules = useStore((s) => s.settings.repos?.[root])
  const setPreview = useStore((s) => s.setPreview)
  const open = d.state === 'open'
  const drop = dropAction(tab, d)
  const act = (a: PrAct) => () => void st().act(root, a)
  const hover = (a: PrAct, label: string) => ({ onMouseEnter: () => setPreview(formatCommand(prActArgs(a), 'gh'), label), onMouseLeave: () => setPreview(null) })
  return (
    <aside className="pvside">
      {open && (
        <section className="pvbox" aria-label={t('pr.merge.ask')}>
          {d.block && d.block !== 'draft' && (
            <span className={d.block === 'conflict' ? 'pvwhy bad' : 'pvwhy'}>
              <Icon name="warn" small />
              {t(`pr.block.${d.block}`)}
            </span>
          )}
          {d.block === 'draft' ? (
            <button className="btn pri wide" disabled={!!v.busy} onClick={act({ kind: 'ready', n: v.n })} {...hover({ kind: 'ready', n: v.n }, t('pr.ready'))}>
              {t('pr.ready')}
            </button>
          ) : (
            <>
              <span className="pvhow" role="radiogroup" aria-label={t('pr.how')}>
                {(repo?.hows ?? MERGE_HOWS).map((h) => (
                  <button key={h} role="radio" aria-checked={h === how} className={h === how ? 'on' : ''} onClick={() => st().setHow(root, h)}>
                    {tx(`pr.how.${h}`)}
                  </button>
                ))}
              </span>
              {drop && !repo?.autoDelete && !blockedBy(drop, rules) && (
                <label className="rsck">
                  <input type="checkbox" checked={!!v.drop} onChange={(e) => st().setView(root, { drop: e.target.checked })} />
                  <span>{t('pr.merge.drop')}</span>
                </label>
              )}
              <button
                className="btn pri wide"
                disabled={!!d.block || !!v.busy || !!v.ask}
                onClick={() => st().setView(root, { ask: 'merge' })}
                {...hover({ kind: 'merge', n: v.n, how, head: d.headOid }, t('pr.merge.ask'))}
              >
                <Icon name="merge" small />
                {tx('pr.merge.ask')}
              </button>
            </>
          )}
        </section>
      )}
      <Part title={t('pr.checks')}>
        {d.runs.map((c, i) => (
          <button key={i} className="pvrow" disabled={!c.url} onClick={() => c.url && window.open(c.url, '_blank')} title={c.name}>
            <CheckMark state={c.state} />
            <span className="nm">{c.name}</span>
          </button>
        ))}
      </Part>
      <Part title={t('pr.reviewers')}>
        {[
          ...d.answers.filter((a) => !d.reviewers.includes(a.who)).map((a) => <Person key={a.who} name={a.who} kind={a.kind} />),
          ...d.reviewers.map((r) => <Person key={r} name={r} />)
        ]}
      </Part>
      <Part title={t('pr.assignees')}>
        {d.assignees.map((a) => (
          <span key={a} className="pvrow">
            <span className="nm">{a}</span>
          </span>
        ))}
      </Part>
      <Part title={t('pr.labels')}>
        {d.labels.map((l) => (
          <span key={l.name} className="pvrow">
            <LabelDot color={l.color} />
            <span className="nm">{l.name}</span>
          </span>
        ))}
      </Part>
      {open && (
        <button className="btn ghost pvend" disabled={!!v.busy || !!v.ask} onClick={() => st().setView(root, { ask: 'close' })} {...hover({ kind: 'close', n: v.n }, t('pr.closePr'))}>
          {t('pr.closePrAsk')}
        </button>
      )}
      {d.state === 'closed' && (
        <button className="btn pvend" disabled={!!v.busy} onClick={act({ kind: 'reopen', n: v.n })} {...hover({ kind: 'reopen', n: v.n }, t('pr.reopen'))}>
          {t('pr.reopen')}
        </button>
      )}
    </aside>
  )
}

/** A named list — not there when it is empty */
function Part({ title, children }: { title: string; children: ReactNode[] }) {
  if (!children.length) return null
  return (
    <section className="pvpart" aria-label={title}>
      <h4>{title}</h4>
      {children}
    </section>
  )
}

function Person({ name, kind }: { name: string; kind?: PrAnswer }) {
  return (
    <span className="pvrow">
      <span className="nm">{name}</span>
      <span className={`pvans ${kind ?? ''}`}>{t(`pr.talk.${kind ?? 'asked'}`)}</span>
    </span>
  )
}

function Talk({ tab, v, d }: { tab: Tab; v: PrOpen; d: PrDetail }) {
  const root = tab.root
  const me = useAccount((s) => (s.auth?.kind === 'ok' ? s.auth.user?.login : undefined))
  const st = usePr.getState
  const text = v.text.trim()
  const n = v.n
  return (
    <>
      {d.body.trim() && (
        <article className="pvmsg first">
          <Md text={d.body} />
        </article>
      )}
      {d.talk.map((x) => (
        <article className="pvmsg" key={x.id}>
          <header>
            <b>{x.who}</b>
            {x.kind !== 'comment' && x.kind !== 'line' && <span className={`pvans ${x.kind}`}>{t(`pr.talk.${x.kind}`)}</span>}
            {x.at && <span className="mono pvat">{x.at}</span>}
            <time title={fullDate(x.time)}>{shortDate(x.time)}</time>
          </header>
          {x.body && <Md text={x.body} />}
        </article>
      ))}
      <div className="pvnew">
        <textarea className="in" rows={3} value={v.text} onChange={(e) => st().setView(root, { text: e.target.value })} aria-label={t('pr.talk.new')} placeholder={t('pr.talk.new')} />
        <span className="prbtns">
          <span className="sp" />
          {/* GitHub takes no verdict on one's own PR. */}
          {d.state === 'open' && me && me !== d.author && (
            <>
              <button className="btn sm" disabled={!!v.busy} onClick={() => void st().act(root, { kind: 'review', n, verdict: 'approve', body: text })}>
                <Icon name="check" small />
                {t('pr.approve')}
              </button>
              <button className="btn sm" disabled={!!v.busy || !text} onClick={() => void st().act(root, { kind: 'review', n, verdict: 'changes', body: text })}>
                {t('pr.askChanges')}
              </button>
            </>
          )}
          <button className="btn sm pri" disabled={!!v.busy || !text} onClick={() => void st().act(root, { kind: 'comment', n, body: text })}>
            {t('pr.comment')}
          </button>
        </span>
      </div>
    </>
  )
}

function Commits({ tab, d }: { tab: Tab; d: PrDetail }) {
  const st = usePr.getState
  return (
    <ul className="pvcs">
      {d.commits.map((c) => {
        const here = tab.index.has(c.hash)
        return (
          <li key={c.hash}>
            <button
              disabled={!here}
              title={c.subject}
              onClick={() => {
                st().closeView(tab.root)
                void useStore.getState().reveal(tab.root, c.hash)
              }}
            >
              <span className="nm">{c.subject}</span>
              <span className="dim">{c.author}</span>
              <span className="dim">{shortDate(c.time)}</span>
              <span className="mono dim">{shortHash(c.hash)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Files({ tab, v }: { tab: Tab; v: PrOpen }) {
  const st = usePr.getState
  if (v.filesError) return <p className="derr pvpad">{v.filesError}</p>
  if (!v.files) return <p className="dim pvpad">{t('common.loading')}</p>
  if (!v.files.length) return <p className="dim pvpad">{t('detail.noFiles')}</p>
  const f = v.files.find((x) => diffPath(x) === v.path) ?? v.files[0]
  const path = diffPath(f)
  return (
    <div className="pvfiles">
      <ul className="fl">
        {v.files.map((x) => {
          const p = diffPath(x)
          const cut = p.lastIndexOf('/') + 1
          return (
            <li key={p} className={p === path ? 'op on' : 'op'} title={p}>
              <button className="pvf" aria-current={p === path} onClick={() => st().setView(tab.root, { path: p })}>
                <b className={`stl ${x.status}`}>{x.status}</b>
                <span className="pth">
                  {p.slice(0, cut)}
                  <b>{p.slice(cut)}</b>
                </span>
                <span className="fn mono">
                  {x.adds > 0 && <span className="ad">+{x.adds}</span>} {x.dels > 0 && <span className="de">−{x.dels}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {/* Read only, like any range: nothing here to stage. */}
      <DiffView key={path} tab={tab} diff={{ req: { kind: 'range', base: '', tip: '', path }, value: f, sel: [] }} wide fixed />
    </div>
  )
}
