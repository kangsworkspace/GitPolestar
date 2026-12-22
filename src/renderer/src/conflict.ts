// Conflict state of each tab (M4a), kept apart from store.ts: it follows the main store (every
// reload / status refresh re-reads what is stopped) and runs its writes through the same `run`,
// so confirm bands, the command line, the queue and Undo all behave as for any other button.
import { create } from 'zustand'
import type { WriteAction } from '@shared/commands'
import {
  buildResult,
  checkoutFlag,
  emptyPicks,
  isLineMergeable,
  keepEol,
  quickPick,
  remaining,
  resultRows,
  seqOp,
  type ChunkPick,
  type ConflictState,
  type MergeDoc,
  type Quick
} from '@shared/conflict'
import { t } from '@shared/i18n'
import type { StatusFile } from '@shared/types'
import { useStore, WIP, type Tab } from './store'
import './conflict.css'

export interface MergeEdit {
  path: string
  doc?: MergeDoc
  error?: string
  picks: ChunkPick[]
  /** Conflict index the keys act on (F7 moves it) */
  focus: number
  /** Set when the result is edited by hand: the text to save */
  edited?: string
  problem?: string
}

interface PerRepo {
  c: ConflictState | null
  /** Conflicted paths seen during this stop (resolved = seen and no longer unmerged) */
  seen: string[]
  /** Commit message being edited for --continue */
  message?: string
  /** The stop began while the WIP row was not there yet (`git status` still on its way): select it when it comes */
  late?: boolean
}

interface CState {
  repos: Record<string, PerRepo>
  merge: Record<string, MergeEdit | undefined>
  refresh(root: string): Promise<void>
  openMerge(root: string, path: string): Promise<void>
  closeMerge(root: string): void
  setPick(root: string, i: number, f: (p: ChunkPick) => ChunkPick): void
  setFocus(root: string, i: number): void
  move(root: string, dir: 1 | -1): void
  setEdited(root: string, text: string | undefined): void
  save(root: string): Promise<void>
  setMessage(root: string, m: string): void
}

const main = () => useStore.getState()
const tabOf = (root: string) => main().tabs.find((t) => t.root === root)

export const useConflict = create<CState>((set, get) => ({
  repos: {},
  merge: {},

  async refresh(root) {
    const c = await window.tail.conflict(root)
    const t = tabOf(root)
    const unmerged = (t?.status?.files ?? []).filter((f) => f.kind === 'unmerged').map((f) => f.path)
    const prev = get().repos[root]
    const sameStop = !!prev?.c && !!c && prev.c.key === c.key
    const seen = c ? [...new Set([...(sameStop ? prev!.seen : []), ...unmerged])] : []
    const message = sameStop ? prev!.message : c?.message
    // A new stop: show the conflict list (the WIP row's panel).
    const show = !!c && !!t && t.selected !== WIP && (!prev?.c || !!prev.late)
    const late = show && t.list[0]?.hash !== WIP
    set((s) => ({ repos: { ...s.repos, [root]: { c, seen, message, late } } }))
    if (!c) {
      if (get().merge[root]) get().closeMerge(root)
      return
    }
    if (show && !late) void main().select(root, WIP)
    // The open file was resolved elsewhere (terminal, whole-file pick): follow.
    const m = get().merge[root]
    // The next commit of a rebase stopped (「건너뛰기」): the same file has another conflict now.
    const again = !!m && !!prev?.c && !sameStop
    if (m && again && unmerged.includes(m.path)) void get().openMerge(root, m.path)
    else if (m && t?.status && !unmerged.includes(m.path)) {
      const next = nextFile(root, m.path)
      if (next) void get().openMerge(root, next)
      else get().closeMerge(root)
    }
  },

  async openMerge(root, path) {
    set((s) => ({ merge: { ...s.merge, [root]: { path, picks: [], focus: 0 } } }))
    const r = await window.tail.mergeDoc(root, path)
    set((s) => {
      const cur = s.merge[root]
      if (!cur || cur.path !== path) return {}
      if (!r.ok) return { merge: { ...s.merge, [root]: { ...cur, error: r.error } } }
      const picks = r.value.merged ? emptyPicks(r.value.merged) : []
      return { merge: { ...s.merge, [root]: { ...cur, doc: r.value, picks } } }
    })
  },

  closeMerge(root) {
    set((s) => ({ merge: { ...s.merge, [root]: undefined } }))
  },

  setPick(root, i, f) {
    set((s) => {
      const m = s.merge[root]
      if (!m || !m.picks[i]) return {}
      const picks = m.picks.slice()
      picks[i] = f(picks[i])
      return { merge: { ...s.merge, [root]: { ...m, picks, focus: i, problem: undefined } } }
    })
  },

  setFocus(root, i) {
    set((s) => {
      const m = s.merge[root]
      return m ? { merge: { ...s.merge, [root]: { ...m, focus: Math.max(0, Math.min(i, m.picks.length - 1)) } } } : {}
    })
  },

  move(root, dir) {
    const m = get().merge[root]
    if (!m || !m.picks.length) return
    const n = m.picks.length
    // F7: the next undecided conflict, wrapping; when all are decided, just the next one.
    for (let k = 1; k <= n; k++) {
      const i = (m.focus + dir * k + n * 2) % n
      if (!m.picks[i].decided) return get().setFocus(root, i)
    }
    get().setFocus(root, (m.focus + dir + n) % n)
  },

  setEdited(root, text) {
    set((s) => {
      const m = s.merge[root]
      return m ? { merge: { ...s.merge, [root]: { ...m, edited: text, problem: undefined } } } : {}
    })
  },

  async save(root) {
    const m = get().merge[root]
    const w = m?.doc?.merged
    if (!m || !w) return
    let content: string
    if (m.edited !== undefined) {
      if (/^(<{7}|>{7}|={7})( |$)/m.test(m.edited)) {
        set((s) => ({ merge: { ...s.merge, [root]: { ...m, problem: t('merge.err.markers') } } }))
        return
      }
      content = keepEol(m.edited, w)
    } else {
      const left = remaining(m.picks)
      if (left) {
        set((s) => ({ merge: { ...s.merge, [root]: { ...m, problem: t('merge.err.undecided', { n: left }) } } }))
        get().move(root, 1)
        return
      }
      content = buildResult(w, m.picks)
    }
    const ok = await main().run(root, { kind: 'resolve-save', path: m.path, content })
    if (!ok) return
    await main().refreshStatus(root)
    const next = nextFile(root, m.path)
    if (next) void get().openMerge(root, next)
    else get().closeMerge(root)
  },

  setMessage(root, message) {
    set((s) => {
      const r = s.repos[root]
      return r ? { repos: { ...s.repos, [root]: { ...r, message } } } : {}
    })
  }
}))

