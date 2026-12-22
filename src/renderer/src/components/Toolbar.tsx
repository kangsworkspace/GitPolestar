import { useLayoutEffect, useRef, useState } from 'react'
import type { WriteAction } from '@shared/commands'
import type { MotionKind } from '@shared/motion'
import { blockedBy, preview, pushAction } from '../actions'
import { suggestName } from '@shared/publish'
import { askStashMessage, defaultName, stashAction, stashItems, stashNow, stashOff, stashWorkItems } from '../stash'
import { stashParts, stashTitle } from '@shared/stash'
import { useStore, WIP, type Tab } from '../store'
import { Icon, type IconName } from './Icon'
import { abortAction, askAbort, useConflict } from '../conflict'
import { opWord, type ConflictState } from '@shared/conflict'
import { shortHome } from '@shared/home'
import { t } from '@shared/i18n'
import { openCurrent, usePr } from '../pr'
import { prTip } from './PrMarks'
import { useAccount } from '../account'
import { canPublish, publishLabel, startPublish } from '../publish'
import { popup } from '../menuKit'
import { usePopList } from '../popList'
import { switchToRef } from '../menus'
import { hiddenSlots, moreItems, nextHidden, type MoreEntry, type ToolSlot } from '../toolbarFit'
import { term } from './Term'
import { tipAttrs } from '../tip'

export type ToolOp = 'fetch' | 'pull' | 'push' | 'branch' | 'stash' | 'stash-message' | 'pop'
/** The 동작 설명 카드 of each button: its line (`tip.<this>`) and its motion. */
const TIP_OF = { fetch: 'fetch', pull: 'pull', push: 'push', branch: 'branch', stash: 'stash', 'stash-message': 'stash', pop: 'pop' } as const satisfies Record<ToolOp, MotionKind>

interface Tool {
  op: ToolOp
  label: string
  icon: IconName
  key: string
  /** Electron accelerator (the 「…」 menu shows it) — the menu bar holds the real shortcut */
  accel: string
  /** The action, or null when the button can't run now */
  action: WriteAction | null
  /** Preview when the action needs input (branch name) or can't run */
  fallback: string[]
  /** Preview that is not a git command (gh) */
  line?: string
  /** Why it is off */
  off?: string
  /** What it is about, for the tooltip (Pop: the stash it takes out) */
  about?: string
}


