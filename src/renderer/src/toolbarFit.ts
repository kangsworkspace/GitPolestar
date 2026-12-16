// 툴바 넘침 (M5). When the window is narrow, buttons move into 「…」 (a native menu) instead of being
// cut off at the right edge. The ones used most stay: Undo · Fetch · Pull · Push never move.
// The order below is the order they leave in (first = least used).

export type ToolSlot = 'branch' | 'stash' | 'pop' | 'pr' | 'reload' | 'terminal'

export const DROP_ORDER: ToolSlot[] = ['reload', 'pr', 'terminal', 'pop', 'stash', 'branch']

/** The buttons in 「…」 when `n` had to leave. */
export function hiddenSlots(n: number): Set<ToolSlot> {
  return new Set(DROP_ORDER.slice(0, Math.max(0, Math.min(n, DROP_ORDER.length))))
}

/** One more has to leave? (the layout effect asks after each render while the row is too wide) */
export function nextHidden(n: number, overflowing: boolean): number {
  return overflowing && n < DROP_ORDER.length ? n + 1 : n
}

export interface MoreEntry {
  slot: ToolSlot
  label: string
  /** Electron accelerator, shown on the item */
  accel?: string
  enabled: boolean
}

/** The 「…」 menu: hidden buttons in toolbar order, with their shortcut. */
export function moreItems(hidden: Set<ToolSlot>, all: MoreEntry[]): MoreEntry[] {
  return all.filter((e) => hidden.has(e.slot))
}
