// interactive rebase state of each tab (M4b), kept apart from store.ts like conflict.ts: the view
// edits a list; 「다시 정리 시작」 runs one write through the main store's `run` (queue · command
// line · Undo · conflict band behave as for any other button).
import { create } from 'zustand'
import type { WriteAction } from '@shared/commands'
import { moveItem, type RebasePlan, type TodoItem, type TodoOp } from '@shared/rebase'
import { protectNote } from '@shared/rules'
import { useStore } from './store'

export interface RebaseEdit {
  /** The commit the user picked 「여기서부터」 on */
  from: string
  plan?: RebasePlan
  error?: string
  items: TodoItem[]
  /** Hashes in the old order (to tell 「순서를 바꿉니다」) */
  original: string[]
  sel: number
  /** Index whose message is being edited (reword) */
  editing: number | null
  /** Text in the reword box */
  text: string
  /** The confirm strip is showing */
  confirm: boolean
}

interface RState {
  edits: Record<string, RebaseEdit | undefined>
  open(root: string, from: string): Promise<void>
  /** HEAD moved while the list was open: commits that came are added, what was chosen stays */
  follow(root: string): Promise<void>
  close(root: string): void
  select(root: string, i: number): void
  setOp(root: string, i: number, op: TodoOp): void
  move(root: string, from: string | number, to: number): void
  editMessage(root: string, i: number | null): void
  setText(root: string, text: string): void
  saveMessage(root: string): void
  askStart(root: string, on: boolean): void
  start(root: string): Promise<boolean>
}

const main = () => useStore.getState()

/** The write 「다시 정리 시작」 runs. */
export function rebaseAction(e: RebaseEdit): WriteAction | null {
  if (!e.plan) return null
  return {
    kind: 'rebase-i',
    base: e.plan.base,
    branch: e.plan.branch ?? undefined,
    items: e.items,
    head: e.plan.head,
    pushed: e.plan.commits.filter((c) => c.pushed && e.items.some((i) => i.hash === c.hash)).length,
    what: e.plan.baseName
  }
}

export const useRebase = create<RState>((set, get) => {
  const patch = (root: string, f: (e: RebaseEdit) => Partial<RebaseEdit>) =>
    set((s) => {
      const e = s.edits[root]
      return e ? { edits: { ...s.edits, [root]: { ...e, ...f(e) } } } : {}
    })

  return {
    edits: {},

    async open(root, from) {
      set((s) => ({ edits: { ...s.edits, [root]: { from, items: [], original: [], sel: 0, editing: null, text: '', confirm: false } } }))
      const r = await window.tail.rebasePlan(root, from)
      patch(root, (e) => {
        if (e.from !== from) return {}
        if (!r.ok) return { error: r.error }
        const items: TodoItem[] = r.value.commits.map((c) => ({ op: 'pick', hash: c.hash, subject: c.subject, message: c.message }))
        return { plan: r.value, items, original: items.map((i) => i.hash), sel: Math.max(0, items.length - 1) }
      })
    },

    async follow(root) {
      const e = get().edits[root]
      if (!e?.plan) return
      const r = await window.tail.rebasePlan(root, e.from)
      const now = get().edits[root]
      if (now?.plan !== e.plan) return
      if (!r.ok || r.value.branch !== e.plan!.branch) return get().close(root)
      const there = new Set(r.value.commits.map((c) => c.hash))
      // Rewritten below: nothing chosen here fits any more.
      if (!now.items.every((i) => there.has(i.hash))) return void get().open(root, e.from)
      const had = new Set(now.original)
      const fresh: TodoItem[] = r.value.commits.filter((c) => !had.has(c.hash)).map((c) => ({ op: 'pick', hash: c.hash, subject: c.subject, message: c.message }))
      patch(root, (x) => ({ plan: r.value, items: [...x.items, ...fresh], original: r.value.commits.map((c) => c.hash), confirm: false }))
    },

    close(root) {
      set((s) => ({ edits: { ...s.edits, [root]: undefined } }))
    },

    select(root, i) {
      patch(root, (e) => ({ sel: Math.max(0, Math.min(i, e.items.length - 1)) }))
    },

    setOp(root, i, op) {
      patch(root, (e) => {
        if (!e.items[i]) return {}
        const items = e.items.slice()
        items[i] = { ...items[i], op }
        // reword opens the message box right away
        return { items, sel: i, confirm: false, ...(op === 'reword' ? { editing: i, text: items[i].message ?? items[i].subject } : {}) }
      })
    },

    move(root, from, to) {
      patch(root, (e) => {
        const i = typeof from === 'number' ? from : e.items.findIndex((x) => x.hash === from)
        if (i < 0 || to < 0 || to >= e.items.length) return {}
        return { items: moveItem(e.items, i, to), sel: to, confirm: false, editing: null }
      })
    },

    editMessage(root, i) {
      patch(root, (e) => (i === null ? { editing: null } : { editing: i, sel: i, text: e.items[i]?.message ?? e.items[i]?.subject ?? '' }))
    },

    setText(root, text) {
      patch(root, () => ({ text }))
    },

    saveMessage(root) {
      patch(root, (e) => {
        if (e.editing === null || !e.items[e.editing]) return {}
        const items = e.items.slice()
        const it = items[e.editing]
        const same = e.text.trim() === (it.message ?? it.subject).trim()
        items[e.editing] = { ...it, message: e.text, op: same && it.op === 'reword' ? 'pick' : 'reword' }
        return { items, editing: null, confirm: false }
      })
    },

    askStart(root, on) {
      patch(root, () => ({ confirm: on }))
    },

    async start(root) {
      const e = get().edits[root]
      const a = e && rebaseAction(e)
      if (!a) return false
      const ok = await main().run(root, a, { confirmed: true })
      // Done, or stopped on a conflict (the conflict band takes over): the list has served.
      const stopped = !ok && main().tabs.find((t) => t.root === root)?.band?.k === 'fail'
      const conflict = stopped && (main().tabs.find((t) => t.root === root)?.band as { result?: { failure?: { kind?: string } } })?.result?.failure?.kind === 'conflict'
      if (ok || conflict) get().close(root)
      else patch(root, () => ({ confirm: false }))
      return ok
    }
  }
})

// The list is of the commits up to HEAD: when that moves (a terminal, an agent), it follows.
useStore.subscribe((s, was) => {
  if (s.tabs === was.tabs) return
  for (const t of s.tabs) {
    const e = useRebase.getState().edits[t.root]
    if (!e?.plan || t.repo?.running) continue
    const old = was.tabs.find((x) => x.root === t.root)
    if (old?.refs !== t.refs && t.refs && (t.refs.head.hash !== e.plan.head || (t.refs.head.branch ?? null) !== (e.plan.branch ?? null))) void useRebase.getState().follow(t.root)
  }
})

/** The extra line of the confirm strip on a protected branch (설정 › 저장소). */
export function protectLine(root: string, e: RebaseEdit): string | null {
  const a = rebaseAction(e)
  return a ? protectNote(a, e.plan?.branch, main().settings.repos?.[root]) : null
}
