// Korean first, the git word small beside it (결정 12-16): 「내려받기 (Pull)」. One English word always has
// the same Korean, and sentences · states · errors carry no English git word at all.
import { afterEach, describe, expect, it } from 'vitest'
import en from '../src/locales/en.json'
import ko from '../src/locales/ko.json'
import { commandFor } from '../src/shared/commands'
import { plain, setLang, splitTerm, TERMS } from '../src/shared/i18n'

const KO = ko as Record<string, string>
const WORD: Record<string, string> = {
  Fetch: '원격 확인', Pull: '내려받기', Push: '올리기', 'Force push': '강제 올리기', 'Pull · Push': '올리기', Stage: '담기', 'Stage all': '담기', Staged: '담김', Unstage: '빼기',
  'Unstage all': '빼기', Unstaged: '담기 전', Discard: '버리기', Stash: '임시 보관', Pop: '꺼내기', Apply: '적용', Drop: '버리기', Merge: '병합', Rebase: '재배치', Reset: '되감기',
  Revert: '되돌리기', 'Cherry-pick': '골라 가져오기', Amend: '마지막 커밋 고치기', Checkout: '전환', Undo: '실행 취소', Refresh: '새로고침', 'rebase -i': '커밋 정리', Blame: '줄별 기록', Squash: '하나로 합치기'
}
// git commands written out as they are typed
const TYPED = /\((git (add|rm)|push -u)\)|git merge-file|git rebase -i --rebase-merges|git update-ref/g

afterEach(() => setLang('ko'))

describe('한국어 (English)', () => {
  it('every term has one Korean word', () => {
    expect([...TERMS].sort()).toEqual(Object.keys(WORD).sort())
    const wrong = Object.entries(KO).filter(([, v]) => splitTerm(v).some((p) => p.en && !v.includes(WORD[p.text])))
    expect(wrong).toEqual([])
  })

  it('no other English git word is left', () => {
    const bare = /(?<![A-Za-z{])(pull|push|fetch|stage|unstage|merge|rebase|stash|pop|reset|revert|cherry-pick|undo|amend|checkout|discard)(?![A-Za-z}])/i
    expect(Object.entries(KO).filter(([, v]) => bare.test(plain(v).replace(TYPED, '')))).toEqual([])
  })

  it('states and errors are Korean only', () => {
    const state = /^(fail|undo|rule|toast|status)\.|\.err\.|^cmd\.|^conflict\.title\./
    expect(Object.entries(KO).filter(([k, v]) => state.test(k) && splitTerm(v).some((p) => p.en))).toEqual([])
  })

  it('브랜치 · 커밋 · 태그 do not repeat themselves in English', () => {
    expect(Object.values(KO).filter((v) => /\((Branch|Commit|Tag|Pull request)\)/i.test(v))).toEqual([])
  })

  it('splits only the known words', () => {
    expect(splitTerm('내려받기 (Pull)')).toEqual([{ text: '내려받기' }, { text: 'Pull', en: true }])
    expect(splitTerm('버리기 (Discard)…')).toEqual([{ text: '버리기' }, { text: 'Discard', en: true }, { text: '…' }])
    expect(splitTerm('닫기 (Esc)')).toEqual([{ text: '닫기 (Esc)' }])
    expect(plain('버리기 (Discard)…')).toBe('버리기…')
  })

  it('English texts have nothing to split', () => {
    expect(Object.values(en).filter((v) => splitTerm(v).length > 1)).toEqual([])
  })

  it('what a command says it is doing', () => {
    const say = () => [
      commandFor({ kind: 'pull', mode: 'ff-only' }), commandFor({ kind: 'pull', mode: 'rebase' }), commandFor({ kind: 'push', remote: 'origin', branch: 'main', setUpstream: false }),
      commandFor({ kind: 'merge', name: 'a', into: 'b' }), commandFor({ kind: 'reset', mode: 'hard', hash: 'a'.repeat(40) }), commandFor({ kind: 'stash-pop' }),
      commandFor({ kind: 'commit', message: 'x', amend: true }), commandFor({ kind: 'seq', op: 'rebase', step: 'continue' })
    ].map((c) => c.label)
    expect(say()).toEqual(['내려받기', '내려받기 · 재배치', '올리기 · origin/main', '병합 · a → b', '되감기 hard · aaaaaaa', '임시 보관 꺼내기', '마지막 커밋 고치기', '계속 · 재배치'])
    setLang('en')
    expect(say()).toEqual(['pull', 'pull · rebase', 'push · origin/main', 'merge · a → b', 'reset hard · aaaaaaa', 'stash pop', 'Amend', 'continue · rebase'])
  })
})
