// Put picked texts into src/locales/ko.json (or en.json):
//   node scripts/apply-copy.mjs <picked.json> [--lang ko|en] [--dry]
// <picked.json> = { "predict.band.resolveNow": "지금 merge", … }. Nothing is written when a key does not
// exist, a text is empty, or a {variable} is not the same as before. Afterwards it lists the tests and
// docs that still quote a replaced text.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = process.env.COPY_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const at = args.indexOf('--lang')
const lang = at >= 0 ? args.splice(at, 2)[1] : 'ko'
const dry = args.includes('--dry')
const from = args.find((a) => !a.startsWith('--'))
if (!from || !['ko', 'en'].includes(lang)) {
  console.error('node scripts/apply-copy.mjs <picked.json> [--lang ko|en] [--dry]')
  process.exit(2)
}

const file = join(ROOT, 'src', 'locales', `${lang}.json`)
const texts = JSON.parse(readFileSync(file, 'utf8'))
const picked = JSON.parse(readFileSync(from, 'utf8'))
const vars = (s) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort().join(' ')

const bad = []
const changed = []
for (const [k, v] of Object.entries(picked)) {
  if (!Object.hasOwn(texts, k)) bad.push(`${k}: no such key`)
  else if (typeof v !== 'string' || !v) bad.push(`${k}: empty`)
  else if (vars(v) !== vars(texts[k])) bad.push(`${k}: variables 「${vars(texts[k])}」 → 「${vars(v)}」`)
  else if (v !== texts[k]) changed.push([k, texts[k], v])
}
if (bad.length) {
  console.error(`${bad.join('\n')}\n\nnothing written`)
  process.exit(1)
}

for (const [k, was, now] of changed) {
  console.log(`${k}: ${was} → ${now}`)
  texts[k] = now
}
if (!dry && changed.length) writeFileSync(file, JSON.stringify(texts, null, 2) + '\n')
console.log(`\n${changed.length} changed${dry ? ' (dry run, nothing written)' : ''} · ${relative(ROOT, file)}`)

// A text that no key says any more but a test or a page still quotes.
const left = new Set(Object.values(texts))
const gone = [...new Set(changed.map(([, was]) => was))].filter((s) => !left.has(s) && !s.includes('{') && s.length > 2)
const places = [...readdirSync(join(ROOT, 'test'), { recursive: true }).filter((f) => f.endsWith('.ts')).map((f) => join('test', f)), 'README.md', 'CONTRIBUTING.md']
const hits = []
for (const p of places) {
  let body
  try {
    body = readFileSync(join(ROOT, p), 'utf8').split('\n')
  } catch {
    continue
  }
  body.forEach((l, i) => {
    for (const s of gone) if (l.includes(`'${s}'`) || l.includes(`「${s}」`)) hits.push(`${p}:${i + 1}  ${s}`)
  })
}
if (hits.length) console.log(`\nstill quoted:\n${hits.join('\n')}`)
