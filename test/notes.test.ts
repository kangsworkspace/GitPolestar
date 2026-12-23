// 패치노트: CHANGELOG.md · CHANGELOG.en.md are the one place a release is told. The app draws them, and
// scripts/release.sh puts the same words on GitHub (test/release.test.ts).
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compareVersions, notesAtStart, parseNotes, visibleNotes } from '../src/shared/notes'

const read = (f: string) => readFileSync(resolve(f), 'utf8')
const KO = parseNotes(read('CHANGELOG.md'))
const EN = parseNotes(read('CHANGELOG.en.md'))
const VERSION = (JSON.parse(read('package.json')) as { version: string }).version

const MD = `# 패치노트

[English](CHANGELOG.en.md)

## 0.3.0

- 아직

> “곧.”

## 0.2.10 · 2026-12-22

- 하나
- 꺼내기 (Pop) 둘

> “한 줄.”
> “두 줄.”

## 0.2.9 · 2026-12-20

- 셋
`

describe('parseNotes', () => {
  it('a version, its day, its lines and the word at the end', () => {
    expect(parseNotes(MD)).toEqual([
      { version: '0.3.0', date: null, items: ['아직'], quip: '“곧.”' },
      { version: '0.2.10', date: '2026-12-22', items: ['하나', '꺼내기 (Pop) 둘'], quip: '“한 줄.” “두 줄.”' },
      { version: '0.2.9', date: '2026-12-20', items: ['셋'], quip: null }
    ])
  })
  it('a file with Windows line ends reads the same; nothing in, nothing out', () => {
    expect(parseNotes(MD.replace(/\n/g, '\r\n'))).toEqual(parseNotes(MD))
    expect(parseNotes('')).toEqual([])
  })
})

describe('compareVersions', () => {
  it('counts, not letters', () => {
    expect(['0.1.10', '0.1.9', '1.0.0', '0.1.10'].sort(compareVersions)).toEqual(['0.1.9', '0.1.10', '0.1.10', '1.0.0'])
  })
})

describe('visibleNotes', () => {
  it('leaves out what this copy is not yet', () => {
    expect(visibleNotes(parseNotes(MD), '0.2.10').map((n) => n.version)).toEqual(['0.2.10', '0.2.9'])
    expect(visibleNotes(parseNotes(MD), '0.3.0')).toHaveLength(3)
  })
})

describe('notesAtStart — once after an update', () => {
  const notes = parseNotes(MD)
  it('a first run says nothing and remembers', () => {
    expect(notesAtStart({}, '0.2.10', notes)).toEqual({ show: false, save: '0.2.10' })
  })
  it('an update shows it, and the same version again does not', () => {
    expect(notesAtStart({ notesSeen: '0.2.9' }, '0.2.10', notes)).toEqual({ show: true, save: '0.2.10' })
    expect(notesAtStart({ notesSeen: '0.2.10' }, '0.2.10', notes)).toEqual({ show: false, save: null })
  })
  it('someone who used the app before there were notes has updated too', () => {
    expect(notesAtStart({ welcome: 'done' }, '0.2.10', notes)).toEqual({ show: true, save: '0.2.10' })
    expect(notesAtStart({ welcome: 'skipped' }, '0.2.10', notes)).toEqual({ show: true, save: '0.2.10' })
  })
  it('an older copy put back keeps quiet, and does not show the same notes again later', () => {
    expect(notesAtStart({ notesSeen: '0.3.0' }, '0.2.10', notes)).toEqual({ show: false, save: null })
  })
  it('a version with no note opens nothing', () => {
    expect(notesAtStart({ notesSeen: '0.2.10' }, '0.2.11', notes)).toEqual({ show: false, save: '0.2.11' })
    expect(notesAtStart({ welcome: 'done' }, '0.2.11', notes)).toEqual({ show: false, save: '0.2.11' })
  })
  it('versions jumped over count', () => {
    expect(notesAtStart({ notesSeen: '0.2.8' }, '0.2.11', notes)).toEqual({ show: true, save: '0.2.11' })
  })
})

describe('CHANGELOG.md · CHANGELOG.en.md', () => {
  it('this version is told, with its day', () => {
    expect(KO.find((n) => n.version === VERSION)?.date).toMatch(/^\d{4}-\d\d-\d\d$/)
  })
  it('newest first, each once; only what is not out yet has no day', () => {
    const v = KO.map((n) => n.version)
    expect(v).toEqual([...new Set(v)].sort(compareVersions).reverse())
    expect(KO.filter((n) => !n.date && compareVersions(n.version, VERSION) <= 0)).toEqual([])
  })
  it('both languages tell the same: versions, days, as many lines', () => {
    const shape = (l: typeof KO) => l.map((n) => [n.version, n.date, n.items.length, !!n.quip])
    expect(shape(EN)).toEqual(shape(KO))
  })
  it('every version has lines and a word at the end, each short', () => {
    for (const n of KO) {
      expect([n.version, n.items.length > 0, !!n.quip]).toEqual([n.version, true, true])
      expect([n.version, n.items.filter((i) => i.length > 48)]).toEqual([n.version, []])
      expect([n.version, n.quip!.length <= 70, /^“.*”$/.test(n.quip!)]).toEqual([n.version, true, true])
    }
    for (const n of EN) expect([n.version, n.items.filter((i) => i.length > 90)]).toEqual([n.version, []])
  })
  it('the English one holds no Korean', () => {
    expect(EN.filter((n) => /[ㄱ-ㆎ가-힣]/.test(JSON.stringify(n)))).toEqual([])
  })
})

describe('scripts/release-note.mjs', () => {
  const run = (...a: string[]) => spawnSync('node', [resolve('scripts/release-note.mjs'), ...a], { encoding: 'utf8', cwd: '/' })
  it('one version in both languages, as written', () => {
    const r = run(VERSION)
    expect(r.status).toBe(0)
    const ko = KO.find((n) => n.version === VERSION)!
    const en = EN.find((n) => n.version === VERSION)!
    for (const s of [...ko.items, ...en.items]) expect(r.stdout).toContain(`- ${s}\n`)
    expect(r.stdout.indexOf('## 달라진 점')).toBe(0)
    expect(r.stdout.indexOf("## What's new")).toBeGreaterThan(0)
    const other = KO.find((n) => n.version !== VERSION)!
    expect(r.stdout).not.toContain(other.items[0])
  })
  it('a version that is not there, or has no day yet, fails', () => {
    for (const v of ['9.9.9', '', '0.1']) expect([v, run(v).status]).toEqual([v, 1])
    for (const n of KO.filter((x) => !x.date)) expect([n.version, run(n.version).status]).toEqual([n.version, 1])
  })
})
