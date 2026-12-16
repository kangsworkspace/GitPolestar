import { afterEach, describe, expect, it } from 'vitest'
import { hasCredential, redact } from '../src/shared/redact'
import { onCommand, runGit } from '../src/main/git/runGit'
import type { CommandRecord } from '../src/shared/types'
import { cleanup, git, repo } from './helpers/repo'

// Made here, never a real one — and split, so the published file itself holds no token shape.
const TOKEN = 'gh' + 'p_' + 'a1B2'.repeat(9)

afterEach(cleanup)

describe('토큰 가림', () => {
  it('address credentials and token shapes → ***; ssh and plain addresses stay', () => {
    expect(redact(`https://mina:${TOKEN}@github.com/shop/shop-web.git`)).toBe('https://***@github.com/shop/shop-web.git')
    expect(redact(`https://${TOKEN}@github.com/x.git`)).toBe('https://***@github.com/x.git')
    expect(redact(`token ${TOKEN} is bad`)).toBe('token *** is bad')
    expect(redact('git@github.com:shop/shop-web.git')).toBe('git@github.com:shop/shop-web.git')
    expect(redact('https://github.com/@mina/x')).toBe('https://github.com/@mina/x')
    expect(redact('see https://github.com/a/b and mail mina@shop-web.test')).toBe('see https://github.com/a/b and mail mina@shop-web.test')
    expect(hasCredential('https://mina:pw@github.com/a.git')).toBe(true)
    expect(hasCredential('https://github.com/a.git')).toBe(false)
  })

  it('the command record and the failure text of a real git run carry no token', async () => {
    const d = repo()
    const seen: CommandRecord[] = []
    const off = onCommand((r) => seen.push(r))
    const url = `https://mina:${TOKEN}@127.0.0.1:1/shop-web.git`
    git(d, 'remote', 'add', 'origin', url)
    const r = await runGit(d, ['ls-remote', url], { timeoutMs: 8000 })
    off()
    expect(r.code).not.toBe(0)
    expect(r.stderr).not.toContain(TOKEN)
    expect(JSON.stringify(seen)).not.toContain(TOKEN)
    expect(seen.some((s) => s.args.some((a) => a.includes('***@127.0.0.1')))).toBe(true)
  })
})
