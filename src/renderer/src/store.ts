import { create } from 'zustand'
import { commandFor, type WriteAction } from '@shared/commands'
import { changeKeys, keepPicks, lineKey, type FileDiff } from '@shared/diff'
import { prune } from '@shared/graphView'
import type {
  ChangedFile,
  CommandRecord,
  Commit,
  CommitDetail,
  DiffReq,
  GraphView,
  RefList,
  RepoRules,
  RepoState,
  Settings,
  StashEntry,
  WorkStatus,
  WriteResult
} from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'
import { protectNote } from '@shared/rules'
import { redact } from '@shared/redact'
import { motionFor, type MotionKind } from '@shared/motion'
import { addDust, dustRows, type FlyingRow } from './dust'
import { layoutAsync } from './graph/client'
import { arrivals, type Hint } from './sky'
import { replayEvents } from './replay'
import { useReplay } from './replayStore'
import { initialState, maxWidth, type LayoutRow, type LayoutState } from './graph/layout'
import { compose, hasWip, insertStashes, shownStashes, toInput, WIP, wipCommit } from './rows'
import { effectiveThemeId, FOLLOW_SYSTEM, resolveThemeId } from './theme'
import { afterClose, cycleTab, moveTab, nextZoom, pushClosed } from '@shared/frame'
import { getLang, setLang, t, type Lang } from '@shared/i18n'
import type { ChangeReason, OpenFailCode } from '@shared/types'

export const PAGE = 500
/** Two answers of git that say the same. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
/** A reload re-reads as many commits as were loaded (so a watcher reload keeps your scroll), up to this. */
export const RELOAD_CAP = 20_000
/** motion.css: the last of the new commits has lit up by then. */
const ARRIVED_MS = 2200
export { WIP }

/** The band under the toolbar: confirm · input · choices · failure · notice. */
export type Band =
  | { k: 'confirm'; text: string; action: WriteAction; ok: string; then?: WriteAction[]; severe?: boolean }
  | { k: 'undo' }
  | { k: 'input'; what: 'branch' | 'rename' | 'tag'; value: string; start?: string; from?: string }
  /** Stash (components/StashBand.tsx): a message · a new message · a branch from it · kept after a conflict */
  | { k: 'stash'; value: string }
  | { k: 'stash-rename' | 'stash-branch'; stash: StashEntry }
  | { k: 'stash-left'; ref: string; hash: string }
  | { k: 'switch-dirty'; action: WriteAction; target: string; files: number; then?: WriteAction[] }
  | { k: 'diverged'; result: WriteResult }
  | { k: 'fail'; action?: WriteAction; result: WriteResult; open?: boolean; fetched?: boolean }
  | { k: 'notice'; text: string }
  /** 「GitHub에 올리기」 in a repository without a commit */
  | { k: 'first-commit' }

/** The open file diff of a tab (M3). */
export interface DiffState {
  req: DiffReq
  /** undefined while reading; null = no difference */
  value?: FileDiff | null
  truncated?: boolean
  error?: string
  /** Picked lines (lineKey) for line stage / unstage / discard */
  sel: string[]
  /** Last clicked line, for shift-click ranges */
  anchor?: string
}

/** A file's history · who wrote each line, in the middle (우클릭, 12-16). `rev` = as of that commit. */
export interface FileView {
  path: string
  mode: 'log' | 'blame'
  rev?: string
}

export const diffKey = (r: DiffReq) =>
  r.kind === 'commit' || r.kind === 'against'
    ? `${r.kind[0]}:${r.hash}:${r.path}`
    : r.kind === 'range'
      ? `r:${r.base}:${r.tip}:${r.path}`
      : `w:${r.staged ? 's' : r.untracked ? 'n' : 'u'}:${r.path}`

export interface Draft {
  summary: string
  body: string
  amend: boolean
  /** amend: the commit it was ticked for, and the message taken from it */
  of?: string
  filled?: string
}

export interface OpenError {
  text: string
  /** The folder that was tried (「git init」 runs there) */
  path?: string
  code?: OpenFailCode
  /** code 'inside': the repository above that folder */
  parent?: string
}

export interface Tab {
  root: string
  name: string
  /** Commits as git returned them (no WIP / stash rows) */
  commits: Commit[]
  /** Display list. If `wip` is true, list[0] is the uncommitted-changes row. Stash rows are mixed in. */
  list: Commit[]
  wip: boolean
  /** Stash hashes already placed in `list` */
  placed: Set<string>
  rows: LayoutRow[]
  layout: LayoutState
  lanes: number
  index: Map<string, number>
  loading: boolean
  end: boolean
  error?: string
  refs?: RefList
  status?: WorkStatus
  selected: string | null
  detail?: { hash: string; value?: CommitDetail; error?: string }
  layoutMs?: number
  /** Bumped on reload; stale responses with an older gen are dropped. */
  gen: number
  /** Write queue of this repository (from the main process) */
  repo?: RepoState
  band?: Band
  draft: Draft
  /** Hovered label's commit: rows that aren't its ancestors are dimmed (2판) */
  focus: string | null
  /** Success toast after a remote write (성공 장면 · M4c: its constellation motion) */
  toast?: { title: string; sub: string; at: number; fx?: MotionKind }
  /** 별자리 움직임 of the last local write (M4c) — the cue in the toast corner plays it once */
  fx?: { kind: MotionKind; at: number }
  /** Files just thrown away (12-16): their rows turn to star dust where they were — components/Dust.tsx */
  dust?: { rows: FlyingRow[] }
  /** Commits a fetch / pull just brought (12-16): hash → step; they light up one after another */
  arrived?: Map<string, number>
  diff?: DiffState
  file?: FileView
  /** 「지금 작업과 비교」: the selected commit against the files on disk, in the right pane */
  compare?: { hash: string; files?: ChangedFile[]; error?: string }
}

