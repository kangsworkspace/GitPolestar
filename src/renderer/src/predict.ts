// 충돌 미리 알림 (M4c), kept apart from store.ts like conflict.ts · pr.ts. It follows the main store:
// whenever a tab reads its refs again (own write · .git changed · fetch) the trial merges run again,
// debounced. The main process caches per (HEAD, target tip), so a reload with nothing new is free.
import { create } from 'zustand'
import { bandItem, clashNames, laterKey, mergeTreeArgs, type PredictItem, type Prediction } from '@shared/predict'
import { formatCommand } from '@shared/gitParse'
import { useStore, type Tab } from './store'
import { useConflict } from './conflict'

/** Wait for the repository to settle (a fetch, a rebase step) before trying. */
export const PREDICT_DEBOUNCE_MS = 900

interface PerRepo {
  p?: Prediction
  /** A branch asked about from the branch menu (「충돌 미리 보기」) */
  picked?: string
  /** (target, HEAD, tip) the user put off with 「닫기」 */
  later: string[]
  /** 「파일 보기」 is open */
  files: boolean
  busy: boolean
}

interface PState {
  repos: Record<string, PerRepo>
  run(root: string): Promise<void>
  schedule(root: string, ms?: number): void
  pick(root: string, name: string): Promise<void>
  later(root: string, it: PredictItem): void
  toggleFiles(root: string, open?: boolean): void
}

const blank = (): PerRepo => ({ later: [], files: false, busy: false })
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const seq = new Map<string, number>()

export const usePredict = create<PState>((set, get) => {
  const patch = (root: string, f: (r: PerRepo) => Partial<PerRepo>) =>
    set((s) => {
      const cur = s.repos[root] ?? blank()
      return { repos: { ...s.repos, [root]: { ...cur, ...f(cur) } } }
    })
  return {
    repos: {},

    async run(root) {
      const n = (seq.get(root) ?? 0) + 1
      seq.set(root, n)
      const picked = get().repos[root]?.picked
      patch(root, () => ({ busy: true }))
      let p: Prediction
      try {
        p = await window.tail.predict(root, picked)
      } catch {
        patch(root, () => ({ busy: false }))
        return
      }
      if (seq.get(root) !== n) return
      // A new HEAD or target tip: 「파일 보기」 closes (the list belongs to the old pair).
      patch(root, (r) => ({ p, busy: false, files: r.files && sameBand(r.p, p, r.later) }))
    },

    schedule(root, ms = PREDICT_DEBOUNCE_MS) {
      clearTimeout(timers.get(root))
      timers.set(
        root,
        setTimeout(() => {
          timers.delete(root)
          void get().run(root)
        }, ms)
      )
    },

    async pick(root, name) {
      patch(root, () => ({ picked: name, files: true }))
      await get().run(root)
    },

    later(root, it) {
      patch(root, (r) => ({ later: [...r.later, laterKey(it)], files: false, picked: it.kind === 'picked' ? undefined : r.picked }))
    },

    toggleFiles(root, open) {
      patch(root, (r) => ({ files: open ?? !r.files }))
    }
  }
})

function sameBand(a: Prediction | undefined, b: Prediction, later: string[]): boolean {
  const x = bandItem(a, later)
  const y = bandItem(b, later)
  return !!x && !!y && laterKey(x) === laterKey(y)
}

/** What the band shows for this tab (null = nothing to say, or the conflict screen is up). */
export function useBandItem(tab: Tab): PredictItem | null {
  const r = usePredict((s) => s.repos[tab.root])
  const stopped = useConflict((s) => !!s.repos[tab.root]?.c)
  if (stopped || !r?.p || r.p.head !== tab.refs?.head.hash) return null
  return bandItem(r.p, r.later)
}

const EMPTY = new Map<string, PredictItem>()
/** Branches that would collide with the current one (labels · sidebar). */
export function useClashMap(root: string): Map<string, PredictItem> {
  const p = usePredict((s) => s.repos[root]?.p)
  const stopped = useConflict((s) => !!s.repos[root]?.c)
  return stopped || !p ? EMPTY : clashNames(p)
}

/** The command the band shows on its second line: what was tried, not run on the repository. */
export function predictCommand(it: PredictItem, head: string): string {
  // -z is for the app's parser; the line shows what to type to see the same answer.
  return formatCommand(mergeTreeArgs(head, it.target).filter((a) => a !== '-z'))
}

// Follow the main store: every new read of the refs (gen) of a tab schedules a look.
let last = new Map<string, string>()
useStore.subscribe((s) => {
  const next = new Map<string, string>()
  for (const t of s.tabs) {
    if (!t.refs || t.loading) {
      if (last.has(t.root)) next.set(t.root, last.get(t.root)!)
      continue
    }
    const sig = `${t.gen}`
    next.set(t.root, sig)
    if (last.get(t.root) !== sig) usePredict.getState().schedule(t.root)
  }
  last = next
})
