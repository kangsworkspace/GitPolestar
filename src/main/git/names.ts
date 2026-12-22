// A branch and a tag may have the same name. git then takes the tag (merge · rebase · a new branch) or refuses
// (push), so those writes name the branch in full.
import type { WriteAction } from '../../shared/commands'
import { runGit } from './runGit'

const branchOf = (a: WriteAction): string | undefined =>
  a.kind === 'push' || a.kind === 'push-force' || a.kind === 'push-delete' ? a.branch
    : a.kind === 'merge' ? a.name
      : a.kind === 'rebase' ? a.onto
        : a.kind === 'branch-create' ? a.start
          : undefined

export async function exactName(root: string, a: WriteAction): Promise<WriteAction> {
  const name = branchOf(a)
  if (!name || name.startsWith('refs/')) return a
  // Deleting on a remote: this side may have the tag alone.
  const wanted = a.kind === 'push-delete' ? [`refs/tags/${name}`] : [`refs/tags/${name}`, `refs/heads/${name}`]
  const found = await Promise.all(wanted.map((r) => runGit(root, ['show-ref', '--verify', '--quiet', r], { quiet: true })))
  return found.every((r) => r.code === 0) ? ({ ...a, exact: true } as WriteAction) : a
}
