// Stash · Pop: what the buttons do, and the stash items of every right-click menu (menus.ts shows them).
import type { WriteAction } from '@shared/commands'
import { t } from '@shared/i18n'
import { canStash, filesName, needsAside, nextName, stashParts, stashTitle } from '@shared/stash'
import type { ChangedFile, StashEntry, StatusFile } from '@shared/types'
import { SEP, type Entry } from './menuKit'
import { useStore, type Tab } from './store'

const st = () => useStore.getState()

export const stashOf = (tab: Tab, ref: string): StashEntry | undefined => tab.refs?.stashes?.find((s) => s.ref === ref)
const hiddenOf = (root: string): string[] => st().settings.hiddenStashes?.[root] ?? []

/** Why nothing can be stashed now. */
export function stashOff(tab: Tab): string | undefined {
  const p = stashParts(tab.status)
  return !tab.refs?.head.hash ? t('common.noCommits') : p.unmerged ? t('undo.off.conflict') : p.files ? undefined : t('common.noChanges')
}

/**
 * The summary typed in the commit panel names the stash, as the 「// WIP」 line does in other apps.
 * Not while amending: that text is the last commit's.
 */
const typed = (tab: Tab): string => (tab.draft.amend ? '' : tab.draft.summary.trim())

export const stashAction = (tab: Tab): WriteAction => ({ kind: 'stash-push', message: typed(tab) })

/** Run a stash; a summary it was named after has done its work (a body is kept: the name doesn't hold it). */
export async function pushStash(tab: Tab, action: WriteAction): Promise<void> {
  const used = action.kind === 'stash-push' && !!action.message && action.message === typed(tab) && !tab.draft.body.trim()
  if ((await st().run(tab.root, action)) && used) st().setDraft(tab.root, { summary: '' })
}

/** One click: everything, right away. */
export const stashNow = (tab: Tab): void => void pushStash(tab, stashAction(tab))

export const askStashMessage = (tab: Tab): void => st().setBand(tab.root, { k: 'stash', value: typed(tab) })

/** What an empty message box will become. */
export function defaultName(tab: Tab): string {
  const head = tab.refs?.head
  const i = head?.hash ? tab.index.get(head.hash) : undefined
  return nextName(head, i === undefined ? undefined : tab.list[i].subject)
}

/** The uncommitted row · 「…」 of the commit panel · the toolbar's Stash. */
export function stashWorkItems(tab: Tab): Entry[] {
  const p = stashParts(tab.status)
  const off = !!stashOff(tab) || !!tab.repo?.running
  return [
    { id: 'stash', label: t('menu.stash'), enabled: !off, run: () => stashNow(tab) },
    { id: 'stash-message', label: t('stash.menu.message'), enabled: !off, run: () => askStashMessage(tab) },
    ...(p.staged && p.staged < p.files
      ? [{ id: 'stash-staged', label: t('stash.menu.staged', { n: p.staged }), enabled: !off && !p.mixed, run: () => void pushStash(tab, { kind: 'stash-push', message: typed(tab), staged: true }) }]
      : [])
  ]
}

const MANY = 1000

/** Only these files: staged or not, new ones too. Files staged besides them stay staged. */
export function stashFilesAction(tab: Tab, picked: StatusFile[]): WriteAction {
  const files = picked.filter(canStash)
  const paths = [...new Set(files.flatMap((f) => (f.from ? [f.path, f.from] : [f.path])))]
  // git's own stash can't take thousands of names (its helpers get them on a command line). All of them = no names.
  const had = new Set(paths)
  const all = paths.length > MANY && (tab.status?.files ?? []).every((f) => f.kind === 'ignored' || had.has(f.path))
  if (all) return { kind: 'stash-push', message: filesName(paths) }
  return { kind: 'stash-push', message: filesName([...new Set(files.map((f) => f.path))]), paths, ...(needsAside(tab.status, paths) ? { aside: true } : {}) }
}

/** Files picked in the commit panel. */
export function stashFileItems(tab: Tab, files: StatusFile[]): Entry[] {
  const can = files.filter(canStash)
  const names = new Set((can.length ? can : files).map((f) => f.path))
  const what = names.size === 1 ? filesName([...names]) : t('common.files', { n: names.size })
  return [{ id: 'stash-files', label: t('stash.menu.files', { what }), enabled: can.length > 0 && !stashOff(tab) && !tab.repo?.running, run: () => void st().run(tab.root, stashFilesAction(tab, can)) }]
}

/** A stash, wherever it is shown: its graph row · the sidebar · 「더 보기」. */
export function stashItems(tab: Tab, ref: string): Entry[] {
  const s = stashOf(tab, ref)
  if (!s) return []
  const { hash } = s
  const run = (a: WriteAction) => () => void st().run(tab.root, a)
  const parts = stashParts(tab.status)
  const dirty = parts.files > 0
  const free = !tab.repo?.running && !parts.unmerged
  const hidden = hiddenOf(tab.root).includes(hash)
  return [
    { id: 'pop', label: t('stash.menu.pop'), enabled: free, run: run({ kind: 'stash-pop', ref, hash }) },
    { id: 'apply', label: t('stash.menu.apply'), enabled: free, run: run({ kind: 'stash-apply', ref, hash }) },
    SEP,
    // `git stash branch` goes to the new branch first and only then finds out that files overlap.
    { id: 'stash-branch', label: t('stash.menu.branch', { why: dirty ? t('branch.why.dirty') : '' }), enabled: !dirty, run: () => st().setBand(tab.root, { k: 'stash-branch', stash: s }) },
    { id: 'stash-rename', label: t('stash.menu.rename'), run: () => st().setBand(tab.root, { k: 'stash-rename', stash: s }) },
    { id: 'stash-hide', label: t(hidden ? 'stash.menu.show' : 'stash.menu.hide'), run: () => st().hideStashes(tab.root, [hash], !hidden) },
    SEP,
    { id: 'drop', label: t('stash.menu.drop'), run: run({ kind: 'stash-drop', ref, hash, what: stashTitle(s) }) }
  ]
}

/** The sidebar's 「임시 보관」 title. */
export function stashGroupItems(tab: Tab): Entry[] {
  const all = (tab.refs?.stashes ?? []).map((s) => s.hash)
  const n = all.filter((h) => hiddenOf(tab.root).includes(h)).length
  return [
    { id: 'hide-all', label: t('stash.menu.hideAll'), enabled: n < all.length, run: () => st().hideStashes(tab.root, all, true) },
    { id: 'show-all', label: t('stash.menu.showAll'), enabled: n > 0, run: () => st().hideStashes(tab.root, all, false) }
  ]
}

export const applyFileAction = (hash: string, f: ChangedFile): WriteAction => ({ kind: 'stash-file', hash, path: f.path, from: f.from, at: f.at })

/** A file inside a stash. */
export function stashedFileItems(tab: Tab, hash: string, f: ChangedFile): Entry[] {
  return [{ id: 'stash-file', label: t('stash.menu.file'), enabled: !tab.repo?.running, run: () => void st().run(tab.root, applyFileAction(hash, f)) }]
}
