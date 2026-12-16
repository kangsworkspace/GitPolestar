// The words on screen live in src/locales (결정 2026-12-15): same keys in both languages, none left in
// the code, none unused, and the English ones hold no Korean.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseAst } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import en from '../src/locales/en.json'
import ko from '../src/locales/ko.json'
import { commandFor } from '../src/shared/commands'
import { classifyFailure } from '../src/shared/gitErrors'
import { fill, pickLang, setLang, t, type Key } from '../src/shared/i18n'
import { summary } from '../src/shared/rebase'
import { trayItems } from '../src/shared/tray'

const SRC = join(__dirname, '..', 'src')
const HANGUL = /[ㄱ-ㆎ가-힣]/
const KO = ko as Record<string, string>
const EN = en as Record<string, string>

const sources = (readdirSync(SRC, { recursive: true, encoding: 'utf8' }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join(SRC, f))

/** Every string, template, regex and JSX text in a file (comments are not part of the tree). */
function literals(file: string): { text: string; line: number }[] {
  const src = readFileSync(file, 'utf8')
  const out: { text: string; line: number }[] = []
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    const x = n as Record<string, unknown> & { type?: string; start: number; end: number }
    if (x.type === 'Literal' || x.type === 'TemplateElement' || x.type === 'JSXText') out.push({ text: x.type === 'TemplateElement' ? ((x.value as { cooked?: string }).cooked ?? '') : src.slice(x.start, x.end), line: src.slice(0, x.start).split('\n').length })
    for (const [k, v] of Object.entries(x)) if (k !== 'type') walk(v)
  }
  walk(parseAst(src, { lang: file.endsWith('x') ? 'tsx' : 'ts' }))
  return out
}

const vars = (s: string) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort()

afterEach(() => setLang('ko'))

describe('src/locales', () => {
  it('ko and en have the same keys, in order', () => {
    expect(Object.keys(EN)).toEqual(Object.keys(KO))
    expect(Object.keys(KO)).toEqual([...Object.keys(KO)].sort())
  })

  it('a key is 화면.요소', () => {
    expect(Object.keys(KO).filter((k) => !/^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)+$/.test(k))).toEqual([])
  })

  it('both languages take the same variables, and nothing is empty', () => {
    for (const k of Object.keys(KO)) {
      expect([k, vars(EN[k])]).toEqual([k, vars(KO[k])])
      expect([k, EN[k].length > 0, KO[k].length > 0]).toEqual([k, true, true])
    }
  })

  it('English holds no Korean (but the name of the language itself)', () => {
    expect(Object.keys(EN).filter((k) => HANGUL.test(EN[k]))).toEqual(['settings.language.ko'])
  })

  it('every key is used', () => {
    const code = sources.flatMap((f) => literals(f).map((l) => l.text))
    const exact = new Set(code.map((c) => c.replace(/^['"]|['"]$/g, '')))
    // `rebase.op.${op}` → everything starting with rebase.op.
    const heads = code.filter((c) => /^[a-z][\w-]*(\.[\w-]+)*\.$/.test(c))
    expect(Object.keys(KO).filter((k) => !exact.has(k) && !heads.some((h) => k.startsWith(h)))).toEqual([])
  })
})

describe('the code', () => {
  it('has no Korean texts — they go to src/locales (comments are fine)', () => {
    const found = sources.flatMap((f) => literals(f).filter((l) => HANGUL.test(l.text)).map((l) => `${relative(SRC, f)}:${l.line} ${l.text.trim().slice(0, 60)}`))
    expect(found).toEqual([])
  })

  it('never asks for a text while a module loads (the language is not known yet)', () => {
    const found: string[] = []
    for (const f of sources) {
      const src = readFileSync(f, 'utf8')
      const walk = (n: unknown): void => {
        if (Array.isArray(n)) return n.forEach(walk)
        if (!n || typeof n !== 'object') return
        const x = n as Record<string, unknown> & { type?: string; start: number; callee?: { type: string; name?: string } }
        if (x.type === 'FunctionDeclaration' || x.type === 'FunctionExpression' || x.type === 'ArrowFunctionExpression') return
        if (x.type === 'CallExpression' && x.callee?.type === 'Identifier' && (x.callee.name === 't' || x.callee.name === 'maybe')) found.push(`${relative(SRC, f)}:${src.slice(0, x.start).split('\n').length}`)
        for (const [k, v] of Object.entries(x)) if (k !== 'type') walk(v)
      }
      walk(parseAst(src, { lang: f.endsWith('x') ? 'tsx' : 'ts' }))
    }
    expect(found).toEqual([])
  })
})

describe('t()', () => {
  it('fills variables and picks the plural word', () => {
    expect(fill('{n} {n|file|files}', { n: 1 })).toBe('1 file')
    expect(fill('{n} {n|file|files}', { n: 0 })).toBe('0 files')
    expect(fill('{n} {n|file|files}', { n: 12 })).toBe('12 files')
    expect(fill('{a} → {b}', { a: 'x' })).toBe('x → {b}')
    expect(fill('gh exited with {code}', { code: null })).toBe('gh exited with —')
    // What is filled in is never read again as a pattern.
    expect(fill('{path} gone', { path: '{n|a|b}.txt' })).toBe('{n|a|b}.txt gone')
  })

  it('speaks the language set last', () => {
    expect(t('common.files', { n: 3 })).toBe('파일 3개')
    setLang('en')
    expect(t('common.files', { n: 3 })).toBe('3 files')
    expect(t('nope' as Key)).toBe('nope')
  })

  it('the saved language, else the first one of the Mac the app has, else English', () => {
    expect(pickLang('ko', ['en-US'])).toBe('ko')
    expect(pickLang('en', ['ko-KR'])).toBe('en')
    expect(pickLang(undefined, ['ko-KR', 'en-US'])).toBe('ko')
    expect(pickLang(undefined, ['ja-JP', 'ko-KR'])).toBe('ko')
    expect(pickLang(undefined, ['fr-FR'])).toBe('en')
    expect(pickLang('xx', [])).toBe('en')
  })
})

describe('both sides of the app in English', () => {
  it('commands, failures, rebase summary, tray', () => {
    setLang('en')
    const c = commandFor({ kind: 'push-force', remote: 'origin', branch: 'main' })
    expect([c.label, c.danger]).toEqual(['force push · origin/main', 'Commits that are only on the remote will be lost'])
    expect(classifyFailure('fatal: Could not resolve host: github.com', '', 'fetch').title).toBe("Couldn't reach the remote")
    const p = (hash: string, op: 'pick' | 'drop' | 'fixup') => ({ hash, op, subject: hash })
    expect(summary([p('a', 'pick'), p('b', 'fixup'), p('c', 'drop')] as never)).toBe('meld 1 into the commit above, drop 1')
    expect(trayItems({ recent: [], open: ['/a', '/b'], busy: false, alert: null }, 'GitPolestar').flatMap((i) => ('label' in i ? [i.label] : []))).toEqual(['Fetch · 2 Repositories', 'Open GitPolestar', 'Quit'])
  })
})
