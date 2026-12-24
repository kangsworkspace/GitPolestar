// Right-click menus of commits · branches · tags · stashes, and the double-click switch.
// The frame (native popup, keys) is menuKit.ts; files are menuFiles.ts; titles and empty places menuPlaces.ts.
import type { WriteAction } from '@shared/commands'
import { hide, isHidden, shortOf, show, withTwin } from '@shared/graphView'
import { t } from '@shared/i18n'
import type { BranchRef } from '@shared/types'
import { blockedBy, followsRemote, pushRemote, rowCheckout, switchAction, worktreeOf } from './actions'
import { wipMenu } from './menuFiles'
import { copy, popup, SEP, type Entry } from './menuKit'
import { useStore, WIP, type Tab } from './store'
import { useConflict } from './conflict'
import { useRebase } from './rebase'
import { usePredict } from './predict'
import { branchPrItems } from './prMenu'
import { usePr } from './pr'
import { stashItems } from './stash'

const st = () => useStore.getState()

/** Switch, asking what to do with uncommitted changes first (2판 「전환 — 이름표 두 번 누르기」). `then`: what follows once there. */
export function switchTo(tab: Tab, action: WriteAction | null, target: string, then?: WriteAction[]): Promise<unknown> | void {
  if (!action) return
  const files = tab.status?.files.filter((f) => f.kind !== 'ignored').length ?? 0
  if (files > 0) {
    st().setBand(tab.root, { k: 'switch-dirty', action, target, files, then })
    return
  }
  return st().run(tab.root, action, { then })
}

/** 「폴더 열기 · shop-coupon」: what going to a branch says when another folder has it. */
const folderLabel = (tab: Tab, ref: { kind: string; name: string }): string | undefined => {
  const w = worktreeOf(tab, ref)
  return w && t('branch.menu.openFolder', { name: w.path.slice(w.path.lastIndexOf('/') + 1) })
}

/** Go to a branch: switch to it, or open the folder that has it as a tab. */
export function switchToRef(tab: Tab, ref: { kind: string; name: string }): void {
  const w = worktreeOf(tab, ref)
  if (w) return void st().open(w.path)
  const a = switchAction(tab, ref)
  if (a) switchTo(tab, a, ref.name)
}

/** 「여기서 브랜치 만들기…」 · 「이 커밋 체크아웃」 — the two ways to stand on a commit without a branch. */
function standItems(tab: Tab, hash: string): Entry[] {
  return [
    { id: 'branch', label: t('commit.menu.branch'), run: () => st().setBand(tab.root, { k: 'input', what: 'branch', value: '', start: hash }) },
    {
      id: 'detach',
      label: t('commit.menu.detach'),
      enabled: tab.refs?.head.hash !== hash || !tab.refs?.head.detached,
      run: () => switchTo(tab, { kind: 'switch-detach', hash }, hash.slice(0, 7))
    }
  ]
}

/** Double click anywhere on a commit row (12-16): check it out — see rowCheckout for which one. */
export function checkoutRow(tab: Tab, hash: string): void {
  const idx = tab.index.get(hash)
  const c = idx === undefined ? undefined : tab.list[idx]
  if (hash === WIP || !c || c.stash) return
  const x = rowCheckout(tab, hash, c.refs)
  if (x.do === 'switch') switchToRef(tab, x.ref)
  else if (x.do === 'ask') void popup(standItems(tab, hash))
  else if (x.do === 'pick') {
    void popup(
      x.refs.map((r, i) => {
        const a = switchAction(tab, r)
        const label = folderLabel(tab, r) ?? (a?.kind === 'switch-track' ? t('branch.menu.track', { name: a.name }) : t('branch.menu.switch', { name: r.name }))
        return { id: `ref${i}`, label, enabled: !!a, run: () => switchToRef(tab, r) }
      })
    )
  }
}

/**
 * 「현재 브랜치에 merge」 · 「여기로 rebase」 (M4a). Both ask first; a conflict opens the conflict
 * band. Off while something is already stopped, on a detached HEAD, and on the current branch.
 */
function joinItems(tab: Tab, name: string): Entry[] {
  const head = tab.refs?.head.branch
  const stopped = !!useConflict.getState().repos[tab.root]?.c
  const can = !!head && head !== name && !stopped
  const why = stopped ? t('branch.why.conflict') : !head ? t('branch.why.detached') : ''
  return [
    {
      // 충돌 미리 알림 (M4c): try it in memory first — nothing is written.
      id: 'predict',
      label: t('branch.menu.predict', { head: head ?? t('common.currentBranch') }),
      enabled: can,
      run: () => void usePredict.getState().pick(tab.root, name)
    },
    {
      id: 'merge',
      label: t('branch.menu.merge', { name, head: head ?? t('common.currentBranch'), why }),
      enabled: can,
      run: () => void st().run(tab.root, { kind: 'merge', name, into: head ?? undefined })
    },
    {
      id: 'rebase',
      label: t('branch.menu.rebase', { head: head ?? t('common.currentBranch'), name, why }),
      enabled: can,
      run: () => void st().run(tab.root, { kind: 'rebase', onto: name, branch: head ?? undefined })
    }
  ]
}

