// PRs of each tab (M4b), through the user's logged-in gh — kept apart from store.ts like conflict.ts.
// Read when a tab first shows up, after an app push / fetch, after 「PR 만들기」, and on the PR
// section's 다시 읽기. Never on every reload: gh talks to GitHub.
import { create } from 'zustand'
import { prByBranch, type GhState, type PrDraft, type PullRequest } from '@shared/pr'
import { useStore } from './store'

interface PerRepo {
  state?: GhState
  prs: PullRequest[]
  byBranch: Map<string, PullRequest>
  loading: boolean
}

/** The 「PR 만들기」 band of a tab */
export interface PrForm extends PrDraft {
  error?: string
  busy?: boolean
  confirm?: boolean
  /** Created: the URL gh printed */
  url?: string
}

interface PState {
  repos: Record<string, PerRepo | undefined>
  forms: Record<string, PrForm | undefined>
  refresh(root: string): Promise<void>
  openForm(root: string): void
  setForm(root: string, patch: Partial<PrForm>): void
  closeForm(root: string): void
  create(root: string): Promise<boolean>
}

const EMPTY = new Map<string, PullRequest>()

export const usePr = create<PState>((set, get) => ({
  repos: {},
  forms: {},

  async refresh(root) {
    const cur = get().repos[root]
    set((s) => ({ repos: { ...s.repos, [root]: { prs: cur?.prs ?? [], byBranch: cur?.byBranch ?? EMPTY, state: cur?.state, loading: true } } }))
    const r = await window.tail.prs(root)
    set((s) => ({ repos: { ...s.repos, [root]: { state: r.state, prs: r.prs, byBranch: prByBranch(r.prs), loading: false } } }))
  },

  openForm(root) {
    const t = useStore.getState().tabs.find((x) => x.root === root)
    const head = t?.refs?.head.branch ?? ''
    const last = t?.list.find((c) => c.hash === t.refs?.head.hash)
    set((s) => ({ forms: { ...s.forms, [root]: { title: last?.subject ?? '', body: '', base: defaultBase(root, head), head, draft: false } } }))
  },

  setForm(root, patch) {
    set((s) => {
      const f = s.forms[root]
      return f ? { forms: { ...s.forms, [root]: { ...f, ...patch } } } : {}
    })
  },

  closeForm(root) {
    set((s) => ({ forms: { ...s.forms, [root]: undefined } }))
  },

  async create(root) {
    const f = get().forms[root]
    if (!f) return false
    get().setForm(root, { busy: true, error: undefined })
    const r = await window.tail.createPr(root, { title: f.title, body: f.body, base: f.base, head: f.head, draft: f.draft })
    if (!r.ok) {
      get().setForm(root, { busy: false, confirm: false, error: r.error })
      return false
    }
    get().setForm(root, { busy: false, confirm: false, url: r.value.url ?? '' })
    void get().refresh(root)
    return true
  }
}))

/** Base branch to suggest: the branch it was made from is unknown, so the remote's main · master · develop. */
export function defaultBase(root: string, head: string): string {
  const t = useStore.getState().tabs.find((x) => x.root === root)
  const remote = (t?.refs?.refs ?? []).filter((r) => r.kind === 'remote').map((r) => r.name)
  const names = remote.map((n) => n.replace(/^[^/]+\//, '')).filter((n) => n !== 'HEAD' && n !== head)
  return ['main', 'master', 'develop'].find((n) => names.includes(n)) ?? names[0] ?? ''
}

/** PR of a branch name in the active tab (graph labels). Remote names lose their remote part. */
export function usePrMap(): Map<string, PullRequest> {
  const active = useStore((s) => s.active)
  return usePr((s) => (active ? s.repos[active]?.byBranch : undefined) ?? EMPTY)
}

// Follow the main store: a new tab reads its PRs once; an app push / fetch reads them again.
const seen = new Set<string>()
const running = new Map<string, string | null>()
useStore.subscribe((s) => {
  for (const t of s.tabs) {
    if (!seen.has(t.root) && t.refs) {
      seen.add(t.root)
      void usePr.getState().refresh(t.root)
    }
    const was = running.get(t.root) ?? null
    const now = t.repo?.running ? (t.repo.kind ?? '') : null
    if (was && now === null && /^(push|push-force|push-delete|fetch|publish)$/.test(was)) void usePr.getState().refresh(t.root)
    running.set(t.root, now)
  }
})
