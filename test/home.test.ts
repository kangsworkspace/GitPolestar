import { afterEach, describe, expect, it } from 'vitest'
import { setHome, shortHome } from '../src/shared/home'

const HOME = '/home/me'

describe('shortHome — 「~」 on screen', () => {
  afterEach(() => setHome(''))

  it('a path under the home folder, and the folder itself', () => {
    setHome(HOME)
    expect(shortHome('/home/me/work/shop-web')).toBe('~/work/shop-web')
    expect(shortHome('/home/me')).toBe('~')
  })

  it('not a neighbour that only starts the same, nor a longer path that holds it', () => {
    setHome(`${HOME}/`)
    for (const p of [`${HOME}2/shop-web`, `${HOME}-old/x`, `${HOME}.bak`, '/Volumes/disk/home/me/x', '/srv/shop-web']) expect(shortHome(p)).toBe(p)
  })

  it('inside a message, every time', () => {
    expect(shortHome("fatal: not a git repository: '/home/me/a b/.git' (from /home/me/x)", HOME)).toBe("fatal: not a git repository: '~/a b/.git' (from ~/x)")
  })

  it('unknown home: as it is', () => expect(shortHome('/home/me/x')).toBe('/home/me/x'))
})
