// 창 틀 — 위 탭 막대 + 아래 얇은 상태 막대 (결정 2026-12-15) — the pure parts:
// tab order · cycling · overflow · closed-tab stack · zoom steps · accelerator labels.
// The window and the store call these; test/frame.test.ts checks them without Electron.

import { t } from './i18n'

/** The tab strip: repository roots in order. `null` = the 새 탭 screen (저장소 관리). */
export type TabKey = string | null

/** Move one tab to where another one is (drag to reorder). Unknown keys leave the order as it is. */
export function moveTab(order: string[], from: string, to: string): string[] {
  const i = order.indexOf(from)
  const j = order.indexOf(to)
  if (i < 0 || j < 0 || i === j) return order
  const next = order.slice()
  next.splice(i, 1)
  next.splice(j, 0, from)
  return next
}

/**
 * ⌘⇧[ / ⌘⇧]: the tab before / after. The 새 탭 screen counts as the last tab while it is showing.
 * Wraps around.
 */
export function cycleTab(order: string[], active: TabKey, dir: 1 | -1): TabKey {
  const keys: TabKey[] = active === null ? [...order, null] : order
  if (!keys.length) return active
  const i = keys.indexOf(active)
  if (i < 0) return keys[0]
  return keys[(i + dir + keys.length) % keys.length]
}

/** After closing `closed`: the neighbour that takes its place (right, else left), or the 새 탭 screen. */
export function afterClose(order: string[], closed: string, active: TabKey): TabKey {
  if (active !== closed) return active
  const i = order.indexOf(closed)
  const rest = order.filter((r) => r !== closed)
  if (!rest.length) return null
  return rest[Math.min(Math.max(i, 0), rest.length - 1)]
}

/** ⌘⇧T: closed tabs, newest first. A tab that is open again leaves the stack. */
export function pushClosed(stack: string[], root: string, cap = 20): string[] {
  return [root, ...stack.filter((r) => r !== root)].slice(0, cap)
}

/**
 * Tabs that don't fit go to the ⌄ list: from the end, but never the active one.
 * Returns the roots shown in the strip, in order.
 */
export function visibleTabs(order: string[], active: TabKey, hidden: number): string[] {
  if (hidden <= 0) return order
  const out = order.slice()
  let n = hidden
  for (let i = out.length - 1; i >= 0 && n > 0; i--) {
    if (out[i] === active) continue
    out.splice(i, 1)
    n--
  }
  return out
}

/** One more tab has to leave the strip? (asked after each render while it is too wide) */
export function nextHiddenTabs(n: number, overflowing: boolean, count: number): number {
  return overflowing && n < Math.max(0, count - 1) ? n + 1 : n
}

/** ⌘+ / ⌘- / ⌘0. Browser-like steps; the status bar shows the percent. */
export const ZOOM_STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5] as const

