// 자동 업데이트 without a network: the states (shared/update.ts) and when the app looks (main/update.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Updates, type UpdateEngine } from '../src/main/update'
import { nextUpdate, type UpdateEvent, type UpdateState } from '../src/shared/update'

const run = (s: UpdateState, ...es: UpdateEvent[]): UpdateState => es.reduce(nextUpdate, s)
const idle: UpdateState = { phase: 'idle' }
const auto: UpdateEvent = { type: 'check', manual: false }
const asked: UpdateEvent = { type: 'check', manual: true }
const found: UpdateEvent = { type: 'available', version: '0.1.9' }

describe('update states', () => {
  it('found → downloading → ready, and ready only once macOS accepted it', () => {
    expect(run(idle, auto, found)).toEqual({ phase: 'downloading', version: '0.1.9', manual: false })
    expect(run(idle, auto, found, { type: 'staged' })).toEqual({ phase: 'ready', version: '0.1.9' })
    expect(run(idle, { type: 'staged' })).toEqual(idle)
    expect(run(idle, auto, { type: 'staged' })).toEqual({ phase: 'checking', manual: false })
  })
  it('an automatic check that finds nothing or fails says nothing; one that was asked for answers', () => {
    expect(run(idle, auto, { type: 'none' })).toEqual(idle)
    expect(run(idle, auto, { type: 'failed' })).toEqual(idle)
    expect(run(idle, auto, found, { type: 'failed' })).toEqual(idle)
    expect(run(idle, asked, { type: 'none' })).toEqual({ phase: 'idle', last: 'latest' })
    expect(run(idle, asked, found, { type: 'failed' })).toEqual({ phase: 'idle', last: 'failed' })
    // Asked while an automatic one runs: it answers too. The next automatic one clears the answer.
    expect(run(idle, auto, asked, { type: 'none' })).toEqual({ phase: 'idle', last: 'latest' })
    expect(run(idle, asked, { type: 'none' }, auto, { type: 'none' })).toEqual(idle)
  })
  it('ready stays ready, off stays off', () => {
    const ready: UpdateState = { phase: 'ready', version: '0.1.9' }
    for (const e of [auto, asked, found, { type: 'none' }, { type: 'failed' }, { type: 'canceled' }] as UpdateEvent[]) {
      expect(nextUpdate(ready, e)).toBe(ready)
      expect(nextUpdate({ phase: 'off' }, e)).toEqual({ phase: 'off' })
    }
  })
})

describe('when it looks', () => {
  let tell: (e: UpdateEvent) => void
  let engine: UpdateEngine
  let seen: UpdateState[]
  const load = vi.fn(async () => engine)
  const HOUR = 3600_000
  beforeEach(() => {
    vi.useFakeTimers()
    load.mockClear()
    seen = []
    engine = { check: vi.fn(), cancel: vi.fn(() => tell({ type: 'canceled' })), restart: vi.fn(), on: (f) => (tell = f) }
  })
  afterEach(() => vi.useRealTimers())
  const make = (can = true): Updates => new Updates(can ? load : null, (s) => seen.push(s))

  it('a little after the start, then every few hours', async () => {
    const u = make()
    u.start(true)
    expect(load).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(engine.check).toHaveBeenCalledTimes(1)
    tell({ type: 'none' })
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    // The second one never ended, so nothing was started on top of it.
    expect(engine.check).toHaveBeenCalledTimes(2)
    tell({ type: 'failed' })
    await vi.advanceTimersByTimeAsync(4 * HOUR)
    expect(engine.check).toHaveBeenCalledTimes(3)
    expect(load).toHaveBeenCalledTimes(1)
    u.stop()
  })
  it('off: never by itself, but 「지금 확인」 works', async () => {
    const u = make()
    u.start(false)
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(load).not.toHaveBeenCalled()
    await u.check(true)
    expect(engine.check).toHaveBeenCalledTimes(1)
  })
  it('turning it off stops its own download, not one that was asked for', async () => {
    const u = make()
    u.setAuto(true)
    await vi.advanceTimersByTimeAsync(1)
    tell(found)
    u.setAuto(false)
    expect(engine.cancel).toHaveBeenCalledTimes(1)
    expect(u.get()).toEqual({ phase: 'idle' })
    await u.check(true)
    tell(found)
    u.setAuto(true)
    u.setAuto(false)
    expect(engine.cancel).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(engine.check).toHaveBeenCalledTimes(2)
  })
  it('restarts only when asked, and only when ready; then it stops looking', async () => {
    const u = make()
    u.start(true)
    await u.check(true)
    u.restart()
    tell(found)
    u.restart()
    expect(engine.restart).not.toHaveBeenCalled()
    tell({ type: 'staged' })
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(engine.check).toHaveBeenCalledTimes(1)
    expect(engine.restart).not.toHaveBeenCalled()
    u.restart()
    expect(engine.restart).toHaveBeenCalledTimes(1)
    expect(seen.map((s) => s.phase)).toEqual(['checking', 'downloading', 'ready'])
    u.stop()
  })
  it('a copy that cannot update: off, and nothing ever runs', async () => {
    const u = make(false)
    u.start(true)
    u.setAuto(true)
    await u.check(true)
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect([u.get(), seen, load.mock.calls.length]).toEqual([{ phase: 'off' }, [], 0])
  })
  it('an updater that does not load is a failed check, not a crash', async () => {
    load.mockRejectedValueOnce(new Error('no file'))
    const u = make()
    await u.check(true)
    expect(u.get()).toEqual({ phase: 'idle', last: 'failed' })
  })
})
