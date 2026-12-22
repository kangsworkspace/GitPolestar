// Guards the skin system: components may only use tokens, and every skin defines every token.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DARK_THEME_ID,
  DEFAULT_THEME_ID,
  effectiveThemeId,
  FOLLOW_SYSTEM,
  getTheme,
  LIGHT_THEME_ID,
  resolveLook,
  resolveThemeId,
  THEME_ORDER,
  themeName,
  THEMES,
  toCssVars
} from '../src/renderer/src/theme'
import { DEFAULT_SETTINGS } from '../src/shared/types'
import type { Theme } from '../src/renderer/src/theme/types'

// theme/archive: themes the app no longer offers (2026-12-11), kept and still checked so they stay usable. 심해 · 유리 were deleted 2026-12-13.
const ARCHIVE: Theme[] = Object.values(
  import.meta.glob<{ default: Theme }>('../src/renderer/src/theme/archive/*.ts', { eager: true })
).map((m) => m.default)
const ALL = [...THEMES, ...ARCHIVE]
const byId = (id: string) => ALL.find((t) => t.id === id)!

const ROOT = join(__dirname, '..', 'src', 'renderer', 'src')
const THEME_DIR = join(ROOT, 'theme')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return p === THEME_DIR ? [] : walk(p)
    return /\.(css|tsx?)$/.test(f) ? [p] : []
  })
}

