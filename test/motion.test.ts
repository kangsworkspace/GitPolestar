// M4c 별자리 움직임: one drawing per motion, colours from tokens only, every motion stops when
// motion is reduced (설정 › 움직임 or the Mac's 「동작 줄이기」), and which write plays which motion.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MOTION_KINDS, motionFor, motionMode, motions } from '../src/shared/motion'
import { THEMES, toCssVars } from '../src/renderer/src/theme'
import { DEFAULT_SETTINGS } from '../src/shared/types'
import { dotPrims } from '../src/renderer/src/graph/render'

const SRC = join(__dirname, '..', 'src', 'renderer', 'src')
const FX = join(SRC, 'assets', 'brand', 'fx')
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '')

describe('the motion list and its drawings (scripts/brand-assets.mjs)', () => {
  it('has the eighteen motions of the brief and the two of the toolbar (PR · 새로고침, 12-21), each about a second', () => {
    expect(MOTION_KINDS).toEqual(['commit', 'branch', 'merge', 'rebase', 'cherry', 'revert', 'reset', 'push', 'fetch', 'pull', 'stash', 'pop', 'tag', 'delete', 'undo', 'approach', 'clash', 'resolve', 'pr', 'reload'])
    for (const m of motions()) expect([m.kind, m.sec >= 0.8 && m.sec <= 1.3, m.words.length > 0, m.git.length > 0]).toEqual([m.kind, true, true, true])
  })

  it('one generated drawing per motion, and no other', () => {
    expect(readdirSync(FX).map((f) => f.replace(/\.svg$/, '')).sort()).toEqual([...MOTION_KINDS].sort())
  })

  it('drawings take colour only from scene tokens; gradient ids start with sc- (made unique per copy)', () => {
    const defined = new Set(Object.keys(toCssVars(THEMES[0])))
    for (const k of MOTION_KINDS) {
      const s = readFileSync(join(FX, `${k}.svg`), 'utf8')
      expect([k, s.match(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(|\d+(\.\d+)?px\b/)?.[0] ?? null]).toEqual([k, null])
      for (const m of s.matchAll(/var\((--[\w-]+)\)/g)) expect([k, m[1], defined.has(m[1])]).toEqual([k, m[1], true])
      for (const m of s.matchAll(/id="([^"]+)"/g)) expect([k, m[1].startsWith('sc-')]).toEqual([k, true])
      expect(s).toContain(`class="fx fx-${k}"`)
    }
  })

  it('실행 취소 is told by stars alone; 올리기 has a place in the sky the star comes to (결정 12-22)', () => {
    const [undo, push, css] = [join(FX, 'undo.svg'), join(FX, 'push.svg'), join(SRC, 'motion.css')].map((p) => readFileSync(p, 'utf8'))
    // The sky turns back about the polestar: every star runs back along its own trail, no arrow.
    const stars = undo.match(/<g class="b">(.*?)<\/g>/)?.[1].match(/<path/g)?.length
    expect([undo.includes('class="r"'), stars, undo.match(/class="a"/g)?.length]).toEqual([false, 4, 4])
    expect(css).toMatch(/\.fx-undo \.b \{[^}]*transform-origin: calc\(var\(--bw\) \* 32\) calc\(var\(--bw\) \* 25\)/)
    // The way in the drawing (its trail) and the way of the star are one, and it ends in the empty place.
    const way = push.match(/class="a"[^>]* d="(M[^"]+)"/)?.[1]
    expect(css).toContain(`offset-path: path("${way}")`)
    expect(push).toMatch(/class="g" d="M48 4Q/)
    expect(way).toMatch(/48 10$/)
  })

  it('motion.css moves every drawing that has a story (a rule per kind)', () => {
    const css = strip(readFileSync(join(SRC, 'motion.css'), 'utf8'))
    for (const k of MOTION_KINDS) expect([k, new RegExp(`\\.fx-${k}\\b[^{]*\\{[^}]*animation`).test(css)]).toEqual([k, true])
  })
})

describe('「움직임 줄이기」: nothing moves unless html[data-motion="on"]', () => {
  for (const f of ['motion.css', 'pop.css', 'styles.css', 'conflict.css', 'rebase.css']) {
    it(`${f}: every animation rule is under html[data-motion='on']`, () => {
      const css = strip(readFileSync(join(SRC, f), 'utf8')).replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '')
      const bad: string[] = []
      for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        if (!/(^|[;\s])animation(-name)?\s*:/.test(m[2]) || /animation(-name)?\s*:\s*none/.test(m[2])) continue
        for (const sel of m[1].split(',')) if (!sel.includes("html[data-motion='on']")) bad.push(sel.trim())
      }
      expect(bad).toEqual([])
      expect(css).not.toMatch(/prefers-reduced-motion/)
    })
  }

  it('the setting wins; unset follows the Mac', () => {
    expect(motionMode(undefined, false)).toBe('on')
    expect(motionMode(undefined, true)).toBe('reduce')
    expect(motionMode('on', true)).toBe('on')
    expect(motionMode('reduce', false)).toBe('reduce')
    expect(DEFAULT_SETTINGS.motion).toBeUndefined()
  })

  it('settings sheet has a 움직임 section (sections)', () => {
    const s = readFileSync(join(SRC, 'components', 'Settings.tsx'), 'utf8')
    expect(s).toMatch(/\{ id: 'motion', name: t\('settings.motion'\)/)
  })

  it('the star on its way, its trail and the star that would be are the polestar\'s blue, not the accent', () => {
    const css = readFileSync(join(SRC, 'motion.css'), 'utf8')
    for (const sel of ['.flight .trail path', '.flight .fly', '.gcell .soonstar']) {
      const body = css.match(new RegExp(`^${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`, 'm'))?.[1] ?? ''
      expect([sel, /var\(--pole-mid\)/.test(body), /var\(--acc/.test(body)]).toEqual([sel, true, false])
    }
  })

  it('HEAD (북극성) carries the classes the motion hangs on', () => {
    const g = { dot: 4, headGap: 3, lw: 2, dots: 'v2' } as never
    const p = dotPrims(10, 10, { merge: false, head: true, wip: false }, 'var(--l0)', g, { head: 'polestar', tag: 'star' })
    expect(p.map((d) => ('cls' in d ? d.cls : undefined))).toEqual(['pole-glow', 'pole-ray', 'pole'])
  })
})

describe('which write plays which motion', () => {
  it('maps the brief', () => {
    expect(motionFor({ kind: 'commit', message: 'x', amend: false })).toBe('commit')
    expect(motionFor({ kind: 'branch-create', name: 'x' })).toBe('branch')
    expect(motionFor({ kind: 'merge', name: 'main' })).toBe('merge')
    expect(motionFor({ kind: 'rebase', onto: 'main' })).toBe('rebase')
    expect(motionFor({ kind: 'rebase-i', base: null, items: [] })).toBe('rebase')
    expect(motionFor({ kind: 'cherry-pick', hash: 'a', merge: false })).toBe('cherry')
    expect(motionFor({ kind: 'revert', hash: 'a', merge: false })).toBe('revert')
    expect(motionFor({ kind: 'reset', mode: 'mixed', hash: 'a' })).toBe('reset')
    expect(motionFor({ kind: 'push', remote: 'origin', branch: 'x', setUpstream: false })).toBe('push')
    expect(motionFor({ kind: 'fetch' })).toBe('fetch')
    expect(motionFor({ kind: 'pull', mode: 'ff-only' })).toBe('pull')
    expect(motionFor({ kind: 'stash-push', message: '' })).toBe('stash')
    expect(motionFor({ kind: 'stash-pop' })).toBe('pop')
    expect(motionFor({ kind: 'branch-delete', name: 'x', force: false })).toBe('delete')
    expect(motionFor({ kind: 'seq', op: 'merge', step: 'continue' })).toBe('resolve')
    expect(motionFor({ kind: 'seq', op: 'merge', step: 'abort' })).toBeNull()
    expect(motionFor({ kind: 'stage', paths: ['a'] })).toBeNull()
    expect(motionFor({ kind: 'switch', name: 'x' })).toBeNull()
  })
})
