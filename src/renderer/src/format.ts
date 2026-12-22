import { getLang, t } from '@shared/i18n'
import type { BranchRef, Ref, RefList, StatusFile } from '@shared/types'

const pad = (n: number) => String(n).padStart(2, '0')

/** 「오늘 13:08」 · 「어제」 · 「12월 2일」 · 「2025.3.4」 (other years stay short for the date column) */
export function shortDate(unix: number, now = new Date()): string {
  if (!unix) return ''
  const d = new Date(unix * 1000)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86_400_000)
  if (diff === 0) return t('date.today', { time: `${pad(d.getHours())}:${pad(d.getMinutes())}` })
  if (diff === 1) return t('date.yesterday')
  if (d.getFullYear() === now.getFullYear()) return new Intl.DateTimeFormat(getLang(), { month: 'short', day: 'numeric' }).format(d)
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`
}

/** 「3주 전」, for things that are kept: today and yesterday as shortDate says them. */
export function ago(unix: number, now = new Date()): string {
  if (!unix) return ''
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())
  const days = (day(now) - day(new Date(unix * 1000))) / 86_400_000
  if (days < 2) return shortDate(unix, now)
  const [n, unit] = days < 7 ? [days, 'day' as const] : days < 30 ? [days / 7, 'week' as const] : days < 365 ? [days / 30, 'month' as const] : [days / 365, 'year' as const]
  return new Intl.RelativeTimeFormat(getLang()).format(-Math.floor(n), unit)
}

export function fullDate(unix: number): string {
  if (!unix) return ''
  const d = new Date(unix * 1000)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** `[ahead 1, behind 2]` → { ahead: 1, behind: 2 } */
export function parseTrack(track?: string): { ahead: number; behind: number; gone: boolean } {
  const t = track ?? ''
  return {
    ahead: Number(/ahead (\d+)/.exec(t)?.[1] ?? 0),
    behind: Number(/behind (\d+)/.exec(t)?.[1] ?? 0),
    gone: /gone/.test(t)
  }
}

export interface Chip {
  key: string
  kind: 'local' | 'remote' | 'tag' | 'head'
  name: string
  head: boolean
  /** Local branch whose upstream (or same-named remote) points at the same commit */
  synced: boolean
  ahead: number
  behind: number
  title: string
}

/**
 * Turn a commit's decorations into chips (v2): a local branch and its remote at the same commit
 * become one chip with a cloud mark; ahead/behind come from for-each-ref's upstream:track.
 */
export function chipsFor(refs: Ref[], list?: RefList): Chip[] {
  const byFull = new Map<string, BranchRef>()
  for (const r of list?.refs ?? []) byFull.set(r.full, r)
  const remotesHere = new Set(refs.filter((r) => r.kind === 'remote').map((r) => r.name))
  const absorbed = new Set<string>()
  const chips: Chip[] = []

  for (const r of refs) {
    if (r.kind !== 'local') continue
    const br = byFull.get(r.full)
    const up = br?.upstream
    const synced = !!up && remotesHere.has(up)
    if (synced) absorbed.add(up!)
    const tr = parseTrack(br?.track)
    chips.push({
      key: r.full,
      kind: 'local',
      name: r.name,
      head: !!r.isHead,
      synced,
      ahead: tr.ahead,
      behind: tr.behind,
      title: synced ? t('chip.synced', { name: r.name, up }) : up ? `${r.name} → ${up}` : r.name
    })
  }
  for (const r of refs) {
    if (r.kind === 'head') {
      chips.unshift({ key: 'HEAD', kind: 'head', name: 'HEAD', head: true, synced: false, ahead: 0, behind: 0, title: t('chip.detached') })
    } else if (r.kind === 'remote' && !absorbed.has(r.name)) {
      chips.push({ key: r.full, kind: 'remote', name: r.name, head: false, synced: false, ahead: 0, behind: 0, title: r.name })
    } else if (r.kind === 'tag') {
      chips.push({ key: r.full, kind: 'tag', name: r.name, head: false, synced: false, ahead: 0, behind: 0, title: t('chip.tag', { name: r.name }) })
    }
  }
  // HEAD branch first, then other locals, remotes, tags (stable within kinds).
  const rank = (c: Chip) => (c.head ? 0 : c.kind === 'local' ? 1 : c.kind === 'remote' ? 2 : 3)
  return chips.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c)
}

export function shortHash(h: string): string {
  return h.slice(0, 7)
}

export function firstLine(s: string): string {
  const i = s.indexOf('\n')
  return i < 0 ? s : s.slice(0, i)
}

const LETTERS = ['M', 'N', 'A', 'D', 'R', 'U']

/** 「바뀐 파일」 strip: how many files of each kind — every file once, N = not tracked yet. */
export function workLetters(files: StatusFile[]): [string, number][] {
  const n = new Map<string, number>()
  for (const f of files) {
    const l = f.kind === 'untracked' ? 'N' : f.kind === 'unmerged' ? 'U' : f.y !== '.' ? f.y : f.x
    n.set(l, (n.get(l) ?? 0) + 1)
  }
  const at = (l: string) => (LETTERS.indexOf(l) + LETTERS.length + 1) % (LETTERS.length + 1)
  return [...n].sort((a, b) => at(a[0]) - at(b[0]))
}