const files = walk(ROOT)
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const RULES: [string, RegExp][] = [
  ['hex colour', /#[0-9a-fA-F]{3,8}\b/],
  ['rgb()/hsl() colour', /\b(rgba?|hsla?)\(/],
  ['px literal', /(?<![\w$}])\d+(\.\d+)?px\b/],
  ['named colour', /:\s*(white|black)\b/]
]

describe('no hard-coded colours or sizes outside src/renderer/src/theme', () => {
  it('scans some files', () => expect(files.length).toBeGreaterThan(5))
  for (const [name, re] of RULES) {
    it(name, () => {
      const hits: string[] = []
      for (const f of files) {
        strip(readFileSync(f, 'utf8'))
          .split('\n')
          .forEach((line, i) => {
            if (re.test(line)) hits.push(`${relative(ROOT, f)}:${i + 1}  ${line.trim()}`)
          })
      }
      expect(hits).toEqual([])
    })
  }

  it('every var(--x) used is defined by the skins (or locally: --c · a star speck of Dust.tsx · the turn of a new commit · the rows a file list keeps · the places of PopList.tsx)', () => {
    const defined = new Set([...Object.keys(toCssVars(THEMES[0])), '--c', '--col', '--dx', '--dy', '--i', '--late', '--line-c', '--nib', '--row', '--rows', '--s', '--size', '--step', '--x'])
    const missing = new Set<string>()
    for (const f of files) {
      for (const m of readFileSync(f, 'utf8').matchAll(/var\((--[\w-]+)/g)) {
        if (/^--l\d*$/.test(m[1])) continue // lane colours are generated --l0…--lN
        if (!defined.has(m[1])) missing.add(`${m[1]} (${relative(ROOT, f)})`)
      }
    }
    expect([...missing]).toEqual([])
  })
})

describe('themes the app offers (2026-12-13: 밤 · 낮 — 다크 · 라이트)', () => {
  it('are exactly two, in menu order: 밤 (dark) then 낮 (light)', () => {
    expect(THEMES.map((t) => t.id)).toEqual(['v3-01-midnight', 'v3-03-marshmallow'])
    expect(THEMES.map((t) => themeName(t.id))).toEqual(['밤', '낮'])
    expect(THEMES.map((t) => t.mode)).toEqual(['dark', 'light'])
    expect(THEME_ORDER).toEqual(THEMES.map((t) => t.id))
  })

  it('theme/themes holds exactly the offered files; 심해 · 유리 have no file anywhere', () => {
    expect(readdirSync(join(THEME_DIR, 'themes')).sort()).toEqual(THEME_ORDER.map((x) => `${x}.ts`).sort())
    const all = ['themes', 'archive'].flatMap((d) => readdirSync(join(THEME_DIR, d)))
    expect(all.filter((f) => /^v3-(06|10)-/.test(f))).toEqual([])
  })

  it('default is 밤', () => {
    expect(DEFAULT_THEME_ID).toBe('v3-01-midnight')
    expect(DEFAULT_SETTINGS.theme).toBe('v3-01-midnight')
    expect(DEFAULT_SETTINGS.themeFollowSystem).toBeFalsy()
    expect(getTheme(undefined).id).toBe('v3-01-midnight')
    expect(resolveThemeId(undefined)).toBe('v3-01-midnight')
  })

  it('a saved setting that points at an archived or deleted theme (심해 · 유리) falls back to 밤', () => {
    expect(ARCHIVE.map((t) => t.id).sort()).toEqual(
      [
        'a-dark',
        'b-light',
        'c-dense',
        'd-airy',
        'v1-ember',
        'v3-02-paper',
        'v3-04-contrast',
        'v3-05-ember',
        'v3-07-moss',
        'v3-08-ink',
        'v3-09-terminal'
      ].sort()
    )
    for (const t of ARCHIVE) expect([t.id, resolveThemeId(t.id)]).toEqual([t.id, 'v3-01-midnight'])
    expect(resolveThemeId('v3-06-abyss')).toBe('v3-01-midnight')
    expect(resolveThemeId('v3-10-glass')).toBe('v3-01-midnight')
    expect(resolveThemeId('no-such-theme')).toBe('v3-01-midnight')
    for (const t of THEMES) expect(resolveThemeId(t.id)).toBe(t.id)
  })

  it('「맥 설정 따라」: Mac dark = 밤, light = 낮; off = the saved theme', () => {
    expect([DARK_THEME_ID, LIGHT_THEME_ID]).toEqual(THEME_ORDER)
    expect(effectiveThemeId('v3-03-marshmallow', true, true)).toBe('v3-01-midnight')
    expect(effectiveThemeId('v3-01-midnight', true, false)).toBe('v3-03-marshmallow')
    expect(effectiveThemeId('v3-10-glass', true, false)).toBe('v3-03-marshmallow')
    expect(effectiveThemeId('v3-03-marshmallow', false, true)).toBe('v3-03-marshmallow')
    expect(effectiveThemeId('v3-01-midnight', undefined, false)).toBe('v3-01-midnight')
    expect(effectiveThemeId('v3-10-glass', false, false)).toBe('v3-01-midnight')
    // The menu choice is not a theme id, so it can never be saved as one.
    expect(THEMES.some((t) => t.id === FOLLOW_SYSTEM)).toBe(false)
  })

  it('심해 · 유리 are gone everywhere (offered and archive)', () => {
    expect(ALL.map((t) => t.id).filter((id) => id === 'v3-06-abyss' || id === 'v3-10-glass')).toEqual([])
    expect(ALL.some((t) => 'vibrancy' in resolveLook(t))).toBe(false)
  })

  it('have no old group left', () => {
    expect(THEMES.filter((t) => t.group)).toEqual([])
  })
})

describe('skins', () => {
  it('all define the same set of CSS variables (a skin cannot forget a token) — archive included', () => {
    const shape = (vars: Record<string, string>) => Object.keys(vars).filter((k) => !/^--l\d+$/.test(k)).sort()
    const ref = shape(toCssVars(THEMES[0]))
    for (const t of ALL) expect([t.id, shape(toCssVars(t))]).toEqual([t.id, ref])
  })

  it('have unique ids, at least one lane colour, sane graph numbers', () => {
    expect(new Set(ALL.map((t) => t.id)).size).toBe(ALL.length)
    for (const t of ALL) {
      expect(t.L.length).toBeGreaterThan(0)
      expect(t.g.rh).toBeGreaterThan(t.g.dot * 2 + t.g.headGap)
      expect(t.g.lane).toBeGreaterThan(t.g.dot)
    }
  })

  it('A and B keep the v2 token names and values', () => {
    const a = byId('a-dark')
    const b = byId('b-light')
    expect(Object.keys(a.c)).toEqual(Object.keys(b.c))
    expect(a.c.bg).toBe('#0f1013')
    expect(b.c.bg).toBe('#ffffff')
    expect(a.L).toHaveLength(8)
    expect(b.L).toHaveLength(8)
    expect(a.g).toMatchObject({ rh: 30, lane: 16, lw: 2, dot: 4.5, radius: 6, edge: 'round', dots: 'v2' })
  })
})

describe('look tokens (M2b)', () => {
  it('every skin resolves every look token (old skins pass on defaults)', () => {
    for (const t of ALL) {
      const l = resolveLook(t)
      expect(Object.values(l.cat).every((v) => typeof v === 'string' && v.length > 0)).toBe(true)
      expect(['tint', 'outline', 'solid', 'bracket', 'dot']).toContain(l.chip)
      expect(['inline', 'stacked', 'icon', 'text', 'segment']).toContain(l.tool)
      expect(l.prompt.length).toBeGreaterThan(0)
    }
  })

  it('hollow dots are painted opaque, so lines never show through', () => {
    for (const t of ALL) expect([t.id, /rgba|hsla|transparent/.test(resolveLook(t).dotBg)]).toEqual([t.id, false])
  })

  it('the six v3 skins in theme/archive carry their looks', () => {
    const look = (id: string) => resolveLook(byId(id))
    expect(look('v3-02-paper')).toMatchObject({ chip: 'outline', fx: ['paper'] })
    expect(look('v3-02-paper').display).toMatch(/Myungjo|serif/)
    expect(look('v3-04-contrast')).toMatchObject({ chip: 'solid', fx: ['focus'] })
    expect(look('v3-05-ember')).toMatchObject({ layout: 'cards', fx: ['warm'] })
    expect(look('v3-07-moss')).toMatchObject({ tool: 'segment' })
    expect(look('v3-08-ink')).toMatchObject({ chip: 'outline', tool: 'icon' })
    expect(look('v3-09-terminal')).toMatchObject({ chip: 'bracket', tool: 'text', prompt: '$' })
  })
})

describe('brand assets (별자리, scripts/brand-assets.mjs) and the archived cat', () => {
  const ASSETS = join(ROOT, 'assets')
  const BRAND = ['empty', 'busy', 'busy-sm', 'success', 'success-sm', 'conflict', 'conflict-sm', 'mark'].map((k) => `brand/${k}.svg`)
  const CAT = ['empty', 'busy', 'success', 'conflict', 'mark-b'].map((k) => `archive/cat/${k}.svg`)
  it('scenes and the mark take colour only from tokens (no fallbacks left)', () => {
    for (const f of [...BRAND, ...CAT]) {
      const s = readFileSync(join(ASSETS, f), 'utf8')
      expect([f, s.match(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(|\d+(\.\d+)?px\b/)?.[0] ?? null]).toEqual([f, null])
    }
  })
  it('every var(--…) the scenes and the mark use is defined by the skins (stars: --sc-*)', () => {
    const defined = new Set(Object.keys(toCssVars(THEMES[0])))
    for (const f of [...BRAND, ...CAT]) {
      const s = readFileSync(join(ASSETS, f), 'utf8')
      for (const m of s.matchAll(/var\((--[\w-]+)\)/g)) expect([f, m[1], defined.has(m[1])]).toEqual([f, m[1], true])
    }
  })
  it('scene gradient ids all start with sc- (Scene makes them unique per copy)', () => {
    for (const f of BRAND) {
      const s = readFileSync(join(ASSETS, f), 'utf8')
      for (const m of s.matchAll(/id="([^"]+)"/g)) expect([f, m[1].startsWith('sc-')]).toEqual([f, true])
    }
  })
  it('stars are not the theme warn colour on light skins (they looked brown)', () => {
    for (const t of THEMES) {
      const l = resolveLook(t)
      if (t.mode === 'light') expect([t.id, l.scene.star === t.c.warn]).toEqual([t.id, false])
      expect(l.marks).toEqual({ head: 'polestar', tag: 'star' })
      // 북극성 (결정 2026-12-19): blue with a white centre, its own colours — not a lane; the accent is its blue
      expect([t.id, Object.keys(l.pole).sort()]).toEqual([t.id, ['band', 'bandI', 'core', 'halo', 'halo2', 'mid', 'ray', 'rim', 'tip']])
      // what is written on the 바뀐 파일 띠 reads: 4.5:1 or more
      const lum = (h: string): number => {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const [hi, lo] = [lum(l.pole.band), lum(l.pole.bandI)].sort((a, b) => b - a)
      expect([t.id, (hi + 0.05) / (lo + 0.05) >= 4.5]).toEqual([t.id, true])
      expect([t.id, t.L.includes(l.pole.tip) || t.L.includes(l.pole.mid) || t.L.includes(t.c.acc)]).toEqual([t.id, false])
      // the label of HEAD · the Push count · the main button are the same blue as the strip, and read as well
      expect([t.id, t.c.acc, t.c.accI]).toEqual([t.id, l.pole.band, l.pole.bandI])
    }
  })
  it('the app no longer loads the cat', () => {
    for (const f of files) expect([relative(ROOT, f), /from '[^']*assets\/(cats|archive)\//.test(readFileSync(f, 'utf8'))]).toEqual([relative(ROOT, f), false])
  })
})
