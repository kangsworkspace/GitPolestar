// 메뉴 막대 점 (M5) — pure: which alert the menu bar shows.

export type Attention = 'conflict' | 'fail' | null

export function attentionOf(
  tabs: { root: string; band?: { k: string; result?: { failure?: { kind: string } } } }[],
  stopped: (root: string) => boolean
): Attention {
  if (tabs.some((t) => stopped(t.root))) return 'conflict'
  if (tabs.some((t) => t.band?.k === 'fail' && t.band.result?.failure?.kind !== 'canceled')) return 'fail'
  return null
}
