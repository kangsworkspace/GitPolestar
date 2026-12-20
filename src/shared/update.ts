// 업데이트: what the window may show. The main process drives it (main/update.ts); this is the pure part.
// Nothing is downloaded until the user presses the button, unless 설정 › 자동 업데이트 is on.

/** How far a download is. `total` 0 = not known yet. */
export type UpdateProgress = { percent: number; transferred: number; total: number }

/** off = this copy cannot update itself (development run · ad-hoc signature): nothing about updates is shown. */
export type UpdateState =
  | { phase: 'off' }
  /** `last`: how a check the user asked for ended. An automatic one says nothing. */
  | { phase: 'idle'; last?: 'latest' | 'failed' }
  | { phase: 'checking'; manual: boolean }
  /** A new version exists and nothing of it is here: 「새 버전 · 업데이트」. `last`: the download that was tried failed. */
  | { phase: 'available'; version: string; last?: 'failed' }
  /** `manual`: the user pressed the button (turning 자동 업데이트 off does not stop it). */
  | ({ phase: 'downloading'; version: string; manual: boolean } & UpdateProgress)
  /** Downloaded, and macOS accepted its signature: a restart installs it */
  | { phase: 'ready'; version: string }

export type UpdateEvent =
  | { type: 'check'; manual: boolean }
  | { type: 'none' }
  /** `download`: the engine goes on to download it by itself (자동 업데이트 was on when it looked) */
  | { type: 'available'; version: string; download: boolean }
  /** The user pressed 「업데이트」 */
  | { type: 'download' }
  | ({ type: 'progress' } & UpdateProgress)
  | { type: 'canceled' }
  /** Squirrel.Mac holds the new app and its signature matches this one's */
  | { type: 'staged' }
  | { type: 'failed' }

const START: UpdateProgress = { percent: 0, transferred: 0, total: 0 }

export function nextUpdate(s: UpdateState, e: UpdateEvent): UpdateState {
  // A ready update stays ready: a late error does not take the button away.
  if (s.phase === 'off' || s.phase === 'ready') return s
  switch (e.type) {
    case 'check':
      if (s.phase === 'idle') return { phase: 'checking', manual: e.manual }
      // Looking again while the button is up changes nothing to see.
      return s.phase === 'checking' && e.manual && !s.manual ? { ...s, manual: true } : s
    case 'available':
      if (s.phase === 'downloading') return s
      return e.download ? { phase: 'downloading', version: e.version, manual: false, ...START } : { phase: 'available', version: e.version }
    case 'download':
      return s.phase === 'available' ? { phase: 'downloading', version: s.version, manual: true, ...START } : s
    case 'progress': {
      if (s.phase !== 'downloading') return s
      const percent = Math.max(0, Math.min(100, Number.isFinite(e.percent) ? e.percent : 0))
      return { ...s, percent, transferred: e.transferred, total: e.total }
    }
    case 'staged':
      return s.phase === 'downloading' ? { phase: 'ready', version: s.version } : s
    case 'none':
      return s.phase === 'checking' ? { phase: 'idle', ...(s.manual && { last: 'latest' as const }) } : s
    case 'failed':
      if (s.phase === 'checking') return { phase: 'idle', ...(s.manual && { last: 'failed' as const }) }
      // The version is still there to take: back to the button, and 설정 says it failed.
      return s.phase === 'downloading' ? { phase: 'available', version: s.version, last: 'failed' } : s
    case 'canceled':
      if (s.phase === 'checking') return { phase: 'idle' }
      return s.phase === 'downloading' ? { phase: 'available', version: s.version } : s
  }
}

/** 「42% · 49 / 112 MB」; only the percent until the size is known. */
export function progressText(p: UpdateProgress): string {
  const mb = (n: number): string => (n / 1_000_000).toFixed(0)
  const pct = `${Math.round(p.percent)}%`
  return p.total > 0 ? `${pct} · ${mb(p.transferred)} / ${mb(p.total)} MB` : pct
}
