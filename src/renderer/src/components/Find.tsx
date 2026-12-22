import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { create } from 'zustand'
import { GROUPS, rank, type FindItem } from '@shared/find'
import { t } from '@shared/i18n'
import type { FoundCommit } from '@shared/types'
import { useStore, WIP, type Tab } from '../store'
import { runTool, tools } from './Toolbar'
import { stashOff } from '../stash'
import { openCurrent, usePr } from '../pr'
import { askAbort } from '../conflict'
import { themeName, THEMES } from '../theme'
import { Icon, type IconName } from './Icon'
import { loginInSettings, useAccount } from '../account'
import { canPublish, usePublish } from '../publish'
import { term } from './Term'

/** ⌘K 찾기 (M5): open / closed. */
export const useFind = create<{ open: boolean; toggle(open?: boolean): void }>((set) => ({
  open: false,
  toggle: (open) => set((s) => ({ open: open ?? !s.open }))
}))

interface Command {
  id: string
  label: string
  icon: IconName
  /** tooltip only — the menu bar is where shortcuts are listed (no shortcut table on screen) */
  key?: string
  enabled: boolean
  run(): void
}

function commands(tab: Tab | null): Command[] {
  const s = useStore.getState()
  const out: Command[] = []
  if (tab) {
    for (const t of tools(tab)) out.push({ id: t.op, label: t.label, icon: t.icon, key: t.key, enabled: !t.off && !tab.repo?.running, run: () => runTool(tab, t.op) })
    out.push({ id: 'stash-message', label: t('stash.menu.message'), icon: 'stash', key: '⇧⌥⌘S', enabled: !stashOff(tab) && !tab.repo?.running, run: () => runTool(tab, 'stash-message') })
    // Works without a GitHub login (any address git can push to).
    if (canPublish(tab)) out.push({ id: 'connect', label: t('find.cmd.connect'), icon: 'external', enabled: !!tab.refs?.head.hash && !tab.refs.head.detached && !tab.repo?.running, run: () => usePublish.getState().open(tab.root, 'url') })
    out.push(
      { id: 'pr', label: t('pr.createAsk'), icon: 'pr', key: '⇧⌘P', enabled: !!tab.refs?.head.branch, run: () => openCurrent(tab.root) },
      { id: 'undo', label: t('toolbar.undo'), icon: 'undo', key: '⌘Z', enabled: !!tab.repo?.undo && !tab.repo.undo.off, run: () => !askAbort(tab.root) && s.askUndo(tab.root) },
      { id: 'reload', label: t('toolbar.reload'), icon: 'reload', key: '⌘R', enabled: true, run: () => void s.refresh(tab.root) },
      { id: 'terminal', label: t('common.terminal'), icon: 'terminal', key: '⌥⌘T', enabled: true, run: () => void window.tail.openTerminal(tab.root) },
      { id: 'history', label: t('history.title'), icon: 'clock', key: '⇧⌘L', enabled: true, run: () => s.toggleHistory(true) }
    )
  }
  out.push(
    { id: 'open', label: t('common.openRepoAsk'), icon: 'folder', key: '⌘O', enabled: true, run: () => void s.pickAndOpen() },
    { id: 'settings', label: t('settings.title'), icon: 'sliders', key: '⌘,', enabled: true, run: () => s.toggleSettings(true) },
    ...accountCommands(),
    ...THEMES.map((x) => ({ id: `theme:${x.id}`, label: t('find.cmd.theme', { name: themeName(x.id) }), icon: 'eye' as IconName, enabled: true, run: () => s.setTheme(x.id) }))
  )
  return out
}

/** 계정 (12-14): GitHub 로그인 (or the account when logged in) · git 이름 · 이메일 · 복제. */
function accountCommands(): Command[] {
  const a = useAccount.getState()
  const kind = a.auth?.kind
  const s = useStore.getState()
  return [
    kind === 'ok'
      ? { id: 'account', label: t('find.cmd.account', { login: a.auth?.kind === 'ok' ? (a.auth.user?.login ?? '') : '' }), icon: 'user' as IconName, enabled: true, run: () => s.toggleSettings(true, 'account') }
      : kind === 'missing'
        ? { id: 'gh-install', label: t('account.installGh'), icon: 'download' as IconName, enabled: true, run: () => s.toggleSettings(true, 'account') }
        : { id: 'login', label: t('account.login'), icon: 'user' as IconName, enabled: true, run: loginInSettings },
    { id: 'identity', label: t('account.identity'), icon: 'commit', enabled: true, run: () => s.toggleSettings(true, 'account') },
    { id: 'clone', label: t('find.cmd.clone'), icon: 'cloud', enabled: kind === 'ok', run: () => a.toggleClone(true) }
  ]
}

/** Tracked files of a repository, read once per (repository, reload). */
const fileCache = new Map<string, { gen: number; files: string[] }>()