// ---------- derived ----------

export interface ConflictFile {
  path: string
  /** porcelain XY for unmerged files; '' once resolved */
  xy: string
  resolved: boolean
}

/** Conflicted files of this stop: unresolved first (in git's order), then the resolved ones. */
export function conflictFiles(t: Tab | undefined, r: PerRepo | undefined): ConflictFile[] {
  const unmerged: StatusFile[] = (t?.status?.files ?? []).filter((f) => f.kind === 'unmerged')
  const open = unmerged.map((f) => ({ path: f.path, xy: f.x + f.y, resolved: false }))
  const done = (r?.seen ?? []).filter((p) => !unmerged.some((f) => f.path === p)).map((path) => ({ path, xy: '', resolved: true }))
  return [...open, ...done]
}

function nextFile(root: string, after: string): string | null {
  const files = conflictFiles(tabOf(root), useConflict.getState().repos[root]).filter((f) => !f.resolved && f.path !== after)
  return files[0]?.path ?? null
}

// ---------- actions (through the main store's run: confirm band · queue · command line) ----------

const run = (root: string, a: WriteAction, then?: WriteAction[]) => main().run(root, a, then ? { then } : undefined)

/** A whole file from one side (asks first), then git add. */
export function takeWhole(root: string, path: string, side: 'mine' | 'incoming'): void {
  const c = useConflict.getState().repos[root]?.c
  if (!c) return
  const who = side === 'mine' ? t('merge.who.mine', { name: c.mine.name }) : t('merge.who.incoming', { name: c.incoming.name })
  void run(root, { kind: 'checkout-side', path, flag: checkoutFlag(side, c), who }).then((ok) => {
    if (ok) void main().refreshStatus(root)
  })
}

/** Delete / add conflicts: keep the file as it is in the work tree, or delete it. */
export function keepFile(root: string, path: string): void {
  void run(root, { kind: 'stage', paths: [path] })
}
export function deleteFile(root: string, path: string): void {
  void run(root, { kind: 'resolve-delete', path })
}

export function continueAction(c: ConflictState, message?: string): WriteAction | null {
  const op = seqOp(c.op)
  if (!op || !c.canContinue) return null
  return { kind: 'seq', op, step: 'continue', message }
}

export function skipAction(c: ConflictState): WriteAction | null {
  const op = seqOp(c.op)
  if (!op || !c.canSkip) return null
  const what = c.step?.hash ? t('conflict.skipWhat', { hash: c.step.hash.slice(0, 7), subject: c.step.subject ? ` 「${c.step.subject}」` : '' }) : c.incoming.name
  return { kind: 'seq', op, step: 'skip', what }
}

export function abortAction(c: ConflictState): WriteAction {
  const op = seqOp(c.op)
  return op ? { kind: 'seq', op, step: 'abort' } : { kind: 'reset-merge', ...(c.keep ? { keep: c.keep } : {}) }
}

/** Undo · ⌘Z · 「그만두기」 while stopped: the red confirm band. */
export function askAbort(root: string): boolean {
  const c = useConflict.getState().repos[root]?.c
  if (!c) return false
  void run(root, abortAction(c))
  return true
}

export function runContinue(root: string): void {
  const r = useConflict.getState().repos[root]
  const a = r?.c && continueAction(r.c, r.message)
  if (a) void run(root, a).then(() => useConflict.getState().refresh(root))
}

export function runSkip(root: string): void {
  const c = useConflict.getState().repos[root]?.c
  const a = c && skipAction(c)
  if (a) void run(root, a)
}

/** First unresolved file that can be opened (text first). */
export function firstOpenFile(root: string): string | null {
  const files = conflictFiles(tabOf(root), useConflict.getState().repos[root]).filter((f) => !f.resolved)
  return (files.find((f) => isLineMergeable(f.xy)) ?? files[0])?.path ?? null
}

export { quickPick, resultRows, type Quick }

// Follow the main store: a reload (gen) or a status refresh re-reads the conflict state.
let last = new Map<string, { gen: number; status: unknown }>()
useStore.subscribe((s) => {
  const next = new Map<string, { gen: number; status: unknown }>()
  for (const t of s.tabs) {
    next.set(t.root, { gen: t.gen, status: t.status })
    const p = last.get(t.root)
    if (!p || p.gen !== t.gen || p.status !== t.status) void useConflict.getState().refresh(t.root)
  }
  last = next
})
