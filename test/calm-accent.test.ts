// 색 점검 (결정 2026-12-16): the accent is for emphasis only — where I am (HEAD star · label), what waits
// for me (Push count), the one main button, and focus · drag. Everything else is calm.
// The accent is the polestar's blue (결정 2026-12-19); the HEAD star and the 바뀐 파일 띠 have pole tokens of their own.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..', 'src', 'renderer', 'src')
const css = ['styles.css', 'conflict.css'].map((f) => readFileSync(join(SRC, f), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap((m) => m[1].split(',').map((s) => ({ sel: s.trim(), body: m[2] })))
const accent = (sel: string) => rules.some((r) => r.sel === sel && /var\(--acc[T]?\)/.test(r.body))

describe('포인트 색은 강조에만', () => {
  it.each([
    ['selected commit', '.row.sel'],
    ['current branch in the sidebar', '.si.cur'],
    ['its name', '.si.cur .mt'],
    ['settings section', '.setitem[aria-current=\'page\']'],
    ['found row', '.findr[aria-selected=\'true\']'],
    ['↑↓ on a branch', '.ahead'],
    ['↑↓ in the status bar', '.sbab'],
    ['PR number', '.si.pr .prn'],
    ['PR number on a label', '.chip .prn'],
    ['text button', '.lnk'],
    ['counts on tools', '.tb .bd'],
    ['prompt sign', '.cmdl .pr'],
    ['hunk header', '.dhk']
  ])('calm: %s', (_what, sel) => {
    expect(rules.some((r) => r.sel === sel)).toBe(true)
    expect(accent(sel)).toBe(false)
  })

  it.each([
    ['HEAD label', '.chip.head'],
    ['main button', '.btn.pri'],
    ['commits to push', '.tb .bd.go']
  ])('emphasised: %s', (_what, sel) => expect(accent(sel)).toBe(true))

  it('바뀐 파일 띠 is the polestar\'s blue with its own ink, not the accent', () => {
    const body = rules.filter((r) => /^(button)?\.wstrip(:[\w-]+)?$/.test(r.sel)).map((r) => r.body).join(' ')
    expect(body).toMatch(/background: var\(--pole-band\)/)
    expect(body).toMatch(/color: var\(--pole-bandI\)/)
    expect(body).not.toMatch(/var\(--acc/)
  })

  it('the conflict panel keeps its two-line file name to itself (paths elsewhere stay on one line)', () => {
    expect(rules.filter((r) => /^\.pth\b/.test(r.sel)).map((r) => r.sel)).toEqual([])
  })
})
