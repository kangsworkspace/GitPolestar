// The markdown a PR is written in, read just enough to show it: headings, lists, checkboxes, quotes, code,
// bold · italic, links. Pure: text in, blocks out — nothing from a PR ever becomes HTML (components/Md.tsx).

export type Inline = { k: 'text' | 'code' | 'b' | 'i'; text: string } | { k: 'a'; text: string; href: string }
export type Block =
  | { k: 'h' | 'p' | 'quote'; text: Inline[] }
  | { k: 'li'; depth: number; mark: string; done?: boolean; text: Inline[] }
  | { k: 'code'; text: string }
  | { k: 'hr' }

const INLINE = /`([^`]+)`|!?\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|(?<![\w*])[*_]([^*_\n]+)[*_](?![\w*])|(https?:\/\/[^\s<>)]+)/g

export function inlines(s: string): Inline[] {
  const out: Inline[] = []
  let at = 0
  for (const m of s.matchAll(INLINE)) {
    if (m.index > at) out.push({ k: 'text', text: s.slice(at, m.index) })
    if (m[1] !== undefined) out.push({ k: 'code', text: m[1] })
    else if (m[3] !== undefined) out.push({ k: 'a', text: m[2] || m[3], href: m[3] })
    else if (m[4] !== undefined) out.push({ k: 'b', text: m[4] })
    else if (m[5] !== undefined) out.push({ k: 'i', text: m[5] })
    else out.push({ k: 'a', text: m[6], href: m[6] })
    at = m.index + m[0].length
  }
  if (at < s.length) out.push({ k: 'text', text: s.slice(at) })
  return out
}

export function blocks(md: string): Block[] {
  const out: Block[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) out.push({ k: 'p', text: inlines(para.join('\n')) })
    para = []
  }
  // Notes to the author in a template (<!-- … -->) are not part of the text.
  const lines = md.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const fence = /^\s*(```+|~~~+)/.exec(l)
    if (fence) {
      flush()
      const code: string[] = []
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i])
      out.push({ k: 'code', text: code.join('\n') })
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      flush()
      const rows = [l.trim()]
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) rows.push(lines[++i].trim())
      out.push({ k: 'code', text: rows.join('\n') })
      continue
    }
    const h = /^#{1,6}\s+(.*?)\s*#*$/.exec(l)
    const li = /^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(l)
    const q = /^\s*>\s?(.*)$/.exec(l)
    if (!l.trim()) flush()
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
      flush()
      out.push({ k: 'hr' })
    } else if (h) {
      flush()
      out.push({ k: 'h', text: inlines(h[1]) })
    } else if (li) {
      flush()
      out.push({ k: 'li', depth: Math.floor(li[1].replace(/\t/g, '  ').length / 2), mark: /\d/.test(li[2]) ? li[2] : '•', ...(li[3] ? { done: li[3] !== ' ' } : {}), text: inlines(li[4]) })
    } else if (q) {
      flush()
      out.push({ k: 'quote', text: inlines(q[1]) })
    } else para.push(l.trim())
  }
  flush()
  return out
}
