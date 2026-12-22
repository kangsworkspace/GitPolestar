// Right click on files: the uncommitted ones, a commit's, and 작업 중 itself (12-16).
import type { WriteAction } from '@shared/commands'
import { ignoreChoices } from '@shared/ignore'
import { t } from '@shared/i18n'
import type { ChangedFile, StatusFile } from '@shared/types'
import { isUnborn } from './actions'
import { stashedFileItems, stashFileItems, stashWorkItems } from './stash'
import { copy, popup, SEP, type Entry } from './menuKit'
import { useStore, type Tab } from './store'

const run = (tab: Tab, a: WriteAction) => () => void useStore.getState().run(tab.root, a)

/**
 * Both names of a file renamed on this side (`u` 담기 전 · `s` 담김): git needs the old one too. Not when only the other
 * side is the rename (RM): the index has no such file any more, and git refuses the whole command.
 */
export const bothPaths = (f: StatusFile, side: 'u' | 's'): string[] => (f.from && (side === 'u' ? f.y : f.x) === 'R' ? [f.path, f.from] : [f.path])

/** Throwing one uncommitted file's changes away; null = not for this one. */
export function discardAction(f: StatusFile): WriteAction | null {
  if (f.kind === 'unmerged') return null
  return f.kind === 'untracked' ? { kind: 'clean', paths: [f.path] } : { kind: 'discard', paths: [f.path] }
}

/** Look at the file where it is: editor · Finder · its path. */
function placeItems(tab: Tab, path: string, gone = false): Entry[] {
  return [
    { label: t('common.openEditor'), enabled: !gone, run: () => void window.tail.openEditor(tab.root, path) },
    { label: t('common.finder'), enabled: !gone, run: () => window.tail.revealFile(tab.root, path) },
    copy(t('file.menu.copyPath'), path),
    copy(t('file.menu.copyFullPath'), `${tab.root}/${path}`)
  ]
}

/** 「파일 기록」 · 「줄별 기록」. `rev`: as of that commit. */
export function pastItems(tab: Tab, path: string, o: { rev?: string; fresh?: boolean; gone?: boolean } = {}): Entry[] {
  const open = (mode: 'log' | 'blame') => () => useStore.getState().openFile(tab.root, { path, mode, rev: o.rev })
  return [
    { label: t('file.log'), enabled: !o.fresh, run: open('log') },
    { label: t('file.blame'), enabled: !o.fresh && !o.gone, run: open('blame') }
  ]
}

function ignoreItem(tab: Tab, f: StatusFile): Entry {
  if (f.kind !== 'untracked') {
    const pattern = ignoreChoices(f.path)[0].pattern
    return { label: t('file.menu.untrack'), enabled: f.kind !== 'unmerged' && f.y !== 'D' && f.x !== 'D', run: run(tab, { kind: 'untrack', pattern, path: f.path }) }
  }
  return { label: t('file.menu.ignore'), submenu: ignoreChoices(f.path).map(({ pattern }) => ({ label: pattern, run: run(tab, { kind: 'ignore', pattern, path: f.path }) })) }
}

/** 바뀐 파일: 담기 전 (`u`) or 담김 (`s`). */
export function workFileMenu(tab: Tab, f: StatusFile, kind: 'u' | 's'): void {
  const discard = kind === 'u' ? discardAction(f) : null
  const gone = kind === 'u' ? f.y === 'D' : f.x === 'D'
  void popup([
    kind === 'u'
      ? { label: t('commit.stage'), run: run(tab, { kind: 'stage', paths: bothPaths(f, 'u') }) }
      : { label: t('commit.unstage'), run: run(tab, { kind: 'unstage', paths: bothPaths(f, 's'), unborn: isUnborn(tab) }) },
    ...(kind === 'u' ? [{ label: t('common.discardAsk'), enabled: !!discard, run: () => discard && run(tab, discard)() }] : []),
    ...stashFileItems(tab, [f]),
    SEP,
    ignoreItem(tab, f),
    SEP,
    ...pastItems(tab, f.path, { fresh: f.kind === 'untracked' || f.x === 'A', gone }),
    SEP,
    ...placeItems(tab, f.path, gone)
  ])
}

/** A file of a commit, or of a stash: that one is put back through the stash, not 「바꾸기」. */
export function commitFileMenu(tab: Tab, hash: string, f: ChangedFile, stash = false): void {
  const gone = f.status === 'D'
  const dirty = !!tab.status?.files.some((x) => x.path === f.path && x.kind !== 'ignored')
  void popup([
    ...(stash ? [...stashedFileItems(tab, hash, f), SEP] : []),
    // `at`: new in the stash, so no commit has it.
    ...pastItems(tab, f.path, { rev: stash ? undefined : hash, gone, fresh: !!f.at }),
    SEP,
    ...(stash ? [] : [{ label: t('file.menu.restore'), enabled: !gone, run: run(tab, { kind: 'restore-file', hash, path: f.path, dirty }) }]),
    SEP,
    ...placeItems(tab, f.path)
  ])
}

/** 작업 중 (the row on top). */
export function wipMenu(tab: Tab): void {
  const files = (tab.status?.files ?? []).filter((f) => f.kind !== 'ignored')
  void popup([
    { label: t('commit.stageAll'), enabled: files.some((f) => f.y !== '.'), run: run(tab, { kind: 'stage-all' }) },
    { label: t('commit.unstageAll'), enabled: files.some((f) => f.x !== '.' && f.x !== '?'), run: run(tab, { kind: 'unstage-all', unborn: isUnborn(tab) }) },
    SEP,
    ...stashWorkItems(tab),
    SEP,
    { label: t('common.finder'), run: () => window.tail.reveal(tab.root) },
    { label: t('common.openTerminal'), run: () => void window.tail.openTerminal(tab.root) }
  ])
}
