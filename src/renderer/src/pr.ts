// PRs of each tab (M4b), through the user's logged-in gh — kept apart from store.ts like conflict.ts.
// The list is read when a tab first shows up, after an app push / fetch, after something was done to a
// PR, and on the section's 새로고침. Never on every reload: gh talks to GitHub.
import { create } from 'zustand'
import type { WriteAction } from '@shared/commands'
import type { FileDiff } from '@shared/diff'
import { t } from '@shared/i18n'
import {
  bareName, prByBranch, prNumber, unpushed, type GhState, type MergeHow, type PrAct, type PrChoices, type PrDetail, type PrDraft, type PrFilter,
  type PrPair, type PrRules, type PullRequest
} from '@shared/pr'
import { pushRemote } from './actions'
import { firstLine } from './format'
import { useStore, type Tab } from './store'

interface PerRepo {
  state?: GhState
  prs: PullRequest[]
  byBranch: Map<string, PullRequest>
  loading: boolean
}

/** The 「PR 만들기」 sheet of a tab */
export interface PrForm extends PrDraft {
  reviewers: string[]
  assignees: string[]
  labels: string[]
  error?: string
  busy?: boolean
  confirm?: boolean
  /** The title · the text the app filled in: while they are still that, the app may fill them again */
  autoTitle: string
  autoBody: string
  template: string
  choices?: PrChoices
}

export type PrTab = 'talk' | 'commits' | 'files'

/** The PR on screen in a tab (보기) */
export interface PrOpen {
  n: number
  tab: PrTab
  d?: PrDetail
  error?: string
  loading?: boolean
  files?: FileDiff[]
  filesError?: string
  path?: string
  /** Waiting for a yes */
  ask?: 'merge' | 'close'
  /** 머지 뒤 원격 브랜치 지우기 */
  drop?: boolean
  busy?: PrAct['kind']
  actError?: string
  /** The comment being written */
  text: string
}

interface PState {
  repos: Record<string, PerRepo | undefined>
  forms: Record<string, PrForm | undefined>
  views: Record<string, PrOpen | undefined>
  /** null = asked, could not be read */
  rules: Record<string, PrRules | null | undefined>
  hows: Record<string, MergeHow | undefined>
  refresh(root: string): Promise<void>
  setFilter(f: PrFilter): void

  openForm(root: string, pair?: Partial<PrPair>): void
  setForm(root: string, patch: Partial<PrForm>): void
  pickHead(root: string, head: string): void
  pickTemplate(root: string, name: string): void
  closeForm(root: string): void
  create(root: string): Promise<boolean>

  openView(root: string, n: number, tab?: PrTab): void
  setView(root: string, patch: Partial<PrOpen>): void
  showTab(root: string, tab: PrTab): void
  read(root: string, tries?: number): Promise<void>
  closeView(root: string): void
  setHow(root: string, how: MergeHow): void
  act(root: string, a: PrAct): Promise<boolean>
}

const EMPTY = new Map<string, PullRequest>()
/** GitHub works out 「can it be merged」 only when asked: look again this often, this many times. */
const LOOK_MS = 2000
const LOOKS = 4

const main = () => useStore.getState()
const tabOf = (root: string): Tab | undefined => main().tabs.find((x) => x.root === root)