interface State {
  ready: boolean
  /** The language on screen (the saved one, or the Mac's). The main process decides it. */
  lang: Lang
  settings: Settings
  tabs: Tab[]
  active: string | null
  commands: CommandRecord[]
  preview: string | null
  /** Name of the hovered button, for 「Fetch 에 마우스를 올림」 */
  previewLabel: string | null
  /** Commit · Push · Pull under the pointer: the graph shows faintly what it would change (sky.ts) */
  hint: Hint | null
  /** How many times 새로고침 was pressed: its icon turns once each time */
  turned: number
  /** A folder that did not open (창 틀 12-15): a band where it was tried, never silence */
  openError: OpenError | null
  /** ⌘⇧T: closed tabs, newest first */
  closedTabs: string[]
  /** 「기록」 panel */
  historyOpen: boolean
  /** 「설정」 sheet (⌘,) */
  settingsOpen: boolean
  /** Section the sheet opens on (the lock on a toolbar button opens 저장소) */
  settingsSection?: string
  /** macOS is in dark mode (for 「맥 설정 따라」) */
  systemDark: boolean

  init(): Promise<void>
  open(path: string): Promise<void>
  pickAndOpen(): Promise<void>
  close(root?: string): void
  /** Close every tab but this one (tab menu) */
  closeOthers(root: string): void
  activate(root: string | null): void
  activateIndex(i: number): void
  /** ⌘T · 「+」 · the folder icon: the 새 탭 screen (저장소 관리) */
  newTab(): void
  /** ⌘⇧T */
  reopenTab(): Promise<void>
  /** ⌘⇧[ ⌘⇧] */
  stepTab(dir: 1 | -1): void
  /** Drag a tab onto another */
  moveTab(from: string, to: string): void
  /** ⌘+ ⌘- ⌘0 (0 = 100%) */
  zoom(dir: 1 | -1 | 0): void
  /** 최근 › 목록에서 빼기 */
  forgetRecent(path: string): void
  setOpenError(e: OpenError | null): void
  /** 「git init」 on the band: git init → open */
  initAndOpen(path: string): Promise<boolean>
  /** `quiet`: what is new in the list did not come from a remote (숨기기 · 보기) */
  reload(root?: string, quiet?: boolean, why?: ChangeReason): Promise<void>
  /** 새로고침 by hand (button · ⌘R · find): reload, and the icon turns */
  refresh(root?: string): Promise<void>
  refreshStatus(root?: string): Promise<void>
  /** The files of the tab in front, looked at in passing (follow.ts): only what differs is put in */
  look(): Promise<void>
  loadMore(root: string): Promise<void>
  select(root: string, hash: string | null): Promise<void>
  reveal(root: string, hash: string): Promise<boolean>
  /** A theme id picks that theme (and stops following the Mac); FOLLOW_SYSTEM turns 「맥 설정 따라」 on. */
  setTheme(id: string): void
  setFollowSystem(on: boolean): void
  setSystemDark(dark: boolean): void
  setLayout(patch: Partial<Settings['layout']>): void
  setPreview(cmd: string | null, label?: string): void
  setHint(hint: Hint | null): void
  pushCommand(rec: CommandRecord): void
  setRepoState(root: string, st: RepoState): void

  /** Run a write. Dangerous ones ask first (band) unless `confirmed`. Then run `then` in order. */
  run(root: string, action: WriteAction, opt?: { confirmed?: boolean; then?: WriteAction[] }): Promise<boolean>
  setBand(root: string, band: Band | undefined): void
  setDraft(root: string, patch: Partial<Draft>): void
  setFocus(root: string, hash: string | null): void
  setToast(root: string, toast: NonNullable<Tab['toast']>): void
  dismissToast(root: string): void
  clearFx(root: string): void
  clearDust(root: string): void
  /** 설정 › 움직임 (M4c): 'on' · 'reduce', undefined = follow the Mac */
  setMotion(v: 'on' | 'reduce' | undefined): void

  openDiff(root: string, req: DiffReq): Promise<void>
  closeDiff(root: string): void
  /** A file in a list: opens its diff, and the same file again closes it (결정 12-16) */
  toggleDiff(root: string, req: DiffReq): void
  refreshDiff(root: string, quiet?: boolean): Promise<void>
  openFile(root: string, file: FileView | undefined): void
  /** 「지금 작업과 비교」: go to the commit, then compare. undefined = back to the commit */
  compareWith(root: string, hash: string | undefined): Promise<void>
  /** 숨기기 · 이것만 보기: what the graph of this repository draws */
  setGraphView(root: string, view: GraphView | undefined): Promise<void>
  /** Pick lines: one (toggle), a range from the last click (shift), or a whole hunk / nothing */
  pickLines(root: string, how: { toggle?: string; range?: string; set?: string[] }): void
  setDiffView(patch: Partial<NonNullable<Settings['diff']>>): void
  toggleGroup(key: string): void
  /** Leave stashes out of the graph, or show them again (they stay in the sidebar) */
  hideStashes(root: string, hashes: string[], hide: boolean): void
  /** 설정 › 저장소 (M4b): rules of one repository, saved in the app's settings file */
  setRepoRules(root: string, patch: Partial<RepoRules>): void
  /** Toolbar Undo · ⌘Z: ask first (band) */
  askUndo(root: string): void
  undo(root: string): Promise<boolean>
  toggleHistory(open?: boolean): void
  toggleSettings(open?: boolean, section?: string): void
  setLang(l: Lang): void
}

