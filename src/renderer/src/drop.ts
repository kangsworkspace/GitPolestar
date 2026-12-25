// 이름표 · 별 끌어 놓기 (M5 · 12-24): the drag in progress, the label it is over (and whether the two would
// collide — the target's stars shake), and the small menu after the drop: Merge into the branch it was
// dropped on, Rebase when one of them is the current branch, 「PR 만들기」 between any two (GitKraken 결, 12-16).
// `at` is the commit row a branch sits on: components/JoinLine.tsx draws the line between the two.
import { create } from 'zustand'
import { dropMerges, dropPair, type DropPair, type DropRef } from '@shared/drop'
import { prPair, type PrPair } from '@shared/pr'
import { worktreeOf } from './actions'
import { useConflict } from './conflict'
import { usePr } from './pr'
import { useStore } from './store'
import { usePredict } from './predict'

export interface DropMenu {
  root: string
  /** Merge: the way it was dragged first */
  merges: DropPair[]
  /** Rebase: one of the two is the current branch */
  rebase: DropPair | null
  /** 「PR 만들기」 from the dragged one into the other */
  pr: PrPair | null
  x: number
  y: number
  /** Files that would collide (from 충돌 미리 알림), 0 = none known */
  clash: number
  line: Line
}

/** Two rows joined by the line. `back`: the merge goes from the second to the first. */
export interface Line {
  from: string
  to: string
  back: boolean
}

interface DState {
  src: (DropRef & { root: string; at: string }) | null
  /** Label key under the pointer, if dropping there would do something */
  over: string | null
  /** The row of `over`, and the merge a drop there offers first */
  to: string | null
  pair: DropPair | null
  /** The merge picked in the menu is running: light runs along the line */
  bond: (Line & { root: string }) | null
  /** Clash count for the label under the pointer (pairs asked so far, see pairKey) */
  clash: Record<string, number>
  menu: DropMenu | null
  /** After 「Merge」: that label glows once (두 별이 합쳐지며 빛남) */
  joined: { root: string; name: string; at: number } | null
  start(root: string, r: DropRef, at: string): void
  enter(key: string, dst: DropRef, at: string): void
  leave(key: string): void
  end(): void
  drop(dst: DropRef, at: string, x: number, y: number): void
  closeMenu(): void
  join(root: string, name: string): void
  setBond(bond: DState['bond']): void
}

const tabOf = (root: string) => useStore.getState().tabs.find((t) => t.root === root)
const headOf = (root: string) => tabOf(root)?.refs?.head.branch

/** Would the two collide? Uses the band's predictions when there is one, else asks once. */
export async function clashFiles(root: string, { head, other, switch: away }: DropPair): Promise<number> {
  const p = away ? undefined : usePredict.getState().repos[root]?.p
  const known = p?.items.find((it) => it.target === other)
  if (known) return known.files.length
  try {
    const r = await window.tail.predict(root, other, away && head)
    return r.items.find((it) => it.target === other)?.files.length ?? 0
  } catch {
    return 0
  }
}

export const useDrop = create<DState>((set, get) => ({
  src: null,
  over: null,
  to: null,
  pair: null,
  bond: null,
  clash: {},
  menu: null,
  joined: null,
  start(root, r, at) {
    set({ src: { ...r, root, at }, over: null, to: null, pair: null, menu: null })
  },
  enter(key, dst, at) {
    const s = get().src
    if (!s) return
    if (!canLand(dst)) return
    const pair = canDrop(dst)
    set({ over: key, to: at, pair })
    if (!pair) return
    const ck = pairKey(s.root, pair)
    if (ck in get().clash) return
    set((x) => ({ clash: { ...x.clash, [ck]: 0 } }))
    void clashFiles(s.root, pair).then((n) => set((x) => ({ clash: { ...x.clash, [ck]: n } })))
  },
  leave(key) {
    if (get().over === key) set({ over: null, to: null, pair: null })
  },
  end() {
    set({ src: null, over: null, to: null, pair: null })
  },
  drop(dst, at, x, y) {
    const s = get().src
    const pr = prDrop(dst)
    const merges = mergesOn(dst)
    set({ src: null, over: null, to: null, pair: null })
    if (!s || (!merges.length && !pr)) return
    const rebase = merges.length ? dropPair(s, dst, headOf(s.root)) : null
    const line = { from: s.at, to: at, back: !!merges.length && merges[0].other !== s.name }
    set({ menu: { merges, rebase, pr, root: s.root, x, y, clash: clashFor(s.root, merges[0] ?? null), line } })
  },
  closeMenu() {
    set({ menu: null })
  },
  join(root, name) {
    set({ joined: { root, name, at: Date.now() } })
  },
  setBond(bond) {
    set({ bond })
  }
}))

/** The PR a drop on `dst` could open. Not where gh said this is no GitHub repository. */
function prDrop(dst: DropRef): PrPair | null {
  const s = useDrop.getState().src
  if (!s || usePr.getState().repos[s.root]?.state?.kind === 'not-github') return null
  return prPair(s, dst, tabOf(s.root)?.refs)
}

/** Does a drop on `dst` do anything? */
export const canLand = (dst: DropRef): boolean => !!canDrop(dst) || !!prDrop(dst)

/** The merges a drop on `dst` offers. None while stopped on conflicts; never into a branch another folder has. */
function mergesOn(dst: DropRef): DropPair[] {
  const s = useDrop.getState().src
  const tab = s && tabOf(s.root)
  if (!s || !tab || useConflict.getState().repos[s.root]?.c) return []
  return dropMerges(s, dst, headOf(s.root)).filter((p) => !p.switch || !worktreeOf(tab, { kind: 'local', name: p.head }))
}

/** The one that comes first */
export const canDrop = (dst: DropRef): DropPair | null => mergesOn(dst)[0] ?? null

/** Whose clash count it is (DState.clash) */
export const pairKey = (root: string, p: DropPair): string => `${root}\n${p.other}\n${p.head}`

export function clashFor(root: string, pair: DropPair | null): number {
  return pair ? (useDrop.getState().clash[pairKey(root, pair)] ?? 0) : 0
}
