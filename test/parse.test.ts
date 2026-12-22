import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  formatCommand,
  logArgs,
  parseDecorations,
  parseLog,
  parseNameStatusZ,
  parseRefs,
  parseShow,
  parseStatusV2
} from '../src/shared/gitParse'
import { ago, chipsFor, parseTrack, shortDate } from '../src/renderer/src/format'

describe('parseLog', () => {
  const commits = parseLog(readFileSync(join(__dirname, 'fixtures', 'shop-web.log'), 'utf8'))

  it('reads every commit with parents, author, time, subject', () => {
    expect(commits).toHaveLength(15)
    const merge = commits.find((c) => c.subject === "Merge branch 'feature/coupon'")!
    expect(merge.parents).toHaveLength(2)
    expect(merge.author).toBe('alex')
    expect(merge.email).toBe('alex@shop-web.test')
    expect(merge.time).toBeGreaterThan(1_700_000_000)
    expect(commits.at(-1)!.parents).toEqual([])
    expect(commits.some((c) => c.subject === 'feat: 검색어 자동 완성')).toBe(true)
  })

  it('reads decorations as typed refs', () => {
    const head = commits.find((c) => c.refs.some((r) => r.isHead))!
    expect(head.refs.find((r) => r.isHead)).toMatchObject({ name: 'main', kind: 'local' })
    const tag = commits.find((c) => c.refs.some((r) => r.kind === 'tag'))!
    expect(tag.refs).toContainEqual({ full: 'refs/tags/v1.4.0', name: 'v1.4.0', kind: 'tag' })
    const remote = commits.flatMap((c) => c.refs).filter((r) => r.kind === 'remote')
    expect(remote.map((r) => r.name).sort()).toEqual(['origin/feature/coupon', 'origin/main'])
  })

  it('ignores blank input', () => {
    expect(parseLog('')).toEqual([])
    expect(parseLog('\n')).toEqual([])
  })
})

describe('parseDecorations', () => {
  it('handles HEAD ->, detached HEAD, tags, remotes and skips origin/HEAD', () => {
    expect(parseDecorations('HEAD -> refs/heads/main, refs/remotes/origin/main, refs/remotes/origin/HEAD, tag: refs/tags/v1')).toEqual([
      { full: 'refs/heads/main', name: 'main', kind: 'local', isHead: true },
      { full: 'refs/remotes/origin/main', name: 'origin/main', kind: 'remote' },
      { full: 'refs/tags/v1', name: 'v1', kind: 'tag' }
    ])
    expect(parseDecorations('HEAD')).toEqual([{ full: 'HEAD', name: 'HEAD', kind: 'head', isHead: true }])
  })

  it('keeps a local branch whose name looks like a remote', () => {
    expect(parseDecorations('refs/heads/origin/main')[0]).toMatchObject({ kind: 'local', name: 'origin/main' })
  })
})

describe('parseShow / name-status -z', () => {
  it('parses header, multi-line message and files incl. renames', () => {
    const out =
      ['abc123', 'p1 p2', 'mina', 'mina@x', '100', 'alex', 'alex@x', '200', 'feat: 제목\n\n본문 줄\n'].join('\x1f') +
      '\x1e\0\nM\0src/a b.ts\0R087\0old.ts\0new.ts\0A\0한글.md\0'
    const d = parseShow(out)
    expect(d).toMatchObject({ hash: 'abc123', parents: ['p1', 'p2'], author: 'mina', committer: 'alex', authorTime: 100, commitTime: 200 })
    expect(d.message).toBe('feat: 제목\n\n본문 줄')
    expect(d.files).toEqual([
      { status: 'M', path: 'src/a b.ts' },
      { status: 'R', path: 'new.ts', from: 'old.ts', score: 87 },
      { status: 'A', path: '한글.md' }
    ])
  })

  it('handles a commit with no file changes', () => {
    expect(parseShow('h\x1f\x1fa\x1fe\x1f1\x1fa\x1fe\x1f1\x1fempty\n\x1e\0').files).toEqual([])
    expect(parseNameStatusZ('')).toEqual([])
  })
})

