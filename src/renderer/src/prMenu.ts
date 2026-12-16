// Right-click items about PRs — every one of them is made here; menus.ts only says where they go.
import { prPair, type PullRequest } from '@shared/pr'
import { t } from '@shared/i18n'
import { popup, sep, switchToRef, type Entry } from './menus'
import { defaultBase, remoteOf, usePr } from './pr'
import type { Tab } from './store'
import { useStore } from './store'

const copy = (text: string) => () => void navigator.clipboard.writeText(text)

/** Stand on the PR's branch: ours if it is here, else gh brings it (a fork · not fetched yet). */
export function checkoutPr(tab: Tab, p: PullRequest): void {
  const remote = p.fork ? undefined : remoteOf(tab, p.head)
  if (!p.fork && tab.refs?.refs.some((r) => r.kind === 'local' && r.name === p.head)) switchToRef(tab, { kind: 'local', name: p.head })
  else if (remote) switchToRef(tab, { kind: 'remote', name: `${remote}/${p.head}` })
  else void usePr.getState().act(tab.root, { kind: 'checkout', n: p.number })
}

export const isHere = (tab: Tab, p: PullRequest): boolean => !p.fork && tab.refs?.head.branch === p.head

/** Where the PR's branch is in the graph */
function targetOf(tab: Tab, p: PullRequest): string | undefined {
  if (p.fork) return undefined
  const remote = remoteOf(tab, p.head)
  const find = (kind: string, name: string) => tab.refs?.refs.find((r) => r.kind === kind && r.name === name)?.target
  return find('local', p.head) ?? (remote ? find('remote', `${remote}/${p.head}`) : undefined)
}

function openItems(tab: Tab, p: PullRequest): Entry[] {
  return [
    { id: 'pr-view', label: t('pr.menu.view', { n: p.number }), run: () => usePr.getState().openView(tab.root, p.number) },
    { id: 'pr-files', label: t('pr.menu.files', { n: p.number }), run: () => usePr.getState().openView(tab.root, p.number, 'files') },
    { id: 'pr-web', label: t('pr.menu.open'), run: () => void window.open(p.url, '_blank') }
  ]
}

/** A PR in the sidebar */
export function prMenu(tab: Tab, p: PullRequest): void {
  const target = targetOf(tab, p)
  void popup([
    ...openItems(tab, p),
    sep(1),
    { id: 'pr-checkout', label: t('pr.menu.checkout', { name: p.head }), enabled: !isHere(tab, p), run: () => checkoutPr(tab, p) },
    {
      id: 'pr-graph',
      label: t('pr.menu.graph'),
      enabled: !!target,
      run: () => {
        usePr.getState().closeView(tab.root)
        if (target) void useStore.getState().reveal(tab.root, target)
      }
    },
    sep(2),
    { id: 'pr-num', label: t('pr.menu.copyNumber', { n: p.number }), run: copy(`#${p.number}`) },
    { id: 'pr-url', label: t('pr.menu.copyUrl'), run: copy(p.url) },
    { id: 'pr-branch', label: t('pr.menu.copyBranch'), run: copy(p.head) }
  ])
}

/**
 * On a branch's own menu: its open PR, else 「PR 만들기」 from it — and, like dropping the current branch
 * on this one, from the current branch into it. Nothing where there can be no PR.
 */
export function branchPrItems(tab: Tab, ref: { kind: string; name: string }): Entry[] {
  const repo = usePr.getState().repos[tab.root]
  if (!tab.refs?.remotes?.length || repo?.state?.kind === 'not-github') return []
  const here = { kind: ref.kind, name: ref.name }
  const bare = ref.kind === 'remote' ? ref.name.replace(/^[^/]+\//, '') : ref.name
  const open = repo?.byBranch.get(bare)
  const head = tab.refs.head.branch
  const make = [
    open ? null : prPair(here, { kind: 'local', name: defaultBase(tab.root, bare) }, tab.refs),
    head ? prPair({ kind: 'local', name: head }, here, tab.refs) : null
  ].filter((x) => !!x)
  const items: Entry[] = [
    ...(open ? openItems(tab, open) : []),
    ...make.map((p, i): Entry => ({ id: `pr-new${i}`, label: t('pr.menu.create', { head: p.head, base: p.base }), run: () => usePr.getState().openForm(tab.root, p) }))
  ]
  return items.length ? [...items, sep(9)] : []
}