const api = () => window.tail

/** 「마지막 커밋 수정」 is off again: HEAD is another commit now. Its message goes, unless it was edited. */
export const unamend = (d: Draft): Draft => {
  const own = d.filled !== undefined && (d.body ? `${d.summary}\n${d.body}` : d.summary) === d.filled
  return own ? { summary: '', body: '', amend: false } : { summary: d.summary, body: d.body, amend: false }
}

function emptyTab(root: string, name: string): Tab {
  return {
    root,
    name,
    commits: [],
    list: [],
    wip: false,
    placed: new Set(),
    rows: [],
    layout: initialState(),
    lanes: 1,
    index: new Map(),
    loading: true,
    end: false,
    selected: null,
    gen: 0,
    draft: { summary: '', body: '', amend: false },
    focus: null
  }
}

async function layoutAll(list: Commit[], wip: boolean) {
  const out = await layoutAsync(list.map((c, i) => toInput(c, wip && i === 0)))
  return {
    rows: out.rows,
    layout: out.state,
    lanes: maxWidth(out.rows),
    index: new Map(list.map((c, i) => [c.hash, i])),
    layoutMs: out.ms
  }
}

export const useStore = create<State>((set, get) => {
  const patchTab = (root: string, gen: number | null, patch: Partial<Tab> | ((t: Tab) => Partial<Tab>)) =>
    set((s) => ({
      tabs: s.tabs.map((t) => {
        if (t.root !== root) return t
        if (gen !== null && t.gen !== gen) return t
        return { ...t, ...(typeof patch === 'function' ? patch(t) : patch) }
      })
    }))

  const tab = (root: string) => get().tabs.find((t) => t.root === root)
  const viewOf = (root: string) => get().settings.graphView?.[root]
  /** What 작업 중 hangs on: HEAD, unless 「이것만 보기」 leaves it out (else its line runs to the bottom). */
  const drawnHead = (t: Tab) => (viewOf(t.root)?.only && !t.index.has(t.refs?.head.hash ?? '') ? undefined : t.refs?.head.hash)
  /** None while only some branches are shown; else all but those hidden one by one. */
  const stashesIn = (root: string, refs: RefList | undefined) => (viewOf(root)?.only ? [] : shownStashes(refs?.stashes, get().settings.hiddenStashes?.[root]))

  // Open tabs and their order survive a restart (settings file). activeTab '' = the 새 탭 screen.
  const persistTabs = () => {
    const { tabs, active } = get()
    void api().setSettings({ openTabs: tabs.map((t) => t.root), activeTab: active ?? '' })
  }

  const addTab = (root: string, name: string) => {
    set((s) => ({ tabs: [...s.tabs, emptyTab(root, name)] }))
    void api().watch(root)
    void get().reload(root)
  }

  /** Put a fresh status into the tab; the WIP row appears / disappears with a relayout. */
  const applyStatus = async (root: string, gen: number, status: WorkStatus | undefined) => {
    const t = tab(root)
    if (!t || t.gen !== gen) return
    const want = hasWip(status)
    if (want === t.wip) {
      patchTab(root, gen, (t2) => ({
        status,
        ...(t2.selected === WIP && !want ? { selected: t2.list[0]?.hash ?? null } : {}),
        list: t2.wip && status ? [wipCommit(drawnHead(t2), status), ...t2.list.slice(1)] : t2.list
      }))
      return
    }
    const body = t.wip ? t.list.slice(1) : t.list
    const list = want ? [wipCommit(drawnHead(t), status!), ...body] : body
    const lay = await layoutAll(list, want)
    patchTab(root, gen, (t2) => ({
      status,
      list,
      wip: want,
      ...lay,
      selected: t2.selected === WIP && !want ? (list[0]?.hash ?? null) : t2.selected
    }))
  }

  return {
    ready: false,
    lang: getLang(),
    settings: DEFAULT_SETTINGS,
    tabs: [],
    active: null,
    commands: [],
    preview: null,
    previewLabel: null,
    hint: null,
    turned: 0,
    openError: null,
    closedTabs: [],
    historyOpen: false,
    settingsOpen: false,
    // Chromium's prefers-color-scheme follows Electron's nativeTheme (the Mac's appearance).
    systemDark: typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches : true,

    async init() {
      const saved = await api().getSettings()
      // A theme moved to theme/archive is no longer offered: fall back to 밤 and save that.
      const theme = resolveThemeId(saved.theme)
      const settings = theme === saved.theme ? saved : { ...saved, theme }
      if (theme !== saved.theme) void api().setSettings({ theme })
      set({ settings, ready: true })
      // Saved paths may differ from git's top level (a symlink like /var → /private/var): map them.
      const asSaved = new Map<string, string>()
      for (const root of settings.openTabs) {
        const r = await api().resolveRepo(root)
        if (!r.ok || tab(r.value.root)) continue
        addTab(r.value.root, r.value.name)
        asSaved.set(root, r.value.root)
      }
      const want = settings.activeTab ? (asSaved.get(settings.activeTab) ?? settings.activeTab) : settings.activeTab
      const act = want === '' ? null : want && tab(want) ? want : (get().tabs[0]?.root ?? null)
      // Opened meanwhile (from the Dock, at start): that one stays in front.
      if (get().active) persistTabs()
      else set({ active: act })
      // 확대 is applied by the main process before the first paint; nothing to do here.
    },

    async open(path) {
      set({ openError: null })
      const r = await api().resolveRepo(path)
      if (!r.ok) {
        set({ openError: { text: r.error, path, code: r.code } })
        return
      }
      const { root, name, inside } = r.value
      if (inside) {
        set({ openError: { text: `${name}/${inside}`, path, code: 'inside', parent: root } })
        return
      }
      if (!tab(root)) addTab(root, name)
      set((s) => ({ active: root, closedTabs: s.closedTabs.filter((x) => x !== root) }))
      const settings = await api().getSettings()
      set({ settings })
      persistTabs()
    },

    async pickAndOpen() {
      const p = await api().pickRepo()
      if (p) await get().open(p)
    },

    close(root) {
      const target = root ?? get().active
      // ⌘W on the 새 탭 screen: back to the last repository tab (nothing to close when there is none).
      if (!target) {
        const last = get().tabs[get().tabs.length - 1]
        if (last && root === undefined) get().activate(last.root)
        return
      }
      const tabs = get().tabs
      const order = tabs.map((t) => t.root)
      if (!order.includes(target)) return
      const active = afterClose(order, target, get().active)
      set((s) => ({ tabs: tabs.filter((t) => t.root !== target), active, closedTabs: pushClosed(s.closedTabs, target) }))
      void api().unwatch(target)
      persistTabs()
    },

    closeOthers(root) {
      for (const t of get().tabs) if (t.root !== root) get().close(t.root)
      get().activate(root)
    },

    activate(root) {
      set({ active: root, openError: null })
      persistTabs()
    },

    newTab() {
      get().activate(null)
    },

    async reopenTab() {
      const [first, ...rest] = get().closedTabs
      if (!first) return
      set({ closedTabs: rest })
      await get().open(first)
    },

    stepTab(dir) {
      const next = cycleTab(get().tabs.map((t) => t.root), get().active, dir)
      if (next !== get().active) get().activate(next)
    },

    moveTab(from, to) {
      const order = moveTab(get().tabs.map((t) => t.root), from, to)
      const by = new Map(get().tabs.map((t) => [t.root, t]))
      set({ tabs: order.map((r) => by.get(r)!) })
      persistTabs()
    },

    zoom(dir) {
      const z = nextZoom(get().settings.zoom, dir)
      set((s) => ({ settings: { ...s.settings, zoom: z } }))
      api().setZoom(z)
      void api().setSettings({ zoom: z })
    },

    forgetRecent(path) {
      const recent = get().settings.recent.filter((p) => p !== path)
      set((s) => ({ settings: { ...s.settings, recent } }))
      void api().setSettings({ recent })
    },

    setOpenError(e) {
      set({ openError: e })
    },

    async initAndOpen(path) {
      const r = await api().initHere(path)
      if (!r.ok) {
        set({ openError: { text: r.error, path, code: 'git' } })
        return false
      }
      set({ openError: null })
      await get().open(r.value)
      return true
    },

    activateIndex(i) {
      const t = get().tabs[i]
      if (t) get().activate(t.root)
    },

    async reload(rootArg, quiet, why) {
      const root = rootArg ?? get().active
      if (!root || !tab(root)) return
      const cur = tab(root)!
      const gen = cur.gen + 1
      // Keep what was loaded, so a reload from the watcher doesn't throw away your scroll.
      const want = Math.min(RELOAD_CAP, Math.max(PAGE, Math.ceil(cur.commits.length / PAGE) * PAGE))
      const view = viewOf(root)
      patchTab(root, null, { gen, loading: true, error: undefined })

      // The graph doesn't wait for `git status` (0.7 s on a big repository): if status is late,
      // the WIP row is added when it arrives.
      let status: WorkStatus | undefined
      let statusDone = false
      const stP = api()
        .status(root)
        .then((r) => {
          status = r.ok ? r.value : undefined
          statusDone = true
        })
      const [refs, page] = await Promise.all([api().refs(root), api().log(root, 0, want, view)])
      if (!page.ok) {
        patchTab(root, gen, { loading: false, error: page.error })
        return
      }
      const refList = refs.ok ? refs.value : undefined
      // Something hidden or shown alone was deleted meanwhile: forget it, and read again without it.
      const kept = refList ? prune(view, refList) : view
      if (kept !== view && viewOf(root) === view) return get().setGraphView(root, kept)
      const commits = page.value.commits
      // As drawnHead, for the commits just read.
      const head = view?.only && !commits.some((x) => x.hash === refList?.head.hash) ? undefined : refList?.head.hash
      // Asked once: an answer that lands during the layout below is one that is still to come.
      const inTime = statusDone
      // Until then the row stays as it was: gone and back would flicker, and with many files that is a second.
      const c = compose(commits, stashesIn(root, refList), inTime ? status : tab(root)?.status, head, page.value.end)
      const lay = await layoutAll(c.list, c.wip)
      // What is selected now, not when the reading began: a click meanwhile counts.
      const keepSel = tab(root)?.selected
      // Also kept: the uncommitted row while `git status` is still on its way, a stash the graph doesn't show.
      const stays = !!keepSel && (lay.index.has(keepSel) || (keepSel === WIP && !inTime) || !!refList?.stashes?.some((s) => s.hash === keepSel))
      const selected = stays ? keepSel! : null
      const arrived = quiet ? new Map<string, number>() : arrivals(commits, tab(root)?.index ?? new Map(), refList)
      // 바깥 작업 재생 (12-21): not the app's own write — what a terminal or an agent did, or an automatic fetch brought.
      const outside = (why === 'external' || why === 'auto') && !quiet && get().settings.replay !== false
      const told = outside ? replayEvents(tab(root)?.refs, refList, commits, tab(root)?.index ?? new Map()) : []
      patchTab(root, gen, (t) => ({
        commits,
        ...(arrived.size ? { arrived } : {}),
        list: c.list,
        wip: c.wip,
        placed: c.placed,
        ...lay,
        loading: false,
        end: page.value.end,
        refs: refList,
        status: inTime ? status : t.status,
        selected,
        detail: selected ? t.detail : undefined,
        focus: null,
        ...(t.draft?.amend && t.draft.of && t.draft.of !== refList?.head.hash ? { draft: unamend(t.draft) } : {})
      }))
      if (arrived.size) setTimeout(() => patchTab(root, null, (t) => (t.arrived === arrived ? { arrived: undefined } : {})), ARRIVED_MS)
      // Only what this read put on screen: a read that was overtaken tells nothing, the next one sees the same step.
      if (told.length && tab(root)?.gen === gen) useReplay.getState().add(root, told, get().tabs.map((x) => x.root))
      if (!inTime) void stP.then(() => applyStatus(root, gen, status)).then(() => get().refreshDiff(root))
      else void get().refreshDiff(root)
      const t = tab(root)
      if (t && t.gen === gen) {
        if (!selected && t.list.length) void get().select(root, t.list[0].hash)
        // The detail of the selected commit may be stale (amend, new refs): read it again.
        else if (selected && selected !== WIP) {
          // What is shown stays until the answer: blanking it would drop the focus out of the file list.
          if (t.detail?.hash !== selected || !t.detail.value) void get().select(root, selected)
          else
            void api()
              .show(root, selected)
              .then((r) => patchTab(root, gen, (t2) => (t2.selected === selected ? { detail: r.ok ? { hash: selected, value: r.value } : { hash: selected, error: r.error } } : {})))
        }
      }
    },

    async refresh(root) {
      set((s) => ({ turned: s.turned + 1 }))
      await get().reload(root)
    },

    async refreshStatus(rootArg) {
      const root = rootArg ?? get().active
      const t = root ? tab(root) : undefined
      if (!root || !t || t.loading) return
      const r = await api().status(root)
      await applyStatus(root, t.gen, r.ok ? r.value : undefined)
      await get().refreshDiff(root)
    },

    async look() {
      const root = get().active
      const t = root ? tab(root) : undefined
      if (!root || !t || t.loading || t.repo?.running) return
      const r = await api().status(root, true)
      const now = tab(root)
      // Read again or written to meanwhile: that brings its own status.
      if (!r.ok || !now || now.gen !== t.gen || now.repo?.running) return
      if (!same(r.value, now.status)) await applyStatus(root, t.gen, r.value)
      await get().refreshDiff(root, true)
    },

    async loadMore(root) {
      const t = tab(root)
      if (!t || t.loading || t.end) return
      const gen = t.gen
      patchTab(root, gen, { loading: true })
      const page = await api().log(root, t.commits.length, PAGE, viewOf(root))
      if (!page.ok) {
        patchTab(root, gen, { loading: false, error: page.error })
        return
      }
      const cur = tab(root)
      if (!cur || cur.gen !== gen) return
      const placed = new Set(cur.placed)
      const chunk = insertStashes(page.value.commits, stashesIn(root, cur.refs), placed, page.value.end)
      const out = await layoutAsync(chunk.map((c) => toInput(c, false)), cur.layout)
      patchTab(root, gen, (t2) => {
        const base = t2.list.length
        const index = new Map(t2.index)
        chunk.forEach((c, i) => index.set(c.hash, base + i))
        return {
          commits: [...t2.commits, ...page.value.commits],
          list: [...t2.list, ...chunk],
          placed,
          rows: [...t2.rows, ...out.rows],
          layout: out.state,
          lanes: Math.max(t2.lanes, maxWidth(out.rows)),
          index,
          loading: false,
          end: page.value.end,
          layoutMs: out.ms
        }
      })
    },

    async select(root, hash) {
      const t = tab(root)
      if (!t) return
      // A diff belongs to what was selected: the commit's file, or (WIP) an uncommitted file.
      const d = t.diff
      const keep = d && (d.req.kind === 'commit' || d.req.kind === 'against' ? d.req.hash === hash : hash === WIP)
      patchTab(root, null, { selected: hash, ...(keep ? {} : { diff: undefined }), ...(t.compare && t.compare.hash !== hash ? { compare: undefined } : {}) })
      if (!hash || hash === WIP) {
        patchTab(root, null, { detail: undefined })
        return
      }
      const cur = tab(root)
      if (cur?.detail?.hash === hash && cur.detail.value) return
      patchTab(root, null, { detail: { hash } })
      const r = await api().show(root, hash)
      patchTab(root, null, (t2) =>
        t2.selected === hash ? { detail: r.ok ? { hash, value: r.value } : { hash, error: r.error } } : {}
      )
    },

    async reveal(root, hash) {
      // Over the graph: out of the way, the commit is down there.
      if (tab(root)?.file) patchTab(root, null, { file: undefined })
      // Load pages until the commit appears (capped), then select it.
      let loads = 0
      for (let spins = 0; spins < 400 && loads < 40; spins++) {
        const t = tab(root)
        if (!t) return false
        if (t.index.has(hash)) {
          await get().select(root, hash)
          return true
        }
        if (t.end && !t.loading) {
          // Not drawn because of 숨기기 · 이것만 보기: asked for by name, so it is shown again.
          if (!viewOf(root)) return false
          await get().setGraphView(root, undefined)
          continue
        }
        if (t.loading) {
          await new Promise((r) => setTimeout(r, 50))
          continue
        }
        loads++
        await get().loadMore(root)
      }
      return false
    },

    setTheme(raw) {
      if (raw === FOLLOW_SYSTEM) return get().setFollowSystem(true)
      const id = resolveThemeId(raw)
      set((s) => ({ settings: { ...s.settings, theme: id, themeFollowSystem: false } }))
      void api().setSettings({ theme: id, themeFollowSystem: false })
    },

    setFollowSystem(on) {
      // Turning it off keeps what is on screen now (낮 in light mode), not the theme saved before.
      const theme = on ? get().settings.theme : selectThemeId(get())
      set((s) => ({ settings: { ...s.settings, theme, themeFollowSystem: on } }))
      void api().setSettings({ theme, themeFollowSystem: on })
    },

    setSystemDark(dark) {
      if (get().systemDark !== dark) set({ systemDark: dark })
    },

    setLayout(patch) {
      set((s) => ({ settings: { ...s.settings, layout: { ...s.settings.layout, ...patch } } }))
      void api().setSettings({ layout: { ...get().settings.layout } })
    },

    setPreview(cmd, label) {
      // A typed address can hold a token (복제 by URL): masked here like in the records.
      set({ preview: cmd && redact(cmd), previewLabel: cmd ? (label ?? null) : null })
    },

    setHint(hint) {
      if (get().hint !== hint) set({ hint })
    },

    pushCommand(rec) {
      set((s) => {
        // A running write is reported again when it ends: replace it in place.
        const i = s.commands.findIndex((c) => c.id === rec.id)
        if (i >= 0) {
          const next = s.commands.slice()
          next[i] = rec
          return { commands: next }
        }
        return { commands: [rec, ...s.commands].slice(0, 200) }
      })
    },

    setRepoState(root, st) {
      const left = st.stashLeft
      patchTab(root, null, { repo: st, ...(left ? { band: { k: 'stash-left', ...left } } : {}) })
    },

    async run(root, action, opt = {}) {
      let spec
      try {
        spec = commandFor(action)
      } catch (e) {
        patchTab(root, null, { band: { k: 'notice', text: (e as Error).message } })
        return false
      }
      // 설정 › 저장소 › 보호 브랜치 (M4b): writes to its history ask first, with a line that says why.
      const t0 = tab(root)
      const guard = protectNote(action, t0?.refs?.head.branch, get().settings.repos?.[root])
      const danger = guard ? (spec.danger ? `${spec.danger} · ${guard}` : guard) : spec.danger
      if (danger && !opt.confirmed) {
        patchTab(root, null, { band: { k: 'confirm', text: danger, action, ok: spec.label, then: opt.then, severe: spec.severe } })
        return false
      }
      patchTab(root, null, { band: undefined })
      get().setHint(null)
      // Where the rows are now: by the time git is done the list may already be drawn without them.
      const rows = action.kind === 'discard' || action.kind === 'clean' ? dustRows(action.paths) : action.kind === 'stash-drop' && action.hash ? dustRows([action.hash]) : []
      const sent = t0?.draft
      const r = await api().write(root, action)
      if (!r.ok) {
        // The file had something to lose that `git status` here did not show: ask again, saying so.
        if (action.kind === 'restore-file' && !action.dirty && r.failure?.kind === 'dirty') return get().run(root, { ...action, dirty: true })
        const band: Band =
          action.kind === 'pull' && r.failure?.kind === 'diverged' ? { k: 'diverged', result: r } : { k: 'fail', action, result: r }
        patchTab(root, null, { band })
        return false
      }
      const fx = r.notice ? null : motionFor(action)
      if (r.notice) patchTab(root, null, { band: { k: 'notice', text: noticeText(r.notice) } })
      else if (spec.remote) {
        const [verb, where] = spec.label.split(' · ')
        patchTab(root, null, { toast: { title: t('toast.done', { what: `${verb[0].toUpperCase()}${verb.slice(1)}` }), sub: where ?? spec.label, at: Date.now(), fx: fx ?? undefined } })
      } else if (fx) patchTab(root, null, { fx: { kind: fx, at: Date.now() } })
      if (rows.length) patchTab(root, null, (s) => ({ dust: addDust(s.dust, rows, Date.now()) }))
      // What came out of a stash is uncommitted work: show it.
      if (/^stash-(pop|apply|branch|file)$/.test(action.kind)) void get().select(root, WIP)
      // Written while a slow hook ran: that is the next commit's message.
      if (action.kind === 'commit') patchTab(root, null, (t) => ({ draft: t.draft.summary === sent?.summary && t.draft.body === sent.body ? { summary: '', body: '', amend: false } : { ...t.draft, amend: false } }))
      // What was agreed to runs on — but a branch it has just switched to may be a protected one: that asks here.
      let on = action.kind === 'switch' ? action.name : undefined
      const then = opt.then ?? []
      for (const [i, next] of then.entries()) {
        const note = on && protectNote(next, on, get().settings.repos?.[root])
        if (note) {
          const s = commandFor(next)
          patchTab(root, null, { band: { k: 'confirm', text: s.danger ? `${s.danger} · ${note}` : note, action: next, ok: s.label, then: then.slice(i + 1), severe: s.severe } })
          return false
        }
        if (!(await get().run(root, next, { confirmed: true }))) return false
        if (next.kind === 'switch') on = next.name
      }
      return true
    },

    setBand(root, band) {
      patchTab(root, null, { band })
    },

    setDraft(root, patch) {
      patchTab(root, null, (t) => ({ draft: { ...t.draft, ...patch } }))
    },

    setToast(root, toast) {
      patchTab(root, null, { toast })
    },

    dismissToast(root) {
      patchTab(root, null, { toast: undefined })
    },

    clearFx(root) {
      patchTab(root, null, { fx: undefined })
    },

    clearDust(root) {
      patchTab(root, null, { dust: undefined })
    },

    setMotion(motion) {
      set((s) => ({ settings: { ...s.settings, motion } }))
      void api().setSettings({ motion })
    },

    setFocus(root, hash) {
      if (tab(root)?.focus === hash) return
      patchTab(root, null, { focus: hash })
    },

    async openDiff(root, req) {
      const key = diffKey(req)
      const cur = tab(root)?.diff
      if (cur && diffKey(cur.req) === key && cur.value !== undefined && !cur.error) return
      patchTab(root, null, { diff: { req, sel: [] } })
      const ws = get().settings.diff?.ws
      const r = await api().diff(root, req, false, ws)
      if (!get().settings.diff?.ws !== !ws) return
      patchTab(root, null, (t) =>
        t.diff && diffKey(t.diff.req) === key
          ? { diff: r.ok ? { ...t.diff, value: r.value.file, truncated: r.value.truncated } : { ...t.diff, error: r.error } }
          : {}
      )
    },

    closeDiff(root) {
      patchTab(root, null, { diff: undefined })
    },

    toggleDiff(root, req) {
      const cur = tab(root)?.diff
      if (cur && diffKey(cur.req) === diffKey(req)) get().closeDiff(root)
      else void get().openDiff(root, req)
    },

    async refreshDiff(root, quiet) {
      const c = tab(root)?.compare
      if (c) {
        const r = await api().compare(root, c.hash, quiet)
        const kept = quiet && r.ok && same(r.value, c.files)
        patchTab(root, null, (t) => (!kept && t.compare?.hash === c.hash ? { compare: r.ok ? { hash: c.hash, files: r.value } : { hash: c.hash, error: r.error } } : {}))
      }
      const d = tab(root)?.diff
      if (!d || (d.req.kind !== 'work' && d.req.kind !== 'against')) return
      const req = d.req
      const key = diffKey(req)
      // The file may have moved between the lists (all staged now): follow it.
      const st = tab(root)?.status
      const f = st?.files.find((x) => x.path === req.path)
      let next: DiffReq = req
      if (f && req.kind === 'work') {
        const hasUnstaged = f.y !== '.' && f.kind !== 'untracked'
        const hasStaged = f.x !== '.' && f.x !== '?' && f.kind !== 'untracked'
        if (f.kind === 'untracked') next = { kind: 'work', path: f.path, staged: false, untracked: true }
        else if (req.staged && !hasStaged && hasUnstaged) next = { kind: 'work', path: f.path, staged: false }
        else if (!req.staged && !hasUnstaged && hasStaged) next = { kind: 'work', path: f.path, staged: true, from: f.from }
        else if (req.untracked) next = { kind: 'work', path: f.path, staged: hasStaged, from: f.from }
      }
      const ws = get().settings.diff?.ws
      const r = await api().diff(root, next, quiet, ws)
      if (!get().settings.diff?.ws !== !ws) return
      // Nothing new: what is picked, scrolled or selected in it stays as it is.
      if (quiet && r.ok && diffKey(next) === key && !d.error && same(r.value.file, d.value)) return
      patchTab(root, null, (t) => {
        if (!t.diff || diffKey(t.diff.req) !== key) return {}
        if (!r.ok) return { diff: { ...t.diff, error: r.error } }
        const stays = diffKey(next) === key
        return {
          diff: {
            req: next,
            value: r.value.file,
            truncated: r.value.truncated,
            sel: stays ? keepPicks(t.diff.value, t.diff.sel, r.value.file) : [],
            anchor: undefined
          }
        }
      })
    },

    openFile(root, file) {
      patchTab(root, null, { file })
    },

    async compareWith(root, hash) {
      if (!hash) {
        patchTab(root, null, (t) => ({ compare: undefined, ...(t.diff?.req.kind === 'against' ? { diff: undefined } : {}) }))
        return
      }
      if (!(await get().reveal(root, hash))) return
      patchTab(root, null, { compare: { hash }, diff: undefined })
      await get().refreshDiff(root)
    },

    async setGraphView(root, view) {
      const graphView = { ...(get().settings.graphView ?? {}) }
      if (view) graphView[root] = view
      else delete graphView[root]
      set((s) => ({ settings: { ...s.settings, graphView } }))
      void api().setSettings({ graphView })
      await get().reload(root, true)
    },

    pickLines(root, how) {
      patchTab(root, null, (t) => {
        const d = t.diff
        if (!d?.value) return {}
        if (how.set) return { diff: { ...d, sel: how.set, anchor: undefined } }
        const key = how.toggle ?? how.range!
        if (how.range && d.anchor) {
          const [h1, i1] = d.anchor.split(':').map(Number)
          const [h2, i2] = key.split(':').map(Number)
          if (h1 === h2) {
            const lo = Math.min(i1, i2)
            const hi = Math.max(i1, i2)
            const keys = changeKeys(d.value, h1).filter((k) => {
              const i = Number(k.split(':')[1])
              return i >= lo && i <= hi
            })
            return { diff: { ...d, sel: [...new Set([...d.sel, ...keys])], anchor: key } }
          }
        }
        const has = d.sel.includes(key)
        return { diff: { ...d, sel: has ? d.sel.filter((k) => k !== key) : [...d.sel, key], anchor: key } }
      })
    },

    setDiffView(patch) {
      const cur = get().settings.diff ?? { split: false, wide: false }
      const diff = { ...cur, ...patch }
      set((s) => ({ settings: { ...s.settings, diff } }))
      void api().setSettings({ diff })
      if (!patch.ws === !cur.ws || !('ws' in patch)) return
      // Another reading of the same file: lines picked in the old one mean nothing in it.
      for (const x of get().tabs) {
        if (!x.diff) continue
        patchTab(x.root, null, { diff: undefined })
        void get().openDiff(x.root, x.diff.req)
      }
    },

    setRepoRules(root, patch) {
      const repos = { ...(get().settings.repos ?? {}) }
      const next: RepoRules = { ...(repos[root] ?? {}), ...patch }
      for (const k of Object.keys(next) as (keyof RepoRules)[]) if (next[k] === undefined) delete next[k]
      if (Object.keys(next).length) repos[root] = next
      else delete repos[root]
      set((s) => ({ settings: { ...s.settings, repos } }))
      void api().setSettings({ repos })
    },

    toggleGroup(key) {
      const cur = get().settings.collapsed ?? []
      const collapsed = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]
      set((s) => ({ settings: { ...s.settings, collapsed } }))
      void api().setSettings({ collapsed })
    },

    hideStashes(root, hashes, hide) {
      const all = get().settings.hiddenStashes ?? {}
      const there = new Set((tab(root)?.refs?.stashes ?? []).map((s) => s.hash))
      // Stashes that are gone leave the list too.
      const rest = (all[root] ?? []).filter((h) => there.has(h) && !hashes.includes(h))
      const { [root]: _, ...others } = all
      const next = hide ? [...rest, ...hashes] : rest
      const hiddenStashes = next.length ? { ...others, [root]: next } : others
      set((s) => ({ settings: { ...s.settings, hiddenStashes } }))
      void api().setSettings({ hiddenStashes })
      void get().reload(root)
    },

    askUndo(root) {
      const t = tab(root)
      if (!t || t.repo?.running || !t.repo?.undo || t.repo.undo.off) return
      patchTab(root, null, { band: { k: 'undo' } })
    },

    async undo(root) {
      patchTab(root, null, { band: undefined })
      const r = await api().undo(root)
      if (!r.ok) {
        patchTab(root, null, { band: { k: 'fail', result: r } })
        return false
      }
      patchTab(root, null, { band: { k: 'notice', text: t('toast.undone') }, fx: { kind: 'undo', at: Date.now() } })
      return true
    },

    setLang(l) {
      if (l === get().lang) return
      setLang(l)
      document.documentElement.lang = l
      // The settings sheet is drawn again too: it stays on the section the choice is in.
      set({ lang: l, settingsSection: 'general' })
      // Rows made with words in them (the uncommitted row …) are read again.
      for (const x of get().tabs) void get().reload(x.root)
    },

    toggleHistory(open) {
      set((s) => ({ historyOpen: open ?? !s.historyOpen }))
    },

    toggleSettings(open, section) {
      set((s) => ({ settingsOpen: open ?? !s.settingsOpen, settingsSection: section }))
    }
  }
})

export { lineKey }

function noticeText(n: string): string {
  if (/No local changes to save/i.test(n)) return t('toast.nothingToStash')
  if (/nothing to commit/i.test(n)) return t('toast.nothingToCommit')
  return n
}

/** The theme on screen (the saved one, or 밤 · 낮 by the Mac's appearance when following it). */
export const selectThemeId = (s: State): string => effectiveThemeId(s.settings.theme, s.settings.themeFollowSystem, s.systemDark)