/** 「이것만 보기」 · 「그래프에서 숨기기」: only what is drawn changes. A branch and its remote twin go together. */
function viewItems(tab: Tab, full: string): Entry[] {
  const view = st().settings.graphView?.[tab.root]
  const refs = withTwin(tab.refs?.refs ?? [], full)
  const set = (v: typeof view) => () => void st().setGraphView(tab.root, v)
  const hidden = isHidden(view, full)
  if (view?.only)
    return [
      ...(hidden ? [{ label: t('view.onlyToo'), run: set({ only: [...view.only, ...refs] }) }] : []),
      { label: t('view.all'), run: set(undefined) }
    ]
  return [
    { label: t('view.only'), run: set({ only: refs }) },
    hidden
      ? { label: t('view.show'), run: set(show(view, refs)) }
      : { label: t('view.hide'), enabled: shortOf(full) !== tab.refs?.head.branch || !full.startsWith('refs/heads/'), run: set(hide(view, refs)) }
  ]
}

const compareItem = (tab: Tab, hash: string): Entry => ({
  label: t('commit.menu.compare'),
  run: () => {
    // A PR covers the pane it shows in.
    usePr.getState().closeView(tab.root)
    void st().compareWith(tab.root, hash)
  }
})

/** 내려받기 · 올리기 · 강제 올리기 · 추적할 원격 브랜치, for any local branch. */
function syncItems(tab: Tab, r: BranchRef): Entry[] {
  const rules = st().settings.repos?.[tab.root]
  const isHead = tab.refs?.head.branch === r.name
  const from = r.upstreamRemote && r.upstream?.startsWith(`${r.upstreamRemote}/`) ? r.upstream.slice(r.upstreamRemote.length + 1) : undefined
  const remote = pushRemote(tab, r.name)
  // Its files are in another folder: git won't move the branch under them.
  const pull: WriteAction | null = !from || worktreeOf(tab, r) ? null : isHead ? { kind: 'pull', mode: 'ff-only' } : { kind: 'pull-into', remote: r.upstreamRemote!, from, branch: r.name }
  const push: WriteAction | null = remote ? { kind: 'push', remote, branch: r.name, setUpstream: !followsRemote(r) } : null
  const force: WriteAction | null = remote && r.upstream ? { kind: 'push-force', remote, branch: r.name } : null
  const item = (label: string, a: WriteAction | null): Entry => ({ label, enabled: !!a && !blockedBy(a, rules), run: () => a && void st().run(tab.root, a) })
  return [item(t('toolbar.pull'), pull), item(t('toolbar.push'), push), item(t('band.fail.forcePush'), force), upstreamItem(tab, r)]
}

/** Remote branches to follow: the one of the same name first. */
const UPSTREAMS = 30
function upstreamItem(tab: Tab, r: BranchRef): Entry {
  const to = (name: string | null) => () => void st().run(tab.root, { kind: 'upstream', branch: r.name, to: name })
  const all = (tab.refs?.refs ?? []).filter((x) => x.kind === 'remote').map((x) => x.name)
  const rank = (n: string) => (n === r.upstream ? 0 : n.endsWith(`/${r.name}`) ? 1 : 2)
  const near = all.sort((a, b) => rank(a) - rank(b)).slice(0, UPSTREAMS)
  return {
    label: t('branch.menu.upstream'),
    submenu: [
      ...near.map((name) => ({ label: name, checked: name === r.upstream, run: name === r.upstream ? undefined : to(name) })),
      ...(r.upstream ? [SEP, { label: t('branch.menu.untrack'), run: to(null) }] : [])
    ]
  }
}

type RefAt = { kind: string; name: string; target?: string }

