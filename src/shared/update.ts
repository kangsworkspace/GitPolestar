// 자동 업데이트: what the window may show. The main process drives it (main/update.ts); this is the pure part.

/** off = this copy cannot update itself (development run · ad-hoc signature): nothing about updates is shown. */
export type UpdateState =
  | { phase: 'off' }
  /** `last`: how a check the user asked for ended. An automatic one says nothing. */
  | { phase: 'idle'; last?: 'latest' | 'failed' }
  | { phase: 'checking'; manual: boolean }
  | { phase: 'downloading'; version: string; manual: boolean }
  /** Downloaded, and macOS accepted its signature: a restart installs it */
  | { phase: 'ready'; version: string }

export type UpdateEvent =
  | { type: 'check'; manual: boolean }
  | { type: 'none' }
  | { type: 'available'; version: string }
  | { type: 'canceled' }
  /** Squirrel.Mac holds the new app and its signature matches this one's */
  | { type: 'staged' }
  | { type: 'failed' }

export function nextUpdate(s: UpdateState, e: UpdateEvent): UpdateState {
  // A ready update stays ready: a late error does not take the button away.
  if (s.phase === 'off' || s.phase === 'ready') return s
  const busy = s.phase === 'checking' || s.phase === 'downloading'
  switch (e.type) {
    case 'check':
      if (!busy) return { phase: 'checking', manual: e.manual }
      return e.manual && !s.manual ? { ...s, manual: true } : s
    case 'available':
      return busy ? { phase: 'downloading', version: e.version, manual: s.manual } : s
    case 'staged':
      return s.phase === 'downloading' ? { phase: 'ready', version: s.version } : s
    case 'none':
      return s.phase === 'checking' ? { phase: 'idle', ...(s.manual && { last: 'latest' as const }) } : s
    case 'failed':
      return busy ? { phase: 'idle', ...(s.manual && { last: 'failed' as const }) } : s
    case 'canceled':
      return busy ? { phase: 'idle' } : s
  }
}
