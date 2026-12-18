// 밤 · 낮 are one design in two sets of colours (결정 2026-12-16). Here: the values and the code that could
// split them again. test/e2e-one-design.test.ts measures the real screens.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveLook, THEMES, toCssVars } from '../src/renderer/src/theme'

const ROOT = join(__dirname, '..', 'src', 'renderer', 'src')
const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i
const [first, ...rest] = THEMES

describe('한 모양, 두 색', () => {
  it('the themes differ in nothing but colours', () => {
    expect(rest.length).toBeGreaterThan(0)
    for (const t of rest) {
      const { id: _a, mode: _b, c: _c, L: _d, look: _e, ...shape } = t
      const { id: _f, mode: _g, c: _h, L: _i, look: _j, ...ref } = first
      expect(shape).toEqual(ref)
      const { cat: _k, scene: _l, pole: _q, dotBg: _m, ...look } = resolveLook(t)
      const { cat: _n, scene: _o, pole: _r, dotBg: _p, ...refLook } = resolveLook(first)
      expect(look).toEqual(refLook)
      expect(t.L).toHaveLength(first.L.length) // else a branch would take another place in the colours
    }
  })

  it('every CSS variable that is not a colour has one value', () => {
    const ref = toCssVars(first)
    for (const t of rest) {
      const v = toCssVars(t)
      const other = Object.keys(ref).filter((k) => v[k] !== ref[k] && !(COLOUR.test(v[k]) && COLOUR.test(ref[k])))
      expect([t.id, other]).toEqual([t.id, []])
    }
  })

  it('a theme file holds colours only', () => {
    for (const f of readdirSync(join(ROOT, 'theme/themes'))) {
      const s = readFileSync(join(ROOT, 'theme/themes', f), 'utf8')
      expect([f, s.match(/^import .*$/gm)]).toEqual([f, ["import { paint } from '../design'"]])
      const top = [...s.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1])
      expect([f, top.filter((k) => !['id', 'mode', 'c', 'L', 'cat', 'scene', 'pole'].includes(k))]).toEqual([f, []])
    }
  })

  it('no style sheet asks which theme it is', () => {
    const css = (d: string): string[] =>
      readdirSync(d).flatMap((f) => {
        const p = join(d, f)
        return statSync(p).isDirectory() ? css(p) : f.endsWith('.css') ? [p] : []
      })
    for (const f of css(ROOT)) {
      const s = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      expect([relative(ROOT, f), s.match(/data-(theme|mode)\b|prefers-color-scheme|light-dark\(/)?.[0] ?? null]).toEqual([relative(ROOT, f), null])
    }
  })

  it('the toolbar is the stacked one: icon over word over git\'s own word', () => {
    for (const t of THEMES) expect([t.id, resolveLook(t).tool]).toEqual([t.id, 'stacked'])
  })
})
