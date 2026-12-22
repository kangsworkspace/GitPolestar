// The working folder is looked at while the window can be seen. Through the app: test/e2e-follow.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EVERY_MS, followFiles, nextLook } from '../src/renderer/src/follow'

class Doc extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible'
  turn(v: DocumentVisibilityState) {
    this.visibilityState = v
    this.dispatchEvent(new Event('visibilitychange'))
  }
}
const as = (d: Doc) => d as unknown as Document

describe('followFiles', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('a slow look makes the next one wait: at most 1/20 of the time', () => {
    expect(nextLook(20)).toBe(EVERY_MS)
    expect(nextLook(700)).toBe(14_000)
  })

  it('looks while visible, stops while hidden, and at once when seen again', async () => {
    const d = new Doc()
    const look = vi.fn(async () => undefined)
    const stop = followFiles(look, as(d))
    await vi.advanceTimersByTimeAsync(EVERY_MS * 3)
    expect(look).toHaveBeenCalledTimes(3)
    d.turn('hidden')
    await vi.advanceTimersByTimeAsync(EVERY_MS * 10)
    expect(look).toHaveBeenCalledTimes(3)
    d.turn('visible')
    await vi.advanceTimersByTimeAsync(1)
    expect(look).toHaveBeenCalledTimes(4)
    stop()
    d.turn('visible')
    await vi.advanceTimersByTimeAsync(EVERY_MS * 3)
    expect(look).toHaveBeenCalledTimes(4)
  })

  it('one at a time, waits by how long it took, and a failed look is not the last', async () => {
    const d = new Doc()
    let n = 0
    const stop = followFiles(async () => {
      n++
      await new Promise((r) => setTimeout(r, 1000))
      throw new Error('gone')
    }, as(d))
    await vi.advanceTimersByTimeAsync(EVERY_MS + 500)
    d.turn('visible')
    await vi.advanceTimersByTimeAsync(400)
    expect(n).toBe(1)
    await vi.advanceTimersByTimeAsync(19_000)
    expect(n).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(n).toBe(2)
    stop()
  })
})