export const usePr = create<PState>((set, get) => ({
  repos: {},
  forms: {},
  views: {},
  rules: {},
  hows: {},

  async refresh(root) {
    const cur = get().repos[root]
    set((s) => ({ repos: { ...s.repos, [root]: { prs: cur?.prs ?? [], byBranch: cur?.byBranch ?? EMPTY, state: cur?.state, loading: true } } }))
    const r = await window.tail.prs(root)
    set((s) => ({ repos: { ...s.repos, [root]: { state: r.state, prs: r.prs, byBranch: prByBranch(r.prs), loading: false } } }))
  },

  setFilter(prFilter) {
    useStore.setState((s) => ({ settings: { ...s.settings, prFilter } }))
    void window.tail.setSettings({ prFilter })
  },

  // ---------- 만들기 ----------

  openForm(root, pair = {}) {
    const head = pair.head ?? tabOf(root)?.refs?.head.branch ?? ''
    const base = pair.base ?? defaultBase(root, head)
    const form: PrForm = { title: '', body: '', base, head, draft: false, reviewers: [], assignees: [], labels: [], autoTitle: '', autoBody: '', template: '' }
    set((s) => ({ forms: { ...s.forms, [root]: form } }))
    get().pickHead(root, head)
    void window.tail.prChoices(root, base).then((choices) => {
      get().setForm(root, { choices })
      const f = get().forms[root]
      // The template is there from the start, like on GitHub — unless something is written already.
      if (f && !f.template && choices.templates[0]) get().pickTemplate(root, choices.templates[0].name)
    })
  },

  setForm(root, patch) {
    set((s) => {
      const f = s.forms[root]
      return f ? { forms: { ...s.forms, [root]: { ...f, ...patch } } } : {}
    })
  },

  pickHead(root, head) {
    get().setForm(root, { head })
    void lastSubject(root, head).then((autoTitle) => {
      const f = get().forms[root]
      if (f && f.head === head) get().setForm(root, { autoTitle, ...(f.title === f.autoTitle ? { title: autoTitle } : {}) })
    })
  },

  pickTemplate(root, template) {
    const f = get().forms[root]
    if (!f) return
    const autoBody = f.choices?.templates.find((x) => x.name === template)?.text ?? ''
    get().setForm(root, { template, autoBody, ...(f.body === f.autoBody ? { body: autoBody } : {}) })
  },

  closeForm(root) {
    set((s) => ({ forms: { ...s.forms, [root]: undefined } }))
  },

  async create(root) {
    const f = get().forms[root]
    if (!f || f.busy) return false
    const fail = (error: string) => {
      get().setForm(root, { busy: false, confirm: false, error })
      return false
    }
    get().setForm(root, { busy: true, error: undefined })
    const push = pushFirst(tabOf(root), f.head)
    if (push && !(await main().run(root, push, { confirmed: true }))) {
      const band = tabOf(root)?.band
      return fail((band?.k === 'fail' && band.result.failure?.title) || t('pr.err.push'))
    }
    const { title, body, base, head, draft, reviewers, assignees, labels } = f
    const r = await window.tail.createPr(root, { title, body, base, head, draft, reviewers, assignees, labels })
    if (!r.ok) return fail(r.error)
    get().closeForm(root)
    const n = prNumber(r.value.url)
    main().setToast(root, { title: t('pr.created'), sub: n ? `#${n} ${title}` : (r.value.url ?? title), at: Date.now(), fx: 'branch' })
    if (r.value.warn) main().setBand(root, { k: 'notice', text: r.value.warn })
    void get().refresh(root)
    if (n) get().openView(root, n)
    return true
  },

  // ---------- 보기 ----------

  openView(root, n, tab = 'talk') {
    const cur = get().views[root]
    set((s) => ({ views: { ...s.views, [root]: cur?.n === n ? { ...cur, tab } : { n, tab, text: '' } } }))
    if (get().rules[root] === undefined) void window.tail.prRules(root).then((r) => set((s) => ({ rules: { ...s.rules, [root]: r } })))
    get().showTab(root, tab)
    void get().read(root)
  },

  setView(root, patch) {
    set((s) => {
      const v = s.views[root]
      return v ? { views: { ...s.views, [root]: { ...v, ...patch } } } : {}
    })
  },

  showTab(root, tab) {
    const v = get().views[root]
    if (!v) return
    get().setView(root, { tab })
    if (tab !== 'files' || v.files) return
    get().setView(root, { filesError: undefined })
    void window.tail.prDiff(root, v.n).then((r) => {
      if (get().views[root]?.n === v.n) get().setView(root, r.ok ? { files: r.value } : { filesError: r.error })
    })
  },

  async read(root, tries = LOOKS) {
    const v = get().views[root]
    if (!v) return
    get().setView(root, { loading: true })
    const r = await window.tail.prView(root, v.n)
    const now = get().views[root]
    if (now?.n !== v.n) return
    if (!r.ok) return get().setView(root, { loading: false, error: r.error })
    // New commits: the diff on screen is not this PR's any more.
    const moved = !!now.d && now.d.headOid !== r.value.headOid
    get().setView(root, { loading: false, error: undefined, d: r.value, ...(moved ? { files: undefined, ask: undefined } : {}) })
    if (moved) get().showTab(root, now.tab)
    if (r.value.looking && tries > 1) setTimeout(() => get().views[root]?.n === v.n && void get().read(root, tries - 1), LOOK_MS)
  },

  closeView(root) {
    if (get().views[root]) set((s) => ({ views: { ...s.views, [root]: undefined } }))
  },

  setHow(root, how) {
    set((s) => ({ hows: { ...s.hows, [root]: how } }))
  },

  async act(root, a) {
    const v = get().views[root]
    const here = v?.n === a.n
    if (here && v.busy) return false
    if (here) get().setView(root, { busy: a.kind, actError: undefined })
    const r = await window.tail.prAct(root, a)
    const still = get().views[root]?.n === a.n
    if (!r.ok) {
      if (still) get().setView(root, { busy: undefined, ask: undefined, actError: r.error })
      else main().setBand(root, { k: 'notice', text: r.error })
      return false
    }
    if (a.kind === 'merge') {
      // Where merges wait in a queue gh says yes before anything is merged: its branch must stay until then.
      const now = await window.tail.prView(root, a.n)
      const merged = now.ok && now.value.state === 'merged'
      const gone = merged && here && v.drop && v.d ? dropAction(tabOf(root), v.d) : null
      if (gone) await main().run(root, gone, { confirmed: true })
      // Brings the merge into the graph (and the list is read again after it — below).
      await main().run(root, { kind: 'fetch' })
      main().setToast(root, { title: t(merged ? 'pr.merged' : 'pr.queued'), sub: `#${a.n}${v?.d ? ` → ${v.d.base}` : ''}`, at: Date.now(), ...(merged ? { fx: 'merge' } : {}) })
    } else if (a.kind !== 'comment' && a.kind !== 'checkout') void get().refresh(root)
    if (get().views[root]?.n === a.n) {
      get().setView(root, { busy: undefined, ask: undefined, ...(a.kind === 'comment' || a.kind === 'review' ? { text: '' } : {}) })
      await get().read(root)
    }
    return true
  }
}))

