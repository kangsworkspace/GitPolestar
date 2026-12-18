// The fake gh (scripts/fake-gh/gh) for tests — ⛔ the real gh is never run (M4b).
// `fakeGh()` makes a folder for its answers and puts the fake first on PATH *and* in TAIL_GH,
// so nothing can fall through to a real gh on this Mac.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

export const FAKE_GH_BIN = resolve('scripts/fake-gh')
export const FAKE_GH = join(FAKE_GH_BIN, 'gh')
export const FAKE_BREW = resolve('scripts/fake-brew/brew')

export interface FakeGh {
  dir: string
  env: Record<string, string>
  /** Calls so far, each as its argv */
  calls(): string[][]
  /** The --body-file content of the last create */
  body(): string
  set(file: `pr-${number}.${'json' | 'diff'}` | `lines-${number}.json` | `prs.after-${string}.json` | `${string}-fail` | 'no-checks' | 'merge-queue' | 'people.json' | 'labels.json' | 'rules.json' | 'auth' | 'prs.json' | 'create-url' | 'create-fail' | 'login-delay' | 'login-code' | 'login-fail' | 'login-prompt' | 'user.json' | 'repos.json' | 'orgs.json' | 'repo-fail' | 'push-fail' | 'create-delay', text: string): void
}

/** `dir`: answers that are there already (scripts/pr-repo.mjs) */
export function fakeGh(dir = mkdtempSync(join(tmpdir(), 'tail-fake-gh-'))): FakeGh {
  const env = { FAKE_GH_DIR: dir, TAIL_GH: FAKE_GH, PATH: `${FAKE_GH_BIN}${delimiter}${process.env.PATH ?? ''}` }
  return {
    dir,
    env,
    calls: () =>
      existsSync(join(dir, 'calls.log'))
        ? readFileSync(join(dir, 'calls.log'), 'utf8').split('\n').filter(Boolean).map((l) => l.split('\x1f'))
        : [],
    body: () => (existsSync(join(dir, 'body.txt')) ? readFileSync(join(dir, 'body.txt'), 'utf8') : ''),
    set: (file, text) => writeFileSync(join(dir, file), text)
  }
}

export const SAMPLE_PRS = JSON.stringify([
  { number: 42, title: '환불 요청 API', headRefName: 'feature/refund', baseRefName: 'main', url: 'https://github.test/shop/shop-web/pull/42', isDraft: false, author: { login: 'mina' } },
  { number: 41, title: '쿠폰 중복 막기', headRefName: 'feature/coupon', baseRefName: 'main', url: 'https://github.test/shop/shop-web/pull/41', isDraft: true, author: { login: 'alex' } }
])