/** What each toolbar button would run right now (also used by the menu shortcuts). */
export function tools(tab: Tab): Tool[] {
  const head = tab.refs?.head
  const st = tab.status
  const remotes = tab.refs?.remotes ?? []
  const push = pushAction(tab)
  const stashes = tab.refs?.stashes ?? []
  const start = branchStart(tab)
  const branch = head?.branch ?? 'HEAD'
  const noStash = stashOff(tab)
  return [
    {
      op: 'fetch',
      label: t('toolbar.fetch'),
      icon: 'fetch',
      key: '⌥⌘F',
      accel: 'Alt+CmdOrCtrl+F',
      action: remotes.length ? { kind: 'fetch' } : null,
      fallback: ['fetch', '--all', '--prune'],
      off: remotes.length ? undefined : t('common.noRemote')
    },
    {
      op: 'pull',
      label: t('toolbar.pull'),
      icon: 'pull',
      key: '⌥⌘↓',
      accel: 'Alt+CmdOrCtrl+Down',
      action: st?.upstream ? { kind: 'pull', mode: 'ff-only' } : null,
      fallback: ['pull', '--ff-only'],
      off: head?.detached ? t('common.detached') : st?.upstream ? undefined : t('toolbar.noUpstream')
    },
    // No remote yet: Push's place (and its shortcut) is 「GitHub에 올리기」 (결정 2026-12-15).
    canPublish(tab) ? {
      op: 'push',
      label: publishLabel(),
      icon: 'cloud',
      key: '⌥⌘↑',
      accel: 'Alt+CmdOrCtrl+Up',
      action: null,
      fallback: [],
      line: `gh repo create ${suggestName(tab.name) || t('toolbar.nameHint')} --private --source . --remote origin --push`,
      off: head?.detached ? t('common.detached') : undefined
    } : {
      op: 'push',
      label: t('toolbar.push'),
      icon: 'push',
      key: '⌥⌘↑',
      accel: 'Alt+CmdOrCtrl+Up',
      action: push,
      fallback: ['push', 'origin', branch],
      off: push ? undefined : head?.detached ? t('common.detached') : !head?.hash ? t('common.noCommits') : t('common.noRemote')
    },
    {
      op: 'branch',
      label: t('toolbar.branch'),
      icon: 'branch',
      key: '⌘B',
      accel: 'CmdOrCtrl+B',
      action: null,
      fallback: ['switch', '-c', t('toolbar.nameHint'), ...(start ? [start.slice(0, 7)] : [])],
      off: head?.hash ? undefined : t('common.noCommits')
    },
    {
      op: 'stash',
      label: t('toolbar.stash'),
      icon: 'stash',
      key: '⌥⌘S',
      accel: 'Alt+CmdOrCtrl+S',
      action: noStash ? null : stashAction(tab),
      fallback: ['stash', 'push', '-u'],
      about: noStash ? undefined : tab.draft.amend ? defaultName(tab) : tab.draft.summary.trim() || defaultName(tab),
      off: noStash
    },
    {
      op: 'pop',
      label: t('toolbar.pop'),
      icon: 'pop',
      key: '⌥⌘P',
      accel: 'Alt+CmdOrCtrl+P',
      action: stashes[0] ? { kind: 'stash-pop', ref: stashes[0].ref, hash: stashes[0].hash } : null,
      fallback: ['stash', 'pop'],
      about: stashes[0] && stashTitle(stashes[0]),
      off: !stashes.length ? t('toolbar.noStash') : stashParts(st).unmerged ? t('undo.off.conflict') : undefined
    }
  ]
}

/**
 * The position badge (M4b). A rebase leaves HEAD detached, so 「분리됨 c2d6c34」 said nothing:
 * while stopped it shows the branch being rebuilt and the step — 「feature/refund · rebase 3/7」.
 */
export function whereLabel(
  head: { detached: boolean; branch?: string; hash?: string } | undefined,
  c: Pick<ConflictState, 'op' | 'mine' | 'step'> | null | undefined
): { name: string; op?: string; title?: string } {
  const branch = head?.branch ?? (head?.hash ? head.hash.slice(0, 7) : '—')
  if (c?.op === 'rebase') {
    const step = c.step ? ` ${c.step.n}/${c.step.m}` : ''
    return { name: c.mine.name, op: `${t('cmd.op.rebase')}${step}`, title: `${t('cmd.op.rebase')}${step} · ${c.mine.name}` }
  }
  if (c && c.op !== 'stash') return { name: branch, op: t('toolbar.where.op', { op: opWord(c.op) }), title: t('toolbar.where.stopped', { op: opWord(c.op) }) }
  return { name: head?.detached ? t('toolbar.where.detached', { hash: branch }) : branch }
}

/** New branches start at the selected commit (if one is selected), else at HEAD. */
function branchStart(tab: Tab): string | undefined {
  const sel = tab.selected
  if (!sel || sel === WIP || sel === tab.refs?.head.hash) return undefined
  const i = tab.index.get(sel)
  if (i === undefined || tab.list[i].stash) return undefined
  return sel
}

/** Toolbar button / menu shortcut → run, or open the band that asks for input. */
export function runTool(tab: Tab, op: ToolOp): void {
  const s = useStore.getState()
  const tool = tools(tab).find((x) => x.op === (op === 'stash-message' ? 'stash' : op))!
  if (tool.off || tab.repo?.running) return
  if (op === 'push' && canPublish(tab)) return startPublish(tab.root)
  if (op === 'branch') {
    s.setBand(tab.root, { k: 'input', what: 'branch', value: '', start: branchStart(tab) })
    return
  }
  if (op === 'stash') return stashNow(tab)
  if (op === 'stash-message') return askStashMessage(tab)
  // Never at once: which one is chosen in the list (결정 2026-12-22).
  if (op === 'pop') return usePopList.getState().open(tab.root)
  if (tool.action) void s.run(tab.root, tool.action)
}

