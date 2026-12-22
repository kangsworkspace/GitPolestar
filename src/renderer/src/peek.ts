// 커서 미리보기 (12-22): what is inside a stash, for the card that comes beside its row (components/Tip.tsx).
import type { DiffLine, FileDiff } from '@shared/diff'
import type { ChangedFile } from '@shared/types'

/** Which stash a card shows */
export interface PeekOf {
  root: string
  hash: string
}

export interface Peek {
  /** The first ones; the file the lines are from is on top */
  files: ChangedFile[]
  /** How many more there are */
  more: number
  lines: DiffLine[]
}

const MAX_FILES = 5
const MAX_LINES = 6

/** The first lines that were really changed, empty ones left out. */
export function peekLines(file: FileDiff | null, max = MAX_LINES): DiffLine[] {
  return (file?.hunks ?? []).flatMap((h) => h.lines).filter((l) => l.t !== ' ' && l.text.trim()).slice(0, max)
}

/** The file worth showing lines of first, the others as git lists them. */
export function peekFiles(files: ChangedFile[], max = MAX_FILES): { files: ChangedFile[]; more: number; from?: ChangedFile } {
  const from = files.find((f) => !f.binary && (f.adds ?? 0) + (f.dels ?? 0) > 0)
  const all = from ? [from, ...files.filter((f) => f !== from)] : files
  return { files: all.slice(0, max), more: Math.max(0, all.length - max), from }
}

/** A stash never changes: read once. */
const kept = new Map<string, Peek>()

export async function readPeek({ root, hash }: PeekOf): Promise<Peek | null> {
  const was = kept.get(hash)
  if (was) return was
  const c = await window.tail.show(root, hash, true)
  if (!c.ok) return null
  const { files, more, from } = peekFiles(c.value.files)
  const d = from && (await window.tail.diff(root, { kind: 'commit', hash, path: from.path, from: from.from, at: from.at }, true))
  const peek = { files, more, lines: d?.ok ? peekLines(d.value.file) : [] }
  kept.set(hash, peek)
  return peek
}
