/**
 * Rows that came from the other list: new key → the key it had. `u:path` = not staged, `s:path` = staged.
 * A file staged in part is in both — its new row still comes from the old one. (test/sky.test.ts)
 */
export function crossings(prev: readonly string[], next: readonly string[]): Map<string, string> {
  const was = new Set(prev)
  const out = new Map<string, string>()
  for (const k of next) {
    const other = (k[0] === 'u' ? 's' : 'u') + k.slice(1)
    if (!was.has(k) && was.has(other)) out.set(k, other)
  }
  return out
}
