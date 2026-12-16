// The window's first paint (M5): before the page and its theme load, BrowserWindow paints
// `backgroundColor`. The window remembers the last bg colour of each theme it showed
// (settings.windowBg), so a restart doesn't flash a different colour first.
import type { Settings } from './types'

/** 「맥 설정 따라」 ids — the same as theme/index.ts DARK_THEME_ID · LIGHT_THEME_ID (test/windowBg.test.ts). */
export const FOLLOW_DARK = 'v3-01-midnight'
export const FOLLOW_LIGHT = 'v3-03-marshmallow'
/** Before any theme was ever shown: 밤 · 낮 bg (the theme files hold the real values). */
const FALLBACK = { dark: '#14131c', light: '#fdf8fc' }

const HEX = /^#[0-9a-f]{6}$/i

export function firstPaintBg(s: Pick<Settings, 'theme' | 'themeFollowSystem' | 'windowBg'>, systemDark: boolean): string {
  const id = s.themeFollowSystem ? (systemDark ? FOLLOW_DARK : FOLLOW_LIGHT) : s.theme
  const saved = s.windowBg?.[id]
  if (saved && HEX.test(saved)) return saved
  const light = s.themeFollowSystem ? !systemDark : s.theme === FOLLOW_LIGHT
  return light ? FALLBACK.light : FALLBACK.dark
}

/** The patch to save when a theme is on screen, or null when nothing changes. */
export function rememberBg(cur: Settings['windowBg'], id: string, bg: string): Settings['windowBg'] | null {
  if (!HEX.test(bg) || cur?.[id] === bg) return null
  return { ...(cur ?? {}), [id]: bg }
}
