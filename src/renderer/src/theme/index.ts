import { maybe } from '@shared/i18n'
import type { Theme } from './types'

// Every file in ./themes is a theme the app offers. ./archive holds the rest (심해 · 유리 · v3 여섯 · 그 전 다섯):
// kept, never loaded (the glob below does not reach it). Moving a file back (and giving it a name in
// src/locales: theme.<id>.name · .note) = offering it again.
const modules = import.meta.glob<{ default: Theme }>('./themes/*.ts', { eager: true })

/**
 * Menu · settings order (결정 2026-12-13: 밤 · 낮 — 다크 · 라이트 둘).
 * 낮 keeps its old id (v3-03-marshmallow) so saved settings still match.
 */
export const THEME_ORDER = ['v3-01-midnight', 'v3-03-marshmallow']

const rank = (id: string) => {
  const i = THEME_ORDER.indexOf(id)
  return i < 0 ? THEME_ORDER.length : i
}

export const THEMES: Theme[] = Object.values(modules)
  .map((m) => m.default)
  .sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id))

export const DEFAULT_THEME_ID = 'v3-01-midnight'

/** 「맥 설정 따라」: 맥이 다크 모드면 밤, 라이트 모드면 낮. */
export const DARK_THEME_ID = 'v3-01-midnight'
export const LIGHT_THEME_ID = 'v3-03-marshmallow'

/** The 「맥 설정 따라」 choice in the 보기 › 테마 menu and the status bar picker (not a theme id). */
export const FOLLOW_SYSTEM = 'system'

/** Name · one line about it: `theme.<id>.name` · `theme.<id>.note` in src/locales. */
export const themeName = (id: string): string => maybe(`theme.${id}.name`) ?? id
export const themeNote = (id: string): string | undefined => maybe(`theme.${id}.note`)

export function getTheme(id: string | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME_ID) ?? THEMES[0]
}

/** A saved id the app no longer offers (moved to ./archive) becomes the default, 밤. */
export function resolveThemeId(id: string | undefined): string {
  return getTheme(id).id
}

/** The theme on screen: the saved one, or — when following the Mac — 밤 for dark mode and 낮 for light. */
export function effectiveThemeId(saved: string | undefined, followSystem: boolean | undefined, systemDark: boolean): string {
  if (followSystem) return systemDark ? DARK_THEME_ID : LIGHT_THEME_ID
  return resolveThemeId(saved)
}

export { toCssVars, applyTheme } from './css'
export { resolveLook } from './base'
export type { Theme } from './types'