export function nextZoom(cur: number | undefined, dir: 1 | -1 | 0): number {
  const z = cur ?? 1
  if (dir === 0) return 1
  if (dir > 0) return ZOOM_STEPS.find((s) => s > z + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
  return [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001) ?? ZOOM_STEPS[0]
}

export const zoomPercent = (z: number | undefined) => `${Math.round((z ?? 1) * 100)}%`

/** Electron accelerator → the Mac's own glyphs, in the Mac's order (⌃⌥⇧⌘): 'Alt+CmdOrCtrl+F' → '⌥⌘F'. */
export function accelLabel(accel: string): string {
  const parts = accel.split('+')
  // 'CmdOrCtrl+Plus' / 'CmdOrCtrl+=' style: an empty part means the key itself was '+'.
  const keyRaw = accel.endsWith('++') ? '+' : parts[parts.length - 1]
  const mods = new Set(parts.slice(0, -1).map((m) => m.toLowerCase()))
  const KEYS: Record<string, string> = {
    plus: '+',
    up: '↑',
    down: '↓',
    left: '←',
    right: '→',
    enter: '↩',
    return: '↩',
    escape: 'Esc',
    esc: 'Esc',
    tab: '⇥',
    backspace: '⌫',
    delete: '⌦',
    space: 'Space'
  }
  const key = KEYS[keyRaw.toLowerCase()] ?? (keyRaw.length === 1 ? keyRaw.toUpperCase() : keyRaw)
  let out = ''
  if (mods.has('ctrl') || mods.has('control')) out += '⌃'
  if (mods.has('alt') || mods.has('option')) out += '⌥'
  if (mods.has('shift')) out += '⇧'
  if (mods.has('cmdorctrl') || mods.has('commandorcontrol') || mods.has('cmd') || mods.has('command')) out += '⌘'
  return out + key
}

/** One row of the 단축키 sheet — made from the menu bar (the menu is the source of truth). */
export interface ShortcutRow {
  menu: string
  label: string
  keys: string
}

interface MenuLike {
  /** Hidden 「tab n」 items are `tab-1` … `tab-9` */
  id?: string
  label?: string
  /** macOS's own items (Hide · Quit · Copy …) are left out: the sheet lists the app's keys */
  role?: string | null
  accelerator?: string | null
  visible?: boolean
  type?: string
  submenu?: { items: MenuLike[] } | MenuLike[] | null
}

/**
 * The menu bar → rows. Hidden items (탭 1…9) fold into one row 「탭 1–9 · ⌘1–⌘9」.
 * Items without an accelerator, and macOS's own role items, are left out.
 */
export function shortcutRows(menus: MenuLike[]): ShortcutRow[] {
  const rows: ShortcutRow[] = []
  const items = (m: MenuLike): MenuLike[] => (Array.isArray(m.submenu) ? m.submenu : (m.submenu?.items ?? []))
  for (const top of menus) {
    const menu = top.label ?? ''
    let hiddenTabs = 0
    const walk = (list: MenuLike[], prefix: string) => {
      for (const it of list) {
        if (it.type === 'separator') continue
        const sub = items(it)
        if (sub.length) {
          walk(sub, `${prefix}${it.label} › `)
          continue
        }
        if (!it.accelerator || it.role) continue
        if (it.visible === false) {
          if (/^tab-\d$/.test(it.id ?? '')) hiddenTabs++
          continue
        }
        rows.push({ menu, label: `${prefix}${it.label ?? ''}`, keys: accelLabel(it.accelerator) })
      }
    }
    walk(items(top), '')
    if (hiddenTabs) rows.push({ menu, label: t('shortcuts.tabs', { n: hiddenTabs }), keys: `⌘1–⌘${hiddenTabs}` })
  }
  return rows
}

/** The repository's PR state in the status bar. */
export function prStatus(gh: { kind: string } | undefined, count: number): { text: string; act: 'pr' | 'login' | 'none' } | null {
  if (!gh) return null
  if (gh.kind === 'ok') return { text: count ? `PR ${count}` : t('status.noPr'), act: 'pr' }
  if (gh.kind === 'login') return { text: t('account.login'), act: 'login' }
  if (gh.kind === 'missing') return { text: t('err.noGh'), act: 'login' }
  return null
}

/** A new repository: 「새로 만들기」 · 「git init」 on the band. The same words are shown before it runs. */
export const INIT_ARGS = ['init', '-b', 'main']

/** The folder name `git clone <url>` makes (「복제」 by URL). */
export function folderFromUrl(url: string): string | null {
  const u = url.trim().replace(/\/+$/, '')
  const m = /([^/:]+?)(?:\.git)?$/.exec(u)
  const name = m?.[1]
  return name && name !== '.' && name !== '..' ? name : null
}

/** A URL git can clone: https / ssh / git@host:path / file. */
export function looksCloneable(url: string): boolean {
  return /^(https?:\/\/|ssh:\/\/|git:\/\/|file:\/\/)\S+$|^[\w.-]+@[\w.-]+:\S+$/.test(url.trim())
}
