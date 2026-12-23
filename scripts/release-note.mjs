// What one version changed, for its GitHub release: the lines of CHANGELOG.md, then CHANGELOG.en.md, as written.
//   node scripts/release-note.mjs 0.1.14
// The app shows the same files (src/shared/notes.ts). A version that is not there, or has no day yet, is a failure.
import { readFileSync } from 'node:fs'

const version = process.argv[2] ?? ''

function told(file) {
  const parts = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').split(/^## /m).slice(1)
  const part = parts.find((p) => p.startsWith(`${version} · `))
  if (!version || !part || !/^\S+ · \d{4}-\d\d-\d\d\s*\n/.test(part)) {
    console.error(`${file}: 「## ${version} · 날짜」 가 없음`)
    process.exit(1)
  }
  return part.slice(part.indexOf('\n')).trim()
}

const [ko, en] = [told('CHANGELOG.md'), told('CHANGELOG.en.md')]
console.log(`## 달라진 점\n\n${ko}\n\n## What's new\n\n${en}`)
