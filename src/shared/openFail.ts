import type { OpenFailCode } from './types'

/** `git rev-parse --show-toplevel` failed: is this simply not a repository, or something else (ownership …)? */
export function openFailCode(stderr: string): OpenFailCode {
  return /not a git repository/i.test(stderr) ? 'not-repo' : 'git'
}