describe('parseStatusV2', () => {
  it('reads branch headers, changed, renamed, unmerged, untracked', () => {
    const z = [
      '# branch.oid 1234',
      '# branch.head main',
      '# branch.upstream origin/main',
      '# branch.ab +2 -1',
      '1 M. N... 100644 100644 100644 aaa bbb src/with space.ts',
      '2 R. N... 100644 100644 100644 aaa aaa R100 new name.ts',
      'old name.ts',
      'u UU N... 100644 100644 100644 100644 a b c conflict.ts',
      '? 새 파일.txt',
      ''
    ].join('\0')
    const s = parseStatusV2(z)
    expect(s).toMatchObject({ oid: '1234', head: 'main', upstream: 'origin/main', ahead: 2, behind: 1 })
    expect(s.files).toEqual([
      { x: 'M', y: '.', path: 'src/with space.ts', kind: 'changed' },
      { x: 'R', y: '.', path: 'new name.ts', from: 'old name.ts', kind: 'renamed' },
      { x: 'U', y: 'U', path: 'conflict.ts', kind: 'unmerged' },
      { x: '?', y: '?', path: '새 파일.txt', kind: 'untracked' }
    ])
  })

  it('initial (unborn) branch has no oid', () => {
    expect(parseStatusV2('# branch.oid (initial)\0# branch.head main\0').oid).toBeUndefined()
  })
})

describe('parseRefs', () => {
  it('peels annotated tags and reads upstream tracking', () => {
    const out = [
      ['refs/heads/main', 'aaa', '', 'origin/main', '[ahead 1, behind 2]'].join('\x1f'),
      ['refs/remotes/origin/HEAD', 'aaa', '', '', '', '', '', 'refs/remotes/origin/team/main'].join('\x1f'),
      ['refs/remotes/origin/main', 'bbb', '', '', ''].join('\x1f'),
      ['refs/tags/v2', 'tagobj', 'ccc', '', ''].join('\x1f')
    ].join('\n')
    const r = parseRefs(out, 'refs/heads/main\n', 'aaa\n')
    expect(r.head).toEqual({ detached: false, branch: 'main', hash: 'aaa' })
    expect(r.refs.map((x) => [x.name, x.target])).toEqual([
      ['main', 'aaa'],
      ['origin/main', 'bbb'],
      ['v2', 'ccc']
    ])
    expect(r.defaults).toEqual({ origin: 'team/main' })
    expect(parseTrack(r.refs[0].track)).toEqual({ ahead: 1, behind: 2, gone: false })
    expect(parseRefs('', '', 'abc').head.detached).toBe(true)
  })
})

describe('chips (v2 rules)', () => {
  it('merges a local branch with its upstream at the same commit into one chip', () => {
    const refs = parseDecorations('HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1')
    const list = parseRefs(['refs/heads/main', 'a', '', 'origin/main', ''].join('\x1f'), 'refs/heads/main', 'a')
    const chips = chipsFor(refs, list)
    expect(chips.map((c) => [c.kind, c.name, c.synced, c.head])).toEqual([
      ['local', 'main', true, true],
      ['tag', 'v1', false, false]
    ])
  })
})

describe('command display', () => {
  it('shows separators readably and quotes only when needed', () => {
    const s = formatCommand(logArgs(500, 500))
    expect(s).toContain('--format=%H%x1f%P')
    expect(s).toContain('--skip 500')
    expect(formatCommand(['show', 'a b'])).toBe("git show 'a b'")
  })

  it('formats dates relative to today', () => {
    const now = new Date(2026, 11, 9, 15, 0)
    expect(shortDate(new Date(2026, 11, 9, 13, 8).getTime() / 1000, now)).toBe('오늘 13:08')
    expect(shortDate(new Date(2026, 11, 8, 9).getTime() / 1000, now)).toBe('어제')
    expect(shortDate(new Date(2026, 1, 2).getTime() / 1000, now)).toBe('2월 2일')
    expect(shortDate(new Date(2025, 2, 4).getTime() / 1000, now)).toBe('2025.3.4')
  })

  it('how long ago, for things kept a long time', () => {
    const now = new Date(2026, 11, 9, 15, 0)
    const at = (y: number, m: number, d: number) => ago(new Date(y, m - 1, d, 9).getTime() / 1000, now)
    expect([at(2026, 12, 9), at(2026, 12, 8), at(2026, 12, 6), at(2026, 11, 18), at(2026, 9, 30), at(2025, 11, 1), ago(0, now)]).toEqual(['오늘 09:00', '어제', '3일 전', '3주 전', '2개월 전', '1년 전', ''])
  })
})
