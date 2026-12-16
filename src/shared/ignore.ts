// 「.gitignore에 넣기」 (우클릭, 12-16): the line for one file, every file with its ending, or its folder.
// Pure: the menu shows the same line the main process writes.

/** Characters that mean something in a .gitignore line are taken literally. */
const literal = (s: string) => s.replace(/[\\*?[\]]/g, '\\$&').replace(/ $/, '\\ ')

export interface IgnoreChoice {
  kind: 'file' | 'ext' | 'folder'
  /** The line in the top .gitignore */
  pattern: string
}

/** What the menu offers for a path: the file · `*.log` · `/logs/`. */
export function ignoreChoices(path: string): IgnoreChoice[] {
  const cut = path.lastIndexOf('/')
  const name = path.slice(cut + 1)
  const dot = name.lastIndexOf('.')
  return [
    { kind: 'file', pattern: `/${literal(path)}` },
    ...(dot > 0 && dot < name.length - 1 ? [{ kind: 'ext' as const, pattern: `*${literal(name.slice(dot))}` }] : []),
    ...(cut > 0 ? [{ kind: 'folder' as const, pattern: `/${literal(path.slice(0, cut))}/` }] : [])
  ]
}

/** The file with the line at its end, or null when it is already there. Keeps the file's own line ends. */
export function withIgnore(text: string, pattern: string): string | null {
  if (text.split(/\r?\n/).includes(pattern)) return null
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  return `${text}${text && !text.endsWith('\n') ? eol : ''}${pattern}${eol}`
}
