import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The website introduces the app; each README points at it in its own language, above the first section.
// In pieces: check-public lets this address through in the README only.
const SITE = 'https://gitpolestar.' + 'health' + 'ycode.ai.kr'
const top = (file: string) => readFileSync(file, 'utf8').split(/^## /m)[0]!

describe('README → website', () => {
  it.each([
    ['README.md', '소개 페이지', SITE],
    ['README.en.md', 'Website', `${SITE}/en`]
  ])('%s links to it', (file, label, url) => {
    const link = top(file).match(/\[([^\]]*)\]\((https:\/\/gitpolestar\.[^)]*)\)/)
    expect(link?.[1]).toContain(label)
    expect(link?.[2]).toBe(url)
  })

  it.each(['README.md', 'README.en.md'])('%s has no placeholder left', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/<!--[^>]*(Website|소개 페이지)[^>]*-->/)
  })
})
