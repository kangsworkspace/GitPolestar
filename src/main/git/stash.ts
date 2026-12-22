// The stash writes that take more than one git command, and finding a stash again by its hash.
import { lstat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { commandFor, literal, type WriteAction } from '../../shared/commands'
import { parseStashList, STASH_ARGS } from '../../shared/gitParse'
import { storeLine } from '../../shared/stash'
import { t } from '../../shared/i18n'
import type { StashEntry } from '../../shared/types'
import { runGit, type GitResult } from './runGit'

type Exec = (args: string[]) => Promise<GitResult>

export async function readStashes(root: string): Promise<StashEntry[]> {
  const r = await runGit(root, STASH_ARGS, { quiet: true })
  return r.code === 0 ? parseStashList(r.stdout) : []
}

/** Files in each stash, by its hash. New files are in a third parent of their own, which the list never mentions. */
export async function readStashFiles(root: string): Promise<Record<string, number>> {
  const names = ['--first-parent', '--name-only', '-z', '--format=%x1e%H%x1f%P%x1f']
  const read = async (args: string[]) => {
    const r = await runGit(root, ['-c', 'log.showSignature=false', '-c', 'log.showRoot=true', ...args], { quiet: true })
    return (r.code === 0 ? r.stdout : '').split('\x1e').slice(1).map((rec) => {
      const [hash, parents, files] = rec.split('\x1f')
      return { hash, fresh: parents.split(' ')[2], n: files.split('\0').filter((x) => x.trim()).length }
    })
  }
  const all = await read(['stash', 'list', '-m', ...names])
  const fresh = all.flatMap((s) => s.fresh ?? [])
  const news = new Map((fresh.length ? await read(['log', '--no-walk', ...names, ...fresh, '--']) : []).map((x) => [x.hash, x.n]))
  return Object.fromEntries(all.map((s) => [s.hash, s.n + (news.get(s.fresh) ?? 0)]))
}

/**
 * stash@{n} is a position, and it moves when another window or a terminal stashes in between. An action
 * that says which stash it means (`hash`) gets the position it has now; null = it is not there any more.
 */
export async function locate(root: string, a: WriteAction): Promise<WriteAction | null> {
  if (a.kind === 'stash-rename') {
    const now = await readStashes(root)
    return [...a.above, a].every((x, i) => now[i]?.hash === x.hash) ? a : null
  }
  if (!('ref' in a) || !a.ref || !('hash' in a) || !a.hash) return a
  const now = await readStashes(root)
  if (now.some((s) => s.ref === a.ref && s.hash === a.hash)) return a
  const found = now.find((s) => s.hash === a.hash)
  return found ? { ...a, ref: found.ref } : null
}

/** What is staged now, as a tree, or undefined when nothing is. A pop that is given up puts it back. */
export async function stagedTree(root: string): Promise<string | undefined> {
  if ((await runGit(root, ['diff', '--cached', '--quiet', 'HEAD', '--'], { quiet: true })).code !== 1) return undefined
  const r = await runGit(root, ['write-tree'], { quiet: true })
  return r.code === 0 ? r.stdout.trim() : undefined
}

/**
 * Would writing this file lose something no commit has? Changes of its own — or a file git does not follow
 * (an ignored one is in no status, so the window cannot know).
 */
export async function hasOwnContent(root: string, path: string): Promise<boolean> {
  if (!(await lstat(join(root, path)).catch(() => null))) return false
  const [st, known] = await Promise.all([
    runGit(root, ['status', '--porcelain', '--untracked-files=all', '--', literal(path)], { quiet: true }),
    runGit(root, ['ls-files', '--', literal(path)], { quiet: true })
  ])
  return st.code !== 0 || !!st.stdout.trim() || !known.stdout.trim()
}

export const isStashSteps = (a: WriteAction): boolean =>
  a.kind === 'stash-rename' || a.kind === 'stash-file' || (a.kind === 'stash-push' && !!a.aside) || (a.kind === 'reset-merge' && !!a.keep)

/**
 * Run one of them (the same commands commandFor shows). Returns the command that failed, or the main
 * one. Whatever fails half way, the staged state and the list of stashes are put back first.
 */
export async function runStashSteps(root: string, a: WriteAction, exec: Exec, dir: string): Promise<GitResult> {
  if (a.kind === 'stash-file') {
    const show = await runGit(root, commandFor(a).pre![0], { raw: true })
    if (show.code !== 0) return show
    if (!show.raw?.length) return { ...show, code: 1, stderr: t('err.noFile') }
    const file = join(dir, 'stash.patch')
    await writeFile(file, show.raw)
    return exec(commandFor(a, undefined, file).args)
  }

  if (a.kind === 'stash-rename') {
    const { args, more = [] } = commandFor(a)
    const list = [...a.above, { hash: a.hash, message: a.message.trim() }]
    let last!: GitResult
    for (const [i, line] of [args, ...more].entries()) {
      last = await exec(line)
      if (last.code === 0) continue
      // Put back, from the bottom up, every stash that was taken off and is not back yet.
      const off = list.slice(0, Math.min(i, list.length)).reverse()
      for (const x of off.slice(Math.max(0, i - list.length))) await runGit(root, storeLine(x), { write: true, timeoutMs: 0 })
      return last
    }
    return last
  }

  if (a.kind === 'reset-merge') {
    const { pre = [], more = [] } = commandFor(a)
    // HEAD moved since (a terminal): this would pull the branch back. Stop; nothing was touched.
    const at = await runGit(root, ['rev-parse', '--verify', 'HEAD'], { quiet: true })
    if (at.stdout.trim() !== a.keep?.head) return { ...at, code: 1, stderr: t('undo.off.headMoved', { now: at.stdout.slice(0, 7) }) }
    // Nobody sees this commit, so it needs no name of the user's (there may be none).
    const who = { NAME: 'stash', EMAIL: 'stash@localhost' }
    const env = Object.fromEntries(Object.entries(who).flatMap(([k, v]) => [[`GIT_AUTHOR_${k}`, v], [`GIT_COMMITTER_${k}`, v]]))
    const made = await runGit(root, pre[0], { write: true, env })
    if (made.code !== 0) return made
    const r = await exec(['reset', '--merge', made.stdout.trim()])
    if (r.code !== 0) return r
    const b = await exec(more[0])
    return b.code === 0 ? r : b
  }

  // Some files while others are staged: git would stash those too (and they collide when it is popped
  // later), so the staged state is put away as a tree and comes back without the stashed files.
  const { pre = [], args, more = [] } = commandFor(a)
  const tree = await exec(pre[0])
  if (tree.code !== 0) return tree
  const back = () => exec(['read-tree', tree.stdout.trim()])
  const clear = await exec(pre[1])
  if (clear.code !== 0) {
    await back()
    return clear
  }
  const r = await exec(args)
  const b = await back()
  if (r.code !== 0 || b.code !== 0) return r.code !== 0 ? r : b
  const rest = await exec(more[1])
  return rest.code === 0 ? r : rest
}