/** Subject of a branch's last commit — the title to start from. */
async function lastSubject(root: string, head: string): Promise<string> {
  const x = tabOf(root)
  const refs = x?.refs?.refs ?? []
  const ref = refs.find((r) => r.kind === 'local' && r.name === head) ?? refs.find((r) => r.kind === 'remote' && bareName(x?.refs?.remotes ?? [], r.name) === head)
  if (!x || !ref) return ''
  const i = x.index.get(ref.target)
  if (i !== undefined) return x.list[i].subject
  const r = await window.tail.show(root, ref.target)
  return r.ok ? firstLine(r.value.message) : ''
}

/** The push a PR from `head` needs first, or null. */
export function pushFirst(tab: Tab | undefined, head: string): Extract<WriteAction, { kind: 'push' }> | null {
  if (!tab || !unpushed(head, tab.refs)) return null
  const there = remoteOf(tab, head)
  const remote = there ?? pushRemote(tab, head)
  return remote ? { kind: 'push', remote, branch: head, setUpstream: !there } : null
}

/** The remote that has this branch */
export function remoteOf(tab: Tab | undefined, branch: string): string | undefined {
  return (tab?.refs?.remotes ?? []).find((r) => tab?.refs?.refs.some((x) => x.kind === 'remote' && x.name === `${r}/${branch}`))
}

/** 「원격 브랜치 지우기」 after a merge: not for a fork's branch, nor one that is not on a remote here. */
export function dropAction(tab: Tab | undefined, p: PullRequest): WriteAction | null {
  const remote = p.fork ? undefined : remoteOf(tab, p.head)
  return remote ? { kind: 'push-delete', remote, branch: p.head } : null
}

/** Toolbar · ⇧⌘P · ⌘K: the current branch's PR if there is one, else 「PR 만들기」. */
export function openCurrent(root: string): void {
  const head = tabOf(root)?.refs?.head.branch
  if (!head) return
  const mine = usePr.getState().repos[root]?.byBranch.get(head)
  if (mine) usePr.getState().openView(root, mine.number)
  else usePr.getState().openForm(root)
}

/** Base branch to suggest: the branch it was made from is unknown, so the remote's main · master · develop. */
export function defaultBase(root: string, head: string): string {
  const refs = tabOf(root)?.refs
  const names = (refs?.refs ?? []).filter((r) => r.kind === 'remote').map((r) => bareName(refs?.remotes ?? [], r.name)).filter((n) => n !== 'HEAD' && n !== head)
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
  for (const x of s.tabs) {
    if (!seen.has(x.root) && x.refs) {
      seen.add(x.root)
      void usePr.getState().refresh(x.root)
    }
    const was = running.get(x.root) ?? null
    const now = x.repo?.running ? (x.repo.kind ?? '') : null
    if (was && now === null && /^(push|push-force|push-delete|fetch|publish)$/.test(was)) void usePr.getState().refresh(x.root)
    running.set(x.root, now)
  }
  // A closed tab takes its PR screen with it.
  for (const root of Object.keys(usePr.getState().views)) if (!s.tabs.some((x) => x.root === root)) usePr.getState().closeView(root)
})
