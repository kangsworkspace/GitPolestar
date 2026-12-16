// 이름표 끌어 놓기 (M5): the drag in progress, the label it is over (and whether the two would
// collide — the target's stars shake), and the small Merge / Rebase menu after the drop.
import { create } from 'zustand'
import { dropPair, type DropPair, type DropRef } from '@shared/drop'
import { useStore } from './store'
import { usePredict } from './predict'

export interface DropMenu extends DropPair {
  root: string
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
async function clashFiles(root: string, other: string): Promise<number> {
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
    const pair = dropPair(s, dst, headOf(s.root))
    if (!pair) return
    set({ over: key })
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
    set({ src: null, over: null })
    if (!s) return
    const pair = dropPair(s, dst, headOf(s.root))
    if (!pair) return
    set({ menu: { ...pair, root: s.root, x, y, clash: get().clash[`${s.root}\n${pair.other}`] ?? 0 } })
  },
  closeMenu() {
    set({ menu: null })
  },
  join(root, name) {
    set({ joined: { root, name, at: Date.now() } })
  }
}))

/** Can `dst` take the label being dragged now? */
export function canDrop(dst: DropRef): DropPair | null {
  const s = useDrop.getState().src
  return s ? dropPair(s, dst, headOf(s.root)) : null
}

export function clashFor(root: string, pair: DropPair | null): number {
  return pair ? (useDrop.getState().clash[`${root}\n${pair.other}`] ?? 0) : 0
}
