import { create } from 'zustand'
import { enqueue, inTabOrder, type ReplayEvent, type ReplayGroup } from './replay'

/** A repository has to be quiet this long before its story is told: an agent works in bursts. */
export const SETTLE_MS = 2000

interface ReplayState {
  /** Told once the repositories go quiet */
  pending: readonly ReplayGroup[]
  /** On screen, one repository after another */
  groups: readonly ReplayGroup[]
  /** How many events are shown so far, over all groups */
  shown: number
  open: boolean
  /** What one read of a repository found. While the window is open it joins the end of the story. */
  add(root: string, events: readonly ReplayEvent[], tabs?: readonly string[]): void
  next(): void
  /** The rest of the repository being told appears at once; the next one goes on as before. */
  skip(): void
  close(): void
}

let quiet: ReturnType<typeof setTimeout> | undefined
/** The tabs as they stood at the last read: the order the repositories are told in. */
let order: readonly string[] = []

export const useReplay = create<ReplayState>((set, get) => ({
  pending: [],
  groups: [],
  shown: 0,
  open: false,

  add(root, events, tabs) {
    if (!events.length) return
    if (tabs) order = tabs
    if (get().open) return set((s) => ({ groups: enqueue(s.groups, root, events) }))
    set((s) => ({ pending: enqueue(s.pending, root, events) }))
    clearTimeout(quiet)
    quiet = setTimeout(() => set((s) => (s.pending.length ? { groups: inTabOrder(s.pending, order), pending: [], shown: 0, open: true } : {})), SETTLE_MS)
  },

  next() {
    set((s) => ({ shown: Math.min(s.shown + 1, total(s.groups)) }))
  },

  skip() {
    set((s) => {
      let end = 0
      for (const g of s.groups) {
        end += g.events.length
        if (end > s.shown) return { shown: end }
      }
      return {}
    })
  },

  close() {
    clearTimeout(quiet)
    set({ open: false, groups: [], pending: [], shown: 0 })
  }
}))

export const total = (groups: readonly ReplayGroup[]): number => groups.reduce((n, g) => n + g.events.length, 0)
