// 숨기기 · 이것만 보기 (우클릭, 12-16): which branches · tags the graph draws. The repository is not
// touched — this only changes what `git log` is asked for. Kept per repository in the app's settings.
import type { BranchRef, Commit, GraphView, RefList } from './types'

export const STASHES = 'refs/stash'

const NS: Record<string, string> = { local: 'refs/heads/', remote: 'refs/remotes/', tag: 'refs/tags/' }

export const isPlain = (v: GraphView | undefined): boolean => !v || (!v.only?.length && !v.hide?.length)

/** Is this ref left out of the graph? */
export function isHidden(v: GraphView | undefined, full: string): boolean {
  if (!v) return false
  if (v.only?.length) return !v.only.includes(full)
  return !!v.hide?.includes(full)
}

/**
 * What to ask `git log` for instead of plain `--all`. The refs come from git itself, so they hold no glob
 * characters. --ignore-missing: one may have been deleted since.
 */
export function logRefs(v: GraphView | undefined): string[] {
  if (v?.only?.length) return ['--ignore-missing', ...v.only]
  return [...(v?.hide ?? []).filter((r) => r !== STASHES).map((r) => `--exclude=${r}`), '--exclude=refs/stash', '--all']
}

/** Labels of hidden refs go too; HEAD's own label always stays (you are there). */
export function dropHidden(commits: Commit[], v: GraphView | undefined): Commit[] {
  if (isPlain(v)) return commits
  return commits.map((c) => (c.refs.some((r) => !r.isHead && isHidden(v, r.full)) ? { ...c, refs: c.refs.filter((r) => r.isHead || !isHidden(v, r.full)) } : c))
}

/** A local branch and the remote one it follows under the same name are one label: they go together. */
export function withTwin(refs: readonly BranchRef[], full: string): string[] {
  const r = refs.find((x) => x.full === full)
  if (r?.kind !== 'local' || !r.upstream || !r.upstream.endsWith(`/${r.name}`)) return [full]
  const up = refs.find((x) => x.kind === 'remote' && x.name === r.upstream)
  return up ? [full, up.full] : [full]
}

/** What can go from one sidebar group: everything but the current branch. */
export function groupRefs(list: RefList | undefined, kind: string): string[] {
  if (kind === 'stash') return [STASHES]
  return (list?.refs ?? []).filter((r) => r.kind === kind && !(kind === 'local' && r.name === list?.head.branch)).map((r) => r.full)
}

export function hide(v: GraphView | undefined, refs: string[]): GraphView | undefined {
  return clean({ hide: [...new Set([...(v?.hide ?? []), ...refs])] })
}

export function show(v: GraphView | undefined, refs: string[]): GraphView | undefined {
  return clean({ hide: (v?.hide ?? []).filter((r) => !refs.includes(r)) })
}

/** 「전부 보기」 of one group: also what is hidden there but no longer exists. */
export function showGroup(v: GraphView | undefined, kind: string): GraphView | undefined {
  const ns = kind === 'stash' ? STASHES : NS[kind]
  return clean({ hide: (v?.hide ?? []).filter((r) => !r.startsWith(ns)) })
}

const clean = (v: GraphView): GraphView | undefined => (isPlain(v) ? undefined : v)

/**
 * After the refs were read: forget what was deleted since. An 「이것만 보기」 whose refs are all gone ends,
 * so the graph is never empty for a reason nobody can see. Same object back = nothing to change.
 */
export function prune(v: GraphView | undefined, list: RefList): GraphView | undefined {
  if (isPlain(v)) return undefined
  const there = new Set(list.refs.map((r) => r.full))
  const keep = (arr?: string[]) => arr?.filter((r) => r === STASHES || there.has(r))
  const next: GraphView = v!.only?.length ? { only: keep(v!.only) } : { hide: keep(v!.hide) }
  if ((next.only?.length ?? 0) === (v!.only?.length ?? 0) && (v!.only?.length || (next.hide?.length ?? 0) === (v!.hide?.length ?? 0))) return v
  return clean(next)
}

/** 「refs/heads/main」 → 「main」 */
export const shortOf = (full: string): string => full.replace(/^refs\/(heads|remotes|tags)\//, '')
