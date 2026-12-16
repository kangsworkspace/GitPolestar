// 계정 (12-14) — the GitHub login through gh, git's name · email, and the first-run 시작 화면.
// Kept apart from store.ts like pr.ts. Nothing here stores a token: gh does.
import { create } from 'zustand'
import type { GhAuth, GhRepo, Identity, LoginEvent } from '@shared/account'
import type { Progress } from '@shared/gitErrors'
import { useStore } from './store'
import { usePr } from './pr'

export type Flow =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'code'; code: string; url: string }
  | { phase: 'fail'; line: string; prompt?: boolean }

export type WelcomeStep = 'start' | 'profile' | 'repo'

interface AState {
  auth?: GhAuth
  flow: Flow
  /** git name · email as each repository sees them (global + its own --local values); '' = no repository */
  identities: Record<string, Identity | undefined>
  installing: boolean
  installError?: string
  /** 시작 화면: open, and which step */
  welcome: WelcomeStep | null
  /** 「복제」 sheet */
  cloneOpen: boolean
  refresh(): Promise<void>
  login(): Promise<boolean>
  cancel(): void
  logout(): Promise<void>
  install(): Promise<void>
  loadIdentity(repo?: string): Promise<void>
  saveIdentity(name: string, email: string, repo?: string): Promise<string | null>
  setWelcome(step: WelcomeStep | null): void
  /** Leave the 시작 화면 for good (settings remember it) */
  finishWelcome(how: 'done' | 'skipped'): void
  toggleClone(open: boolean): void
}

const active = () => useStore.getState().active ?? undefined

export const useAccount = create<AState>((set, get) => ({
  flow: { phase: 'idle' },
  identities: {},
  installing: false,
  welcome: null,
  cloneOpen: false,

  async refresh() {
    const auth = await window.tail.account(active())
    set({ auth })
  },

  async login() {
    set({ flow: { phase: 'starting' } })
    const e = await window.tail.login(active())
    if (e.phase === 'done') {
      set({ flow: { phase: 'idle' } })
      await get().refresh()
      // Whatever was waiting on the login reads again: PRs of every open tab, the name · email fields.
      for (const t of useStore.getState().tabs) void usePr.getState().refresh(t.root)
      for (const k of Object.keys(get().identities)) void get().loadIdentity(k || undefined)
      return true
    }
    if (e.phase === 'fail') set({ flow: { phase: 'fail', line: e.line, prompt: e.prompt } })
    else set({ flow: { phase: 'idle' } })
    return false
  },

  cancel() {
    window.tail.cancelLogin()
    set({ flow: { phase: 'idle' } })
  },

  async logout() {
    await window.tail.logout(active())
    await get().refresh()
    for (const t of useStore.getState().tabs) void usePr.getState().refresh(t.root)
  },

  async install() {
    set({ installing: true, installError: undefined })
    const r = await window.tail.installGh(active())
    set({ installing: false, installError: r.ok ? undefined : r.error })
    await get().refresh()
  },

  async loadIdentity(repo) {
    const identity = await window.tail.identity(repo)
    set((s) => ({ identities: { ...s.identities, [repo ?? '']: identity } }))
  },

  async saveIdentity(name, email, repo) {
    const r = await window.tail.setIdentity(name, email, repo)
    if (!r.ok) return r.error
    // Global values changed: every repository reads again.
    set((s) => ({ identities: { ...s.identities, [repo ?? '']: r.value } }))
    for (const k of Object.keys(get().identities)) if (k !== (repo ?? '')) void get().loadIdentity(k || undefined)
    return null
  },

  setWelcome(step) {
    set({ welcome: step })
  },

  finishWelcome(how) {
    set({ welcome: null })
    useStore.setState((s) => ({ settings: { ...s.settings, welcome: how } }))
    void window.tail.setSettings({ welcome: how })
  },

  toggleClone(open) {
    set({ cloneOpen: open })
  }
}))

// The code arrives while login() is still waiting.
window.tail.onLogin((e: LoginEvent) => {
  if (e.phase === 'code') useAccount.setState({ flow: { phase: 'code', code: e.code, url: e.url } })
})

/** Start the login and show 설정 › 계정, where the code is (sidebar · fail band · ⌘K). */
export function loginInSettings(): void {
  useStore.getState().toggleSettings(true, 'account')
  const f = useAccount.getState().flow
  if (f.phase !== 'code' && f.phase !== 'starting') void useAccount.getState().login()
}

/** The clone sheet's state (list · filter · progress). */
export interface CloneState {
  repos?: GhRepo[]
  error?: string
  query: string
  busy?: string
  progress?: Progress
}

export const useLoggedIn = () => useAccount((s) => s.auth?.kind === 'ok')
