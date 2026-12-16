// 왼쪽 영역 줄이기 (결정 2026-12-16): dragged narrower than it can be read, the sidebar folds to a bar
// of icons and numbers. Its width is kept, so opening it again brings back the same pane.

// Pane limits are structure, not theme.
export const SIDEBAR = { min: 160, max: 420 }
/** Width of the folded bar */
export const RAIL = 48
/** Narrower than this while dragging = fold (between here and SIDEBAR.min it just stops) */
const FOLD_AT = 110

/** Where the drag is → what to keep. `was` = the open width when the drag began. */
export function dragSidebar(x: number, was: number): { rail: boolean; sidebar: number } {
  if (x < FOLD_AT) return { rail: true, sidebar: was }
  return { rail: false, sidebar: Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, x)) }
}
