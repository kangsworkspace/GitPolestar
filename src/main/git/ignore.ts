// The top .gitignore gets one line (우클릭 › .gitignore에 넣기, 12-16).
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withIgnore } from '../../shared/ignore'
import { writeWorkFile } from './conflict'

export async function addIgnore(root: string, pattern: string): Promise<void> {
  const text = await readFile(join(root, '.gitignore'), 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return ''
    throw e
  })
  const next = withIgnore(text, pattern)
  if (next !== null) await writeWorkFile(root, '.gitignore', next)
}
