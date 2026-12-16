// 이름표 끌어 놓기 (M5): the drag in progress, the label it is over (and whether the two would
// collide — the target's stars shake), and the small menu after the drop: Merge · Rebase when one of
// them is the current branch, 「PR 만들기」 between any two (GitKraken 결, 12-16).
import { create } from 'zustand'
import { dropPair, type DropPair, type DropRef } from '@shared/drop'
import { prPair, type PrPair } from '@shared/pr'
import { usePr } from './pr'
import { useStore } from './store'
import { usePredict } from './predict'

export interface DropMenu {
  root: string
  /** Merge · Rebase: one of the two is the current branch */
  join: DropPair | null
  /** 「PR 만들기」 from the dragged one into the other */
  pr: PrPair | null
  x: number
  y: number
  /** Files that would collide (from 충돌 미리 알림), 0 = none known */
  clash: number
}

interface DState {
  src: (DropRef & { root: string }) | null
  /** Label key under the pointer, if dropping there would do something */
  over: string | null
  /** Clash count for the label under the pointer (pairs asked so far, by `${root}\n${other}`) */
  clash: Record<string, number>
  menu: DropMenu | null
  /** After 「Merge」: that label glows once (두 별이 합쳐지며 빛남) */
  joined: { root: string; name: string; at: number } | null
  start(root: string, r: DropRef): void
  enter(key: string, dst: DropRef): void
  leave(key: string): void
  end(): void
  drop(dst: DropRef, x: number, y: number): void
  closeMenu(): void
  join(root: string, name: string): void
}

const headOf = (root: string) => useStore.getState().tabs.find((t) => t.root === root)?.refs?.head.branch

/** Would HEAD and `other` collide? Uses the band's predictions when there is one, else asks once. */
export async function clashFiles(root: string, other: string): Promise<number> {
  const p = usePredict.getState().repos[root]?.p
  const known = p?.items.find((it) => it.target === other)
  if (known) return known.files.length
  try {
    const r = await window.tail.predict(root, other)
    return r.items.find((it) => it.target === other)?.files.length ?? 0
  } catch {
    return 0
  }
}

export const useDrop = create<DState>((set, get) => ({
  src: null,
  over: null,
  clash: {},
  menu: null,
  joined: null,
  start(root, r) {
    set({ src: { ...r, root }, over: null, menu: null })
  },
  enter(key, dst) {
    const s = get().src
    if (!s) return
    if (!canLand(dst)) return
    set({ over: key })
    const pair = dropPair(s, dst, headOf(s.root))
    if (!pair) return
    const ck = `${s.root}\n${pair.other}`
    if (ck in get().clash) return
    set((x) => ({ clash: { ...x.clash, [ck]: 0 } }))
    void clashFiles(s.root, pair.other).then((n) => set((x) => ({ clash: { ...x.clash, [ck]: n } })))
  },
  leave(key) {
    if (get().over === key) set({ over: null })
  },
  end() {
    set({ src: null, over: null })
  },
  drop(dst, x, y) {
    const s = get().src
    const pr = prDrop(dst)
    set({ src: null, over: null })
    if (!s) return
    const join = dropPair(s, dst, headOf(s.root))
    if (!join && !pr) return
    set({ menu: { join, pr, root: s.root, x, y, clash: clashFor(s.root, join) } })
  },
  closeMenu() {
    set({ menu: null })
  },
  join(root, name) {
    set({ joined: { root, name, at: Date.now() } })
  }
}))

/** The PR a drop on `dst` could open. Not where gh said this is no GitHub repository. */
function prDrop(dst: DropRef): PrPair | null {
  const s = useDrop.getState().src
  if (!s || usePr.getState().repos[s.root]?.state?.kind === 'not-github') return null
  return prPair(s, dst, useStore.getState().tabs.find((t) => t.root === s.root)?.refs)
}

/** Does a drop on `dst` do anything? */
export const canLand = (dst: DropRef): boolean => !!canDrop(dst) || !!prDrop(dst)

/** The merge · rebase a drop on `dst` offers */
export function canDrop(dst: DropRef): DropPair | null {
  const s = useDrop.getState().src
  return s ? dropPair(s, dst, headOf(s.root)) : null
}

export function clashFor(root: string, pair: DropPair | null): number {
  return pair ? (useDrop.getState().clash[`${root}\n${pair.other}`] ?? 0) : 0
}
