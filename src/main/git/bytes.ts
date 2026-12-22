// File content as text without losing a byte. A file may not be UTF-8 (CP949, Latin-1 …), and what the
// window picks from it is written back: a partial patch, the merge view's result. Bytes that are not
// UTF-8 become lone surrogates U+DC80–DCFF (as Python's surrogateescape does) — drawn as �, and turned
// back into the same bytes when written. UTF-8 text is the same string as ever.
import { isUtf8 } from 'node:buffer'

const ESCAPED = /(?<![\ud800-\udbff])[\udc80-\udcff]/

/** Length of the well-formed UTF-8 sequence at `i`, 0 if there is none. */
function sequence(b: Buffer, i: number): number {
  const c = b[i]
  if (c < 0x80) return 1
  const n = c >= 0xc2 && c <= 0xdf ? 2 : c >= 0xe0 && c <= 0xef ? 3 : c >= 0xf0 && c <= 0xf4 ? 4 : 0
  if (!n || i + n > b.length) return 0
  // Too long a form, a surrogate, past U+10FFFF: isUtf8 knows them all.
  return isUtf8(b.subarray(i, i + n)) ? n : 0
}

export function textOf(b: Buffer): string {
  if (isUtf8(b)) return b.toString('utf8')
  const out: string[] = []
  let from = 0
  let i = 0
  while (i < b.length) {
    const n = sequence(b, i)
    if (n) {
      i += n
      continue
    }
    if (i > from) out.push(b.toString('utf8', from, i))
    out.push(String.fromCharCode(0xdc00 + b[i]))
    from = ++i
  }
  if (i > from) out.push(b.toString('utf8', from, i))
  return out.join('')
}

export function bytesOf(s: string): Buffer {
  if (!ESCAPED.test(s)) return Buffer.from(s, 'utf8')
  const parts: Buffer[] = []
  let from = 0
  for (const m of s.matchAll(new RegExp(ESCAPED, 'g'))) {
    if (m.index > from) parts.push(Buffer.from(s.slice(from, m.index), 'utf8'))
    parts.push(Buffer.from([m[0].charCodeAt(0) - 0xdc00]))
    from = m.index + 1
  }
  parts.push(Buffer.from(s.slice(from), 'utf8'))
  return Buffer.concat(parts)
}