/** Right click: Stash — with a message, staged only · Pop — every stash, each with what can be done to it. */
async function toolMenu(tab: Tab, op: ToolOp): Promise<void> {
  if (op === 'stash') return popup(stashWorkItems(tab))
  const list = tab.refs?.stashes ?? []
  if (op !== 'pop' || !list.length) return
  if (list.length === 1) return popup(stashItems(tab, list[0].ref))
  return popup(list.slice(0, 30).map((s) => ({ id: s.ref, label: `${s.ref} · ${stashTitle(s)}`, run: () => void popup(stashItems(tab, s.ref)) })))
}

export function Toolbar({ tab }: { tab: Tab }) {
  const setPreview = useStore((s) => s.setPreview)
  const refresh = useStore((s) => s.refresh)
  const setHint = useStore((s) => s.setHint)
  const turned = useStore((s) => s.turned)
  const turnedAtStart = useRef(turned)
  const askUndo = useStore((s) => s.askUndo)
  const rules = useStore((s) => s.settings.repos?.[tab.root])
  // The button in Push's place reads it (publishLabel).
  useAccount((s) => s.auth?.kind)
  const head = tab.refs?.head
  const stopped = useConflict((s) => s.repos[tab.root]?.c)
  const where = whereLabel(head, stopped)
  const st = tab.status
  const busy = !!tab.repo?.running
  const popping = usePopList((s) => s.root === tab.root)
  const show = (c: string | null, label?: string) => () => setPreview(c, label)
  const all = tools(tab)
  // 툴바 넘침 (M5): after each render, while the row is wider than the window, one more button moves
  // into 「…」 (layout effect: before paint, so nothing flickers). A wider window starts over from 0.
  const row = useRef<HTMLDivElement>(null)
  const [nHidden, setHidden] = useState(0)
  const [, remeasure] = useState(0)
  const hidden = hiddenSlots(nHidden)
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    const next = nextHidden(nHidden, el.scrollWidth > el.clientWidth + 1)
    if (next !== nHidden) setHidden(next)
  })
  useLayoutEffect(() => {
    const el = row.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let w = el.clientWidth
    // Narrower: render again so the effect above looks; wider: start over (some may fit back).
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > w) setHidden(0)
      else remeasure((x) => x + 1)
      w = el.clientWidth
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const prOff = prOffReason(tab)
  const mine = usePr((x) => x.repos[tab.root]?.byBranch.get(head?.branch ?? ''))
  // Groups: remote · local · view. The skin decides separators vs pill groups (html[data-tool]).
  const groups: ToolOp[][] = [
    ['fetch', 'pull', 'push'],
    (['branch', 'stash', 'pop'] as const).filter((op) => !hidden.has(op))
  ]
  const more: MoreEntry[] = moreItems(hidden, [
    ...(['branch', 'stash', 'pop'] as const).map((op) => {
      const x = all.find((y) => y.op === op)!
      return { slot: op as ToolSlot, label: x.label, accel: x.accel, enabled: !x.off && !busy }
    }),
    { slot: 'pr', label: mine ? t('pr.menu.view', { n: mine.number }) : t('pr.createAsk'), accel: 'Shift+CmdOrCtrl+P', enabled: !prOff },
    { slot: 'reload', label: t('toolbar.reload'), accel: 'CmdOrCtrl+R', enabled: true },
    { slot: 'terminal', label: t('common.terminal'), accel: 'Alt+CmdOrCtrl+T', enabled: true }
  ])
  const runSlot = (s: ToolSlot) => {
    if (s === 'pr') openCurrent(tab.root)
    else if (s === 'reload') void refresh(tab.root)
    else if (s === 'terminal') void window.tail.openTerminal(tab.root)
    else runTool(tab, s)
  }
  const openMore = async () => {
    const id = await window.tail.popupMenu(more.map((m) => ({ id: m.slot, label: m.label, enabled: m.enabled, accel: m.accel })))
    if (id) runSlot(id as ToolSlot)
  }

  const button = (x: Tool) => {
    // 「GitHub에 올리기」 pushes too: a repository with push 금지 shows the lock.
    const act = x.action ?? (x.line ? ({ kind: 'push', remote: 'origin', branch: head?.branch ?? 'HEAD', setUpstream: true } as const) : null)
    const lock = blockedBy(act, rules)
    const cmd = x.line ?? preview(x.action, x.fallback)
    const tip = tipAttrs({ title: x.label, does: t(x.line ? 'tip.publish' : `tip.${TIP_OF[x.op]}`), keys: x.key, note: x.off ?? lock ?? x.about, fx: x.line ? 'push' : TIP_OF[x.op] })
    const line = x.off ? `${cmd}  · ${x.off}` : lock ? t('toolbar.notRun', { cmd, why: lock }) : cmd
    // Pull · Push: the graph shows faintly where the labels would go.
    const hint = (x.op === 'pull' || x.op === 'push') && x.action && !x.off && !lock && !busy ? x.op : null
    const badge = x.op === 'push' && !x.off && st?.ahead ? st.ahead : 0
    return (
      <button
        key={x.op}
        className={['tb', (x.off || lock || busy) && 'off'].filter(Boolean).join(' ')}
        aria-disabled={!!x.off || busy}
        aria-label={x.label}
        data-op={x.op}
        {...(x.op === 'pop' ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': popping } : {})}
        {...tip}
        onMouseEnter={() => {
          setPreview(line, x.label)
          setHint(hint)
        }}
        onFocus={(e) => {
          setPreview(line, x.label)
          if (e.currentTarget.matches(':focus-visible')) setHint(hint)
        }}
        onMouseLeave={() => {
          setPreview(null)
          setHint(null)
        }}
        onBlur={() => {
          setPreview(null)
          setHint(null)
        }}
        onClick={() => runTool(tab, x.op)}
        onContextMenu={(e) => {
          e.preventDefault()
          void toolMenu(tab, x.op)
        }}
      >
        <Icon name={x.icon} />
        <span className="tl">{term(x.label, true)}</span>
        {badge > 0 && <span className="bd go">{badge}</span>}
        {lock && <Icon name="lock" small className="lk" />}
      </button>
    )
  }

  return (
    <div className="tools" ref={row}>
      <div className="crumb">
        <button className="crb" title={shortHome(tab.root)} aria-haspopup="menu" aria-label={t('common.repo')} onClick={() => void repoMenu(tab)}>
          <b>{tab.name}</b>
          <Icon name="chevron-down" small />
        </button>
        <Icon name="chevron-right" small className="crs" />
        <button
          className={where.op ? 'brn crb op' : 'brn crb'}
          title={where.title ?? where.name}
          aria-haspopup="menu"
          aria-label={t('toolbar.branches')}
          onClick={() => void branchMenu(tab)}
        >
          <Icon name="branch" small />
          {where.name}
          {where.op && <span className="brop">{where.op}</span>}
          <Icon name="chevron-down" small />
        </button>
      </div>
      <UndoButton tab={tab} busy={busy} onAsk={() => askUndo(tab.root)} show={show} />
      {groups.map((ops, i) =>
        ops.length ? (
          <span key={i} className="tgrp">
            <span className="tsep" />
            {ops.map((op) => button(all.find((t) => t.op === op)!))}
          </span>
        ) : null
      )}
      {!hidden.has('pr') && <PrButton tab={tab} show={show} />}
      {!hidden.has('reload') && <span className="tgrp">
        <span className="tsep" />
        <button
          className="tb"
          aria-label={t('toolbar.reload')}
          {...tipAttrs({ title: t('toolbar.reload'), does: t('tip.reload'), keys: '⌘R', fx: 'reload' })}
          onMouseEnter={show('git log --all --topo-order · git status · git for-each-ref · git stash list', t('toolbar.reload'))}
          onMouseLeave={show(null)}
          onClick={() => void refresh(tab.root)}
        >
          <Icon key={turned} name="reload" className={turned !== turnedAtStart.current ? 'turn' : undefined} />
          <span className="tl">{term(t('toolbar.reload'), true)}</span>
        </button>
      </span>}
      <span className="tsp" />
      {!hidden.has('terminal') && <span className="tgrp">
        <button
          className="tb"
          aria-label={t('common.terminal')}
          {...tipAttrs({ title: t('common.terminal'), does: t('tip.terminal'), keys: '⌥⌘T' })}
          onMouseEnter={show(`open -a Terminal ${tab.root}`, t('common.terminal'))}
          onMouseLeave={show(null)}
          onClick={() => void window.tail.openTerminal(tab.root)}
        >
          <Icon name="terminal" />
          <span className="tl">{t('common.terminal')}</span>
        </button>
      </span>}
      {more.length > 0 && (
        <span className="tgrp">
          <button className="tb tb-more" aria-label={t('common.more')} aria-haspopup="menu" title={more.map((m) => m.label).join(' · ')} onClick={() => void openMore()}>
            <Icon name="more" />
          </button>
        </span>
      )}
    </div>
  )
}

/** 「저장소 ▾」: the recent repositories (open tabs marked) · 새 탭. */
async function repoMenu(tab: Tab): Promise<void> {
  const s = useStore.getState()
  const open = new Set(s.tabs.map((t) => t.root))
  const recent = s.settings.recent.filter((p) => p !== tab.root).slice(0, 10)
  const id = await window.tail.popupMenu([
    { id: tab.root, label: tab.name, enabled: false },
    ...(recent.length ? [{ id: 'sep', label: '', separator: true }] : []),
    ...recent.map((p) => ({ id: p, label: `${open.has(p) ? '· ' : ''}${p.split('/').filter(Boolean).pop()}` })),
    { id: 'sep2', label: '', separator: true },
    { id: ':new', label: t('tabs.new'), accel: 'CmdOrCtrl+T' },
    { id: ':open', label: t('common.openRepoAsk'), accel: 'CmdOrCtrl+O' }
  ])
  if (id === ':new') s.newTab()
  else if (id === ':open') void s.pickAndOpen()
  else if (id) void s.open(id)
}

/** 「브랜치 ▾」: local branches → switch (asks first when there are uncommitted changes). */
async function branchMenu(tab: Tab): Promise<void> {
  const head = tab.refs?.head.branch
  const locals = (tab.refs?.refs ?? []).filter((r) => r.kind === 'local')
  const shown = locals.slice(0, 40)
  const id = await window.tail.popupMenu([
    ...shown.map((r) => ({ id: r.name, label: r.name === head ? `✓ ${r.name}` : r.name, enabled: r.name !== head })),
    ...(locals.length > shown.length ? [{ id: ':find', label: t('toolbar.findBranch', { n: locals.length }), accel: 'CmdOrCtrl+K' }] : []),
    { id: 'sep', label: '', separator: true },
    { id: ':new', label: t('toolbar.newBranch'), accel: 'CmdOrCtrl+B' }
  ])
  if (!id) return
  if (id === ':new') return runTool(tab, 'branch')
  if (id === ':find') return void import('./Find').then((m) => m.useFind.getState().toggle())
  const now = useStore.getState().tabs.find((x) => x.root === tab.root)
  if (now) switchToRef(now, { kind: 'local', name: id })
}

function prOffReason(tab: Tab): string | undefined {
  return !tab.refs?.head.branch ? t('common.detached') : !(tab.refs?.remotes ?? []).length ? t('common.noRemote') : undefined
}

/** 「PR」 (M4b): the current branch's PR when there is one (its number is on the button), else 「PR 만들기…」. */
function PrButton({ tab, show }: { tab: Tab; show: (c: string | null, label?: string) => () => void }) {
  const head = tab.refs?.head.branch
  const mine = usePr((s) => (head ? s.repos[tab.root]?.byBranch.get(head) : undefined))
  const off = prOffReason(tab)
  const line = off ? `gh pr create  · ${off}` : mine ? `gh pr view ${mine.number}` : `gh pr create --base <base> --head ${head}`
  return (
    <span className="tgrp">
      <span className="tsep" />
      <button
        className={['tb', off && 'off'].filter(Boolean).join(' ')}
        aria-disabled={!!off}
        aria-label={t('toolbar.pr')}
        {...tipAttrs({ title: t('toolbar.pr'), does: t(mine ? 'tip.prOpen' : 'tip.pr'), keys: '⇧⌘P', note: off ?? (mine ? prTip(mine) : undefined), fx: 'pr' })}
        onMouseEnter={show(line, t('toolbar.pr'))}
        onMouseLeave={show(null)}
        onClick={() => !off && openCurrent(tab.root)}
      >
        <Icon name="pr" />
        <span className="tl">{t('toolbar.pr')}</span>
        {mine && <span className="bd">#{mine.number}</span>}
      </button>
    </span>
  )
}

/** Toolbar Undo (저장소 이름 바로 뒤). Off with the reason when nothing can be undone. */
function UndoButton(p: { tab: Tab; busy: boolean; onAsk: () => void; show: (c: string | null, label?: string) => () => void }) {
  const stopped = useConflict((s) => s.repos[p.tab.root]?.c)
  if (stopped) {
    // M4a: while stopped on conflicts the only way back is 「그만두기」 (--abort · reset --merge).
    const line = preview(abortAction(stopped))
    return (
      <span className="tgrp">
        <button
          className={['tb', 'tb-abort', p.busy && 'off'].filter(Boolean).join(' ')}
          aria-label={t('cmd.abort.label')}
          {...tipAttrs({ title: t('cmd.abort.label'), does: t('tip.abort'), keys: '⌘Z', fx: 'undo' })}
          onMouseEnter={p.show(line, t('cmd.abort.label'))}
          onFocus={p.show(line, t('cmd.abort.label'))}
          onMouseLeave={p.show(null)}
          onBlur={p.show(null)}
          onClick={() => !p.busy && askAbort(p.tab.root)}
        >
          <Icon name="undo" />
          <span className="tl">{t('cmd.abort.label')}</span>
        </button>
      </span>
    )
  }
  const u = p.tab.repo?.undo
  const off = u?.off ?? (u ? undefined : t('undo.off.none'))
  const line = off ? t('toolbar.undo.off', { why: off }) : (u?.steps ?? []).join('  →  ')
  return (
    <span className="tgrp">
      <button
        className={['tb', (off || p.busy) && 'off'].filter(Boolean).join(' ')}
        aria-disabled={!!off || p.busy}
        aria-label={t('toolbar.undo')}
        {...tipAttrs({ title: t('toolbar.undo'), does: t('tip.undo'), keys: '⌘Z', note: off ?? u?.label, fx: 'undo' })}
        onMouseEnter={p.show(line, off ? undefined : t('toolbar.undo.preview', { what: u?.label ?? '' }))}
        onFocus={p.show(line, off ? undefined : t('toolbar.undo.preview', { what: u?.label ?? '' }))}
        onMouseLeave={p.show(null)}
        onBlur={p.show(null)}
        onClick={() => !off && !p.busy && p.onAsk()}
      >
        <Icon name="undo" />
        <span className="tl">{term(t('toolbar.undo'), true)}</span>
      </button>
    </span>
  )
}