function localEntries(tab: Tab, ref: RefAt): Entry[] {
  const isHead = tab.refs?.head.branch === ref.name
  const elsewhere = !!worktreeOf(tab, ref)
  const full = `refs/heads/${ref.name}`
  const r = tab.refs?.refs.find((x) => x.full === full)
  const twin = r && withTwin(tab.refs!.refs, full).length > 1 && r.upstreamRemote ? r : undefined
  const rules = st().settings.repos?.[tab.root]
  const gone: WriteAction | null = twin ? { kind: 'push-delete', remote: twin.upstreamRemote!, branch: ref.name } : null
  return [
    { label: isHead ? t('branch.menu.isCurrent') : (folderLabel(tab, ref) ?? t('branch.menu.switch', { name: ref.name })), enabled: !isHead, run: () => switchToRef(tab, ref) },
    newBranchItem(tab, ref.name),
    SEP,
    ...(r ? syncItems(tab, r) : []),
    SEP,
    ...joinItems(tab, ref.name),
    ...(r ? [compareItem(tab, r.target)] : []),
    SEP,
    ...viewItems(tab, full),
    SEP,
    ...branchPrItems(tab, ref),
    SEP,
    { label: t('branch.menu.rename'), run: () => st().setBand(tab.root, { k: 'input', what: 'rename', value: ref.name, from: ref.name }) },
    {
      label: t(isHead ? 'branch.menu.deleteCurrent' : elsewhere ? 'branch.menu.deleteElsewhere' : 'branch.menu.delete'),
      enabled: !isHead && !elsewhere,
      run: () => void st().run(tab.root, { kind: 'branch-delete', name: ref.name, force: false })
    },
    ...(gone ? [{ label: t('branch.menu.deleteOn', { ref: r!.upstream! }), enabled: !blockedBy(gone, rules), run: () => void st().run(tab.root, gone) }] : []),
    SEP,
    copy(t('branch.menu.copyName'), ref.name)
  ]
}

function remoteEntries(tab: Tab, ref: RefAt): Entry[] {
  const remote = tab.refs?.remotes?.find((r) => ref.name.startsWith(r + '/'))
  const branch = remote ? ref.name.slice(remote.length + 1) : ''
  const r = tab.refs?.refs.find((x) => x.kind === 'remote' && x.name === ref.name)
  const gone: WriteAction | null = remote && branch ? { kind: 'push-delete', remote, branch } : null
  return [
    { label: folderLabel(tab, ref) ?? t('branch.menu.track', { name: branch || ref.name }), enabled: !!switchAction(tab, ref), run: () => switchToRef(tab, ref) },
    newBranchItem(tab, ref.name),
    SEP,
    ...joinItems(tab, ref.name),
    ...(r ? [compareItem(tab, r.target)] : []),
    SEP,
    ...viewItems(tab, `refs/remotes/${ref.name}`),
    SEP,
    ...branchPrItems(tab, ref),
    SEP,
    { label: t('branch.menu.deleteRemote'), enabled: !!gone && !blockedBy(gone, st().settings.repos?.[tab.root]), run: () => gone && void st().run(tab.root, gone) },
    SEP,
    copy(t('branch.menu.copyName'), ref.name)
  ]
}

function tagEntries(tab: Tab, ref: RefAt): Entry[] {
  const name = ref.name
  const full = `refs/tags/${name}`
  const target = ref.target ?? tab.refs?.refs.find((r) => r.full === full)?.target
  const remotes = tab.refs?.remotes ?? []
  const rules = st().settings.repos?.[tab.root]
  const go = (a: WriteAction) => ({ enabled: !blockedBy(a, rules), run: () => void st().run(tab.root, a) })
  return [
    {
      label: t('tag.menu.checkout', { name }),
      enabled: !!target && !(tab.refs?.head.detached && tab.refs.head.hash === target),
      run: () => target && switchTo(tab, { kind: 'switch-detach', hash: target }, name)
    },
    // A branch of the same name would be meant otherwise.
    newBranchItem(tab, tab.refs?.refs.some((r) => r.full === `refs/heads/${name}`) ? full : name),
    SEP,
    ...remotes.map((remote) => ({ label: t('tag.menu.push', { remote }), ...go({ kind: 'tag-push', remote, name }) })),
    ...(target ? [SEP, compareItem(tab, target)] : []),
    SEP,
    ...viewItems(tab, full),
    SEP,
    { label: t('branch.menu.delete'), ...go({ kind: 'tag-delete', name }) },
    ...remotes.map((remote) => ({ label: t('branch.menu.deleteOn', { ref: `${remote}/${name}` }), ...go({ kind: 'tag-push-delete', remote, name }) })),
    SEP,
    copy(t('branch.menu.copyName'), name)
  ]
}

const newBranchItem = (tab: Tab, start: string): Entry => ({
  label: t('branch.menu.newHere'),
  run: () => st().setBand(tab.root, { k: 'input', what: 'branch', value: '', start })
})

function refEntries(tab: Tab, ref: RefAt): Entry[] {
  return ref.kind === 'local' ? localEntries(tab, ref) : ref.kind === 'remote' ? remoteEntries(tab, ref) : ref.kind === 'tag' ? tagEntries(tab, ref) : []
}

