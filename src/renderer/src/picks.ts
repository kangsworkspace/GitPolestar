// Files picked in 바뀐 파일 (⌘ · ⇧ click), acted on together.
import { commandFor, type WriteAction } from '@shared/commands'
import { t } from '@shared/i18n'
import type { StatusFile } from '@shared/types'
import { isUnborn } from './actions'
import { bothPaths, discardAction } from './menuFiles'
import type { Entry } from './menuKit'
import { stashFileItems } from './stash'
import { useStore, type Tab } from './store'

/** A row: `u:path` in 담기 전, `s:path` in 담김. */
export interface Picked {
  key: string
  f: StatusFile
}

const isStaged = (x: Picked): boolean => x.key.startsWith('s:')

/** What can be done to them. Each command takes the rows of its own list. */
export function pickedActions(picked: Picked[], unborn: boolean): { stage: WriteAction | null; unstage: WriteAction | null; discard: WriteAction[] } {
  const before = picked.filter((x) => !isStaged(x)).map((x) => x.f)
  const staged = picked.filter(isStaged).map((x) => x.f)
  const gone = before.map(discardAction)
  const paths = (kind: 'discard' | 'clean') => gone.flatMap((a) => (a?.kind === kind ? a.paths : []))
  // With a conflicted file among them there is no throwing away: its sides are chosen elsewhere.
  const kinds = gone.includes(null) ? [] : (['discard', 'clean'] as const).filter((k) => paths(k).length)
  return {
    stage: before.length ? { kind: 'stage', paths: before.flatMap((f) => bothPaths(f, 'u')) } : null,
    unstage: staged.length ? { kind: 'unstage', paths: staged.flatMap((f) => bothPaths(f, 's')), unborn } : null,
    discard: kinds.map((kind) => ({ kind, paths: paths(kind) }))
  }
}

/** Throw them away: one question, also when it takes two commands (changed files · new files). */
function askDiscard(tab: Tab, actions: WriteAction[]): void {
  const [first, ...then] = actions
  if (!then.length) return void useStore.getState().run(tab.root, first)
  const count = (a: WriteAction): number => ('paths' in a ? (a.paths?.length ?? 0) : 0)
  const changed = count(first)
  const fresh = count(then[0])
  useStore.getState().setBand(tab.root, {
    k: 'confirm',
    severe: true,
    ok: t('cmd.discard.files', { n: changed + fresh }),
    text: `${commandFor(first).danger} · ${t('cmd.clean.danger', { what: t('commit.newFiles', { n: fresh }) })}`,
    action: first,
    then
  })
}

/** Right click on one of several picked rows. */
export function pickedItems(tab: Tab, picked: Picked[]): Entry[] {
  const a = pickedActions(picked, isUnborn(tab))
  const free = !tab.repo?.running
  const n = picked.filter(isStaged).length
  const files = (k: number) => t('common.files', { n: k })
  const run = (x: WriteAction) => () => void useStore.getState().run(tab.root, x)
  const { stage, unstage, discard } = a
  return [
    ...(stage ? [{ label: `${t('commit.stage')} · ${files(picked.length - n)}`, enabled: free, run: run(stage) }] : []),
    ...(unstage ? [{ label: `${t('commit.unstage')} · ${files(n)}`, enabled: free, run: run(unstage) }] : []),
    ...(stage ? [{ label: `${t('common.discard')} · ${files(picked.length - n)}…`, enabled: free && discard.length > 0, run: () => askDiscard(tab, discard) }] : []),
    ...stashFileItems(tab, picked.map((x) => x.f))
  ]
}

/** The row the keyboard goes on to when `gone` leave their list: the next one there, else the one before. */
export function nextRow(order: string[], gone: string[]): string | undefined {
  const list = order.filter((k) => k[0] === gone[0]?.[0])
  const last = Math.max(...gone.map((k) => list.indexOf(k)))
  const free = (k: string): boolean => !gone.includes(k)
  return list.slice(last + 1).find(free) ?? list.slice(0, Math.max(0, last)).reverse().find(free)
}
