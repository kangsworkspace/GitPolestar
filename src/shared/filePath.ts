// A changed file's path, in the three pieces a file row draws (components/FilePath.tsx):
// the folders (they give way first when the row is narrow), what joins them to the name, and the name.

export interface PathParts {
  /** Folders without the last slash; with a rename, the old path and the arrow come first */
  lead: string
  /** '/' after folders, a space after the arrow of a rename without folders, else '' */
  sep: string
  /** The last piece: never dropped */
  name: string
}

export function pathParts(path: string, from?: string): PathParts {
  const cut = path.lastIndexOf('/')
  const dir = cut < 0 ? '' : path.slice(0, cut)
  const name = path.slice(cut + 1)
  if (!from) return { lead: dir, sep: dir ? '/' : '', name }
  return dir ? { lead: `${from} → ${dir}`, sep: '/', name } : { lead: `${from} →`, sep: ' ', name }
}
