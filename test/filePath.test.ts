// A file row's path in pieces (src/shared/filePath.ts). How they give way when the row is narrow is CSS:
// test/e2e-files.test.ts measures that in the app.
import { describe, expect, it } from 'vitest'
import { pathParts } from '../src/shared/filePath'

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
