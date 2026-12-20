// A file row's path in pieces (src/shared/filePath.ts). fitLead says how much of the folders a narrow row draws;
// test/e2e-files.test.ts measures that in the app.
import { describe, expect, it } from 'vitest'
import { CUT, fitLead, LEAD_MIN, pathParts } from '../src/shared/filePath'

describe('pathParts', () => {
  it('folders · slash · name, and together they are the path again', () => {
    expect(pathParts('apps/api/src/orders/last-path-example.txt')).toEqual({ lead: 'apps/api/src/orders', sep: '/', name: 'last-path-example.txt' })
    for (const p of ['a/b.ts', 'a/b/c/d.e.ts', 'README.md', 'docs/한글 파일.md', '.gitignore', 'a/.env']) {
      const x = pathParts(p)
      expect(x.lead + x.sep + x.name).toBe(p)
      expect(x.name).not.toContain('/')
    }
  })
  it('a file without folders is its name alone', () => {
    expect(pathParts('README.md')).toEqual({ lead: '', sep: '', name: 'README.md' })
  })
  it('a rename keeps where it came from in front, and reads as before', () => {
    expect(pathParts('src/new/cart.ts', 'src/old/cart.ts')).toEqual({ lead: 'src/old/cart.ts → src/new', sep: '/', name: 'cart.ts' })
    expect(pathParts('cart.ts', 'old.ts')).toEqual({ lead: 'old.ts →', sep: ' ', name: 'cart.ts' })
    for (const [p, f] of [['src/new/cart.ts', 'src/old/cart.ts'], ['cart.ts', 'old.ts'], ['a/b.ts', 'b.ts']]) {
      const x = pathParts(p, f)
      expect(x.lead + x.sep + x.name).toBe(`${f} → ${p}`)
    }
  })
})

describe('fitLead — how much of the folders a row draws, by the room it has', () => {
  // ten to a letter, 「…」 too
  const w = (s: string): number => [...s].length * 10
  const lead = 'apps/api/src/modules/orders'
  const drawn = (room: number): string => {
    const k = fitLead(lead, room, w)
    return k === lead.length ? `${lead}/` : k ? `${lead.slice(0, k)}${CUT}/` : ''
  }

  it('room for all of them: all of them', () => {
    expect(drawn(270)).toBe('apps/api/src/modules/orders/')
    expect(drawn(900)).toBe('apps/api/src/modules/orders/')
  })

  it('less: their start and … — as many letters as fit with the …', () => {
    expect(drawn(269)).toBe('apps/api/src/modules/orde…/')
    expect(drawn(110)).toBe('apps/api/s…/')
    expect(drawn(50)).toBe('apps…/')
  })

  it(`under ${LEAD_MIN} letters of them: none`, () => {
    expect(drawn(49)).toBe('')
    expect(drawn(0)).toBe('')
    expect(drawn(-30)).toBe('')
  })

  it('no folders: nothing to fit; nothing to measure with (every width 0): all of them', () => {
    expect(fitLead('', 0, w)).toBe(0)
    expect(fitLead(lead, 0, () => 0)).toBe(lead.length)
  })
})
