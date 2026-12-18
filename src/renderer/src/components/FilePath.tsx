import { pathParts } from '@shared/filePath'

/**
 * A path in a file row (결정 2026-12-19): the name is bright and bold and stays; the folders are dim, lose their end
 * first (`apps/api/s…/`), and leave when there is no room for them (styles.css .fl .fp — no measuring here).
 */
export function FilePath({ path, from }: { path: string; from?: string }) {
  const { lead, sep, name } = pathParts(path, from)
  return (
    <span className="pth fp">
      {lead && (
        <span className="pd">
          <span className="pdt">{lead}</span>
          {sep}
        </span>
      )}
      <b>{name}</b>
    </span>
  )
}