export function FindBox({ tab }: { tab: Tab | null }) {
  const toggle = useFind((s) => s.toggle)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const [files, setFiles] = useState<string[]>([])
  const [found, setFound] = useState<FoundCommit[]>([])
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const close = () => toggle(false)
  const root = tab?.root

  useEffect(() => input.current?.focus(), [])

  useEffect(() => {
    if (!tab) return
    const c = fileCache.get(tab.root)
    if (c && c.gen === tab.gen) {
      setFiles(c.files)
      return
    }
    let live = true
    void window.tail.files(tab.root).then((f) => {
      fileCache.set(tab.root, { gen: tab.gen, files: f })
      if (live) setFiles(f)
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, tab?.gen])

  // Commits beyond the loaded ones: asked after a short pause in typing.
  useEffect(() => {
    if (!root || q.trim().length < 2) {
      setFound([])
      return
    }
    let live = true
    const t = setTimeout(() => void window.tail.find(root, q).then((r) => live && setFound(r)), 150)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [root, q])

  const cmds = useMemo(() => commands(tab), [tab])
  const items: FindItem[] = useMemo(() => {
    const out: FindItem[] = cmds.map((c) => ({ kind: 'command', id: c.id, text: c.label }))
    if (!tab) return out
    const head = tab.refs?.head.branch
    for (const r of tab.refs?.refs ?? []) {
      if (r.kind !== 'local' && r.kind !== 'remote' && r.kind !== 'tag') continue
      if (r.kind === 'remote' && r.name.endsWith('/HEAD')) continue
      out.push({ kind: 'branch', id: `${r.kind}:${r.name}`, text: r.name, sub: r.name === head ? 'HEAD' : r.target.slice(0, 7), hash: r.target })
    }
    for (const c of tab.list) {
      if (c.hash === WIP || c.stash) continue
      out.push({ kind: 'commit', id: c.hash, text: c.subject, sub: `${c.hash.slice(0, 7)} · ${c.author}`, hash: c.hash, by: c.author })
    }
    for (const c of found) out.push({ kind: 'commit', id: c.hash, text: c.subject, sub: `${c.hash.slice(0, 7)} · ${c.author}`, hash: c.hash, by: c.author })
    const changed = new Set((tab.status?.files ?? []).filter((f) => f.kind !== 'ignored').map((f) => f.path))
    for (const p of changed) out.push({ kind: 'file', id: p, text: p, sub: t('find.changed') })
    for (const p of files) if (!changed.has(p)) out.push({ kind: 'file', id: p, text: p })
    return out
  }, [cmds, tab, files, found])

  const rows = useMemo(() => rank(q, items), [q, items])
  useEffect(() => setAt(0), [q])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const choose = (it: FindItem | undefined) => {
    if (!it) return
    close()
    const s = useStore.getState()
    if (it.kind === 'command') {
      const c = cmds.find((x) => x.id === it.id)
      if (c?.enabled) c.run()
      return
    }
    if (!tab) return
    usePr.getState().closeView(tab.root)
    if (it.kind === 'branch' || it.kind === 'commit') {
      if (it.hash) void s.reveal(tab.root, it.hash)
      return
    }
    // A file: changed → its uncommitted diff; else the last commit that touched it, and that diff.
    const f = tab.status?.files.find((x) => x.path === it.id && x.kind !== 'ignored')
    if (f) {
      void s.select(tab.root, WIP).then(() =>
        s.openDiff(
          tab.root,
          f.kind === 'untracked'
            ? { kind: 'work', path: f.path, staged: false, untracked: true }
            : { kind: 'work', path: f.path, staged: f.y === '.', from: f.from }
        )
      )
      return
    }
    void window.tail.lastTouch(tab.root, it.id).then(async (h) => {
      if (!h) return
      if (await s.reveal(tab.root, h)) void s.openDiff(tab.root, { kind: 'commit', hash: h, path: it.id })
    })
  }

  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAt((i) => Math.min(rows.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setAt((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(rows[at])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }

  let last = ''
  return (
    <div className="findbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className="find" role="dialog" aria-label={t('find.title')}>
        <label className="findin">
          <Icon name="search" small />
          <input
            ref={input}
            value={q}
            spellCheck={false}
            placeholder={t('find.title')}
            role="combobox"
            aria-expanded="true"
            aria-controls="find-list"
            aria-activedescendant={rows[at] ? `find-${at}` : undefined}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={key}
          />
        </label>
        <ul className="findl" id="find-list" role="listbox" aria-label={t('find.results')} ref={list}>
          {rows.map((it, i) => {
            const g = GROUPS.find((x) => x.kind === it.kind)!
            const head = g.kind !== last ? t(`find.group.${g.kind}`) : null
            last = g.kind
            const cmd = it.kind === 'command' ? cmds.find((c) => c.id === it.id) : undefined
            return (
              <li key={`${it.kind}:${it.id}`} role="presentation">
                {head && <span className="findg">{head}</span>}
                <div
                  id={`find-${i}`}
                  role="option"
                  aria-selected={i === at}
                  aria-disabled={cmd ? !cmd.enabled : undefined}
                  data-kind={it.kind}
                  title={cmd?.key}
                  className="findr"
                  onMouseMove={() => i !== at && setAt(i)}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    choose(it)
                  }}
                >
                  <Icon name={cmd?.icon ?? (it.kind === 'branch' ? 'branch' : it.kind === 'commit' ? 'commit' : 'file')} small />
                  <span className={it.kind === 'file' ? 'findt mono' : 'findt'}>{cmd ? term(it.text) : it.text}</span>
                  {it.sub && <span className="finds mono">{it.sub}</span>}
                </div>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