/** A branch · tag, on its label or in the sidebar. */
export function branchMenu(tab: Tab, ref: RefAt): void {
  // Detached: the label 「HEAD」 stands for its commit.
  if (ref.kind === 'head') return commitMenu(tab, tab.refs?.head.hash ?? WIP)
  void popup(refEntries(tab, ref))
}

/** Labels of one row listed in its commit's menu: with keys alone there is no other way to them. */
const ROW_REFS = 6
const KINDS: Record<string, number> = { local: 0, tag: 1, remote: 2 }

export function commitMenu(tab: Tab, hash: string): void {
  if (hash === WIP) return wipMenu(tab)
  const idx = tab.index.get(hash)
  const c = idx === undefined ? undefined : tab.list[idx]
  if (c?.stash) {
    stashMenu(tab, c.stash)
    return
  }
  const named = (c?.refs ?? [])
    .filter((r) => r.kind in KINDS)
    .sort((a, b) => KINDS[a.kind] - KINDS[b.kind])
    .slice(0, ROW_REFS)
  void popup([
    ...standItems(tab, hash),
    { label: t('commit.menu.tag'), run: () => st().setBand(tab.root, { k: 'input', what: 'tag', value: '', start: hash }) },
    SEP,
    ...historyItems(tab, hash, c?.parents.length ?? 1),
    rebaseItem(tab, hash),
    SEP,
    compareItem(tab, hash),
    SEP,
    ...named.map((r) => ({ label: r.name, submenu: refEntries(tab, { kind: r.kind, name: r.name }) })),
    SEP,
    copy(t('commit.menu.copyHash'), hash),
    { label: t('commit.menu.copyMessage'), run: () => void copyMessage(tab, hash, c?.subject ?? '') }
  ])
}

/** The whole message (the list only has its first line). */
async function copyMessage(tab: Tab, hash: string, subject: string): Promise<void> {
  const r = tab.detail?.hash === hash && tab.detail.value ? { ok: true as const, value: tab.detail.value } : await window.tail.show(tab.root, hash)
  await navigator.clipboard.writeText(r.ok ? r.value.message : subject)
}

/**
 * cherry-pick · revert · reset (M3). Every one goes through the confirm band (command preview);
 * reset --hard is a red band that names the uncommitted files it throws away.
 */
export function historyActions(tab: Tab, hash: string, parents: number) {
  const head = tab.refs?.head.hash
  const merge = parents > 1
  const files = tab.status?.files.filter((f) => f.kind !== 'ignored' && f.kind !== 'untracked').length ?? 0
  const isHead = head === hash
  return {
    cherry: { kind: 'cherry-pick', hash, merge } as WriteAction,
    revert: { kind: 'revert', hash, merge } as WriteAction,
    soft: { kind: 'reset', mode: 'soft', hash } as WriteAction,
    mixed: { kind: 'reset', mode: 'mixed', hash } as WriteAction,
    hard: { kind: 'reset', mode: 'hard', hash, files } as WriteAction,
    isHead,
    unborn: !head
  }
}

function historyItems(tab: Tab, hash: string, parents: number): Entry[] {
  const h = historyActions(tab, hash, parents)
  const go = (a: WriteAction) => () => void st().run(tab.root, a)
  const where = tab.refs?.head.branch ?? t('common.detached')
  return [
    { id: 'cherry', label: t('commit.menu.cherryPick', { where }), enabled: !h.isHead && !h.unborn, run: go(h.cherry) },
    { id: 'revert', label: t('commit.menu.revert'), enabled: !h.unborn, run: go(h.revert) },
    {
      label: t('commit.menu.reset', { where }),
      submenu: [
        { label: t('commit.menu.resetSoft'), enabled: !h.isHead, run: go(h.soft) },
        { label: t('commit.menu.resetMixed'), enabled: !h.isHead, run: go(h.mixed) },
        { label: t('commit.menu.resetHard'), run: go(h.hard) }
      ]
    }
  ]
}

/** 「여기서부터 다시 정리…」 (M4b): interactive rebase from this commit up to HEAD. */
function rebaseItem(tab: Tab, hash: string): Entry {
  const stopped = !!useConflict.getState().repos[tab.root]?.c
  const why = stopped ? t('branch.why.conflict') : !tab.refs?.head.hash ? t('branch.why.noCommits') : ''
  return {
    id: 'rebase-i',
    label: t('commit.menu.rebase', { why }),
    enabled: !why,
    run: () => void useRebase.getState().open(tab.root, hash)
  }
}

export function stashMenu(tab: Tab, ref: string): void {
  void popup(stashItems(tab, ref))
}
