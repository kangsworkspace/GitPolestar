// The menu bar (Tray) menu (M5) as plain data — main/tray.ts turns it into an Electron menu,
// test/tray.test.ts checks it. 최근 저장소 · Fetch · 앱 열기.

import { shortHome } from './home'
import { t } from './i18n'

export interface TrayState {
  recent: string[]
  /** Repositories open in tabs (Fetch fetches these) */
  open: string[]
  /** A write is running in some repository */
  busy: boolean
  /** Stopped on conflicts / a failure band / auto-fetch stopped */
  alert: 'conflict' | 'fail' | null
  home?: string
}

export type TrayItem =
  | { id: string; label: string; enabled?: boolean; tip?: string; action: { type: 'open-path'; path: string } | { type: 'fetch-all' } | { type: 'show' } | { type: 'quit' } }
  | { separator: true }

export const TRAY_RECENT = 5

const base = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

export function trayItems(s: TrayState, appName: string): TrayItem[] {
  const items: TrayItem[] = []
  if (s.alert) items.push({ id: 'alert', label: s.alert === 'conflict' ? t('tray.conflict') : t('tray.fail'), enabled: true, action: { type: 'show' } }, { separator: true })
  const recent = s.recent.slice(0, TRAY_RECENT)
  for (const p of recent) items.push({ id: `recent:${p}`, label: base(p), tip: shortHome(p, s.home), action: { type: 'open-path', path: p } })
  if (recent.length) items.push({ separator: true })
  items.push({
    id: 'fetch',
    label: s.open.length > 1 ? t('tray.fetchN', { n: s.open.length }) : t('tray.fetch'),
    enabled: s.open.length > 0 && !s.busy,
    action: { type: 'fetch-all' }
  })
  items.push({ separator: true })
  items.push({ id: 'show', label: t('tray.open', { app: appName }), action: { type: 'show' } })
  items.push({ id: 'quit', label: t('tray.quit'), action: { type: 'quit' } })
  return items
}
