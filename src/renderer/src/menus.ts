// Right-click menus (native, via the main process) and the double-click switch.
import type { WriteAction } from '@shared/commands'
import { t } from '@shared/i18n'
import type { MenuItem } from '@shared/types'
import { rowCheckout, switchAction } from './actions'
import { useStore, WIP, type Tab } from './store'
import { useConflict } from './conflict'
import { useRebase } from './rebase'
import { usePredict } from './predict'
import { branchPrItems } from './prMenu'

export type Entry = MenuItem & { run?: () => void }

export async function popup(entries: Entry[]): Promise<void> {
  const items: MenuItem[] = entries.map(({ id, label, enabled, separator }) => ({ id, label, enabled, separator }))
  const id = await window.tail.popupMenu(items)
  entries.find((e) => e.id === id)?.run?.()
}

export const sep = (n: number): Entry => ({ id: `sep${n}`, label: '', separator: true })
const st = () => useStore.getState()

/** Switch, asking what to do with uncommitted changes first (2판 「전환 — 이름표 두 번 누르기」). */
export function switchTo(tab: Tab, action: WriteAction | null, target: string): void {
  if (!action) return
  const files = tab.status?.files.filter((f) => f.kind !== 'ignored').length ?? 0
  if (files > 0) {
    st().setBand(tab.root, { k: 'switch-dirty', action, target, files })
    return
  }
  void st().run(tab.root, action)
}

export function switchToRef(tab: Tab, ref: { kind: string; name: string }): void {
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
        const label = a?.kind === 'switch-track' ? t('branch.menu.track', { name: a.name }) : t('branch.menu.switch', { name: r.name })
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

export function branchMenu(tab: Tab, ref: { kind: string; name: string; target?: string }): void {
  const head = tab.refs?.head.branch
  const remotes = tab.refs?.remotes ?? []
  if (ref.kind === 'local') {
    const isHead = head === ref.name
    void popup([
      { id: 'switch', label: isHead ? t('branch.menu.isCurrent') : t('branch.menu.switch', { name: ref.name }), enabled: !isHead, run: () => switchToRef(tab, ref) },
      {
        id: 'new',
        label: t('branch.menu.newHere'),
        run: () => st().setBand(tab.root, { k: 'input', what: 'branch', value: '', start: ref.name })
      },
      sep(1),
      ...joinItems(tab, ref.name),
      sep(2),
      ...branchPrItems(tab, ref),
      { id: 'rename', label: t('branch.menu.rename'), run: () => st().setBand(tab.root, { k: 'input', what: 'rename', value: ref.name, from: ref.name }) },
      {
        id: 'delete',
        label: isHead ? t('branch.menu.deleteCurrent') : t('branch.menu.delete'),
        enabled: !isHead,
        run: () => void st().run(tab.root, { kind: 'branch-delete', name: ref.name, force: false })
      }
    ])
    return
  }
  if (ref.kind === 'remote') {
    const remote = remotes.find((r) => ref.name.startsWith(r + '/'))
    const branch = remote ? ref.name.slice(remote.length + 1) : ''
    void popup([
      { id: 'switch', label: t('branch.menu.track', { name: branch || ref.name }), enabled: !!switchAction(tab, ref), run: () => switchToRef(tab, ref) },
      {
        id: 'new',
        label: t('branch.menu.newHere'),
        run: () => st().setBand(tab.root, { k: 'input', what: 'branch', value: '', start: ref.name })
      },
      sep(1),
      ...joinItems(tab, ref.name),
      sep(2),
      ...branchPrItems(tab, ref),
      {
        id: 'delete',
        label: t('branch.menu.deleteRemote', {  }),
        enabled: !!remote && !!branch,
        run: () => remote && void st().run(tab.root, { kind: 'push-delete', remote, branch })
      }
    ])
    return
  }
  if (ref.kind === 'tag' && ref.target) commitMenu(tab, ref.target)
}

export function commitMenu(tab: Tab, hash: string): void {
  if (hash === WIP) return
  const idx = tab.index.get(hash)
  const c = idx === undefined ? undefined : tab.list[idx]
  if (c?.stash) {
    stashMenu(tab, c.stash)
    return
  }
  void popup([
    ...standItems(tab, hash),
    sep(1),
    ...historyItems(tab, hash, c?.parents.length ?? 1),
    sep(4),
    rebaseItem(tab, hash),
    sep(3),
    { id: 'copy', label: t('commit.menu.copyHash'), run: () => void navigator.clipboard.writeText(hash) }
  ])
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
    sep(2),
    { id: 'reset-soft', label: t('commit.menu.resetSoft', { where }), enabled: !h.isHead, run: go(h.soft) },
    { id: 'reset-mixed', label: t('commit.menu.resetMixed', { where }), enabled: !h.isHead, run: go(h.mixed) },
    { id: 'reset-hard', label: t('commit.menu.resetHard', { where }), enabled: true, run: go(h.hard) }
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
  void popup([
    { id: 'pop', label: t('stash.menu.pop'), run: () => void st().run(tab.root, { kind: 'stash-pop', ref }) },
    { id: 'apply', label: t('stash.menu.apply'), run: () => void st().run(tab.root, { kind: 'stash-apply', ref }) },
    sep(1),
    { id: 'drop', label: t('stash.menu.drop'), run: () => void st().run(tab.root, { kind: 'stash-drop', ref }) }
  ])
}
