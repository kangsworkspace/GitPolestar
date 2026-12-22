// Words on screen. The texts live in src/locales/ko.json · en.json (key = screen.element); both sides of
// the app — the window and the main process (menu bar, app menu, errors) — read them through t().
//
//   t('predict.band.resolve')                    → a text
//   t('toolbar.more', { name: 'main' })          → {name} is filled in
//   "{n} {n|file|files}"                         → plural: the first word for 1, the second for anything else
//
// Not texts: git commands, branch · file names, commit messages, git's and gh's own output.
// Never call t() while a module loads — the language is not known yet. Call it where the text is used.
import en from '../locales/en.json'
import ko from '../locales/ko.json'

export type Key = keyof typeof ko
export type Lang = 'ko' | 'en'
/** null (an exit code that never came) shows as 「—」 */
export type Vars = Record<string, string | number | null>

const TEXTS: Record<Lang, Record<string, string>> = { ko, en }

let lang: Lang = 'ko'

export const getLang = (): Lang => lang
export function setLang(l: Lang): void {
  lang = l
}

/** The saved choice, else the Mac's: the first of its languages the app has, else English. */
export function pickLang(saved: string | undefined, system: readonly string[]): Lang {
  for (const l of [saved, ...system]) {
    const two = l?.slice(0, 2).toLowerCase()
    if (two === 'ko' || two === 'en') return two
  }
  return 'en'
}

/** Fill {name} and {n|one|many}. A name that is not given stays as written. */
export function fill(text: string, vars: Vars = {}): string {
  return text.replace(/\{(\w+)(?:\|([^|{}]*)\|([^|{}]*))?\}/g, (all, name: string, one?: string, many?: string) => {
    const v = vars[name]
    if (v === undefined) return all
    if (one === undefined) return v === null ? '—' : String(v)
    return Number(v) === 1 ? one : (many ?? '')
  })
}

export function t(key: Key, vars?: Vars): string {
  return fill(TEXTS[lang][key] ?? TEXTS.ko[key] ?? key, vars)
}

/** A key made at run time that may not exist (a theme's name, an optional hint). */
export function maybe(key: string, vars?: Vars): string | undefined {
  const s = TEXTS[lang][key] ?? TEXTS.ko[key]
  return s === undefined ? undefined : fill(s, vars)
}

// 「내려받기 (Pull)」 (결정 12-16): Korean texts carry git's own word in brackets. Only these words count as
// one — 「닫기 (Esc)」 is an ordinary text.
export const TERMS = [
  'Fetch', 'Pull', 'Push', 'Force push', 'Pull · Push', 'Stage', 'Stage all', 'Staged', 'Unstage', 'Unstage all', 'Unstaged', 'Discard', 'Stash', 'Pop', 'Apply', 'Drop',
  'Merge', 'Rebase', 'Blame', 'Reset', 'Revert', 'Cherry-pick', 'Amend', 'Checkout', 'Undo', 'Refresh', 'rebase -i', 'Squash'
] as const
const TERM = new RegExp(` \\((${TERMS.join('|')})\\)`)

/** 「버리기 (Discard)…」 → 버리기 · Discard (en) · … — the window draws the en part small (components/Term). */
export function splitTerm(text: string): { text: string; en?: true }[] {
  return text.split(TERM).flatMap((s, i) => (i % 2 ? [{ text: s, en: true as const }] : s ? [{ text: s }] : []))
}

/** Without the git word: for states and history, which are Korean only. */
export const plain = (text: string): string => splitTerm(text).flatMap((p) => (p.en ? [] : [p.text])).join('')
