// 「GitHub에 올리기」 sheet of each tab (결정 2026-12-15) — kept apart from store.ts like pr.ts.
import { create } from 'zustand'
import { fullName, offerNoreply, suggestName, type PublishDraft, type PublishInfo, type PublishResult, type Visibility } from '@shared/publish'
import { classifyFailure, keyLine } from '@shared/gitErrors'
import { t } from '@shared/i18n'
import { loginInSettings, useAccount } from './account'
import { pushAction } from './actions'
import { useStore, type Tab } from './store'

export interface PublishForm {
  mode: 'new' | 'url'
  /** undefined = the logged-in account (it may not be known yet) */
  owner?: string
  name: string
  description: string
  visibility: Visibility
  /** 「이 저장소는 noreply 메일로 커밋」 — on unless turned off */
  noreply: boolean
  url: string
  info?: PublishInfo
  confirm?: boolean
  busy?: boolean
  error?: string
  /** gh said the name exists: marks the name field until it changes */
  taken?: boolean
  /** The address asked for a login (「주소로 잇기」) */
  auth?: boolean
}

interface PubState {
  forms: Record<string, PublishForm | undefined>
  open(root: string, mode?: PublishForm['mode']): void
  set(root: string, patch: Partial<PublishForm>): void
  close(root: string): void
  submit(root: string): Promise<boolean>
}

/** A repository with no remote at all: Push has nowhere to go, so its place offers 「GitHub에 올리기」. */
export function canPublish(tab: Pick<Tab, 'refs'>): boolean {
  return !!tab.refs && !(tab.refs.remotes ?? []).length
}

/** What the button says: the login comes first (the same one as everywhere, 설정 › 계정). Unknown yet = 올리기. */
export function publishLabel(): string {
  return needsLogin() ? t('account.login') : t('publish.title')
}

function needsLogin(): boolean {
  const kind = useAccount.getState().auth?.kind
  return kind === 'login' || kind === 'missing'
}

/** The button in Push's place, the status bar and ⌘K. */
export function startPublish(root: string): void {
  if (needsLogin()) loginInSettings()
  else usePublish.getState().open(root)
}

/** The draft the form stands for right now (owner and noreply filled in from the login). */
export function draftOf(root: string, f: PublishForm): PublishDraft {
  const email = noreplyFor(root, f)
  return { owner: f.owner ?? me()?.login ?? '', name: f.name, description: f.description, visibility: f.visibility, ...(email && f.noreply ? { localEmail: email } : {}) }
}

/** The noreply address to offer, or null when the choice would do nothing. */
export function noreplyFor(root: string, f: PublishForm): string | null {
  const id = useAccount.getState().identities[root]
  return offerNoreply(f, id?.email, id?.emailFrom, me())
}

function me() {
  const a = useAccount.getState().auth
  return a?.kind === 'ok' ? a.user : undefined
}

const tabOf = (root: string) => useStore.getState().tabs.find((t) => t.root === root)

export const usePublish = create<PubState>((set, get) => ({
  forms: {},

  open(root, mode = 'new') {
    const t = tabOf(root)
    if (!t || !canPublish(t) || t.refs?.head.detached) return
    if (!t.refs?.head.hash) {
      useStore.getState().setBand(root, { k: 'first-commit' })
      return
    }
    set((s) => ({
      forms: { ...s.forms, [root]: { mode, name: suggestName(t.name), description: '', visibility: 'private', noreply: true, url: '' } }
    }))
    void useAccount.getState().loadIdentity(root)
    void window.tail.publishInfo(root).then((info) => get().set(root, { info }))
  },

  set(root, patch) {
    set((s) => {
      const f = s.forms[root]
      return f ? { forms: { ...s.forms, [root]: { ...f, ...patch } } } : {}
    })
  },

  close(root) {
    set((s) => ({ forms: { ...s.forms, [root]: undefined } }))
  },

  async submit(root) {
    const f = get().forms[root]
    const tab = tabOf(root)
    if (!f || f.busy || !tab) return false
    get().set(root, { busy: true, error: undefined, taken: false, auth: false })
    const d = draftOf(root, f)
    const r = f.mode === 'url' ? await window.tail.publishConnect(root, f.url) : await window.tail.publish(root, d)
    if (r.ok) {
      get().close(root)
      useStore.getState().setToast(root, { title: f.mode === 'url' ? t('publish.pushed') : t('publish.doneTitle'), sub: f.mode === 'url' ? f.url.trim() : fullName(d), at: Date.now(), fx: 'push' })
      void useAccount.getState().loadIdentity(root)
      return true
    }
    if (r.why === 'commit') {
      get().close(root)
      useStore.getState().setBand(root, { k: 'first-commit' })
    } else if (r.why === 'remote') {
      // origin is set, only the push failed: from here it is an ordinary Push.
      get().close(root)
      useStore.getState().setBand(root, { k: 'fail', action: pushAgain(tab), result: asWrite(r) })
    } else {
      get().set(root, { busy: false, confirm: false, error: r.error, taken: r.why === 'taken', auth: r.why === 'auth' })
      if (r.why === 'login') void useAccount.getState().refresh()
    }
    return false
  }
}))

function pushAgain(t: Tab) {
  return pushAction({ refs: t.refs && { ...t.refs, remotes: ['origin'] }, status: t.status }) ?? undefined
}

function asWrite(r: Extract<PublishResult, { ok: false }>) {
  const stderr = r.stderr ?? ''
  return { ok: false, args: [], code: r.code ?? null, ms: 0, stdout: '', stderr, failure: classifyFailure(stderr, '', 'push'), line: keyLine(stderr) }
}
