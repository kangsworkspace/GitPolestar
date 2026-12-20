// 업데이트 without a network: the states (shared/update.ts) and when the app looks and downloads (main/update.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Updates, type UpdateEngine } from '../src/main/update'
import { nextUpdate, progressText, type UpdateEvent, type UpdateState } from '../src/shared/update'

const run = (s: UpdateState, ...es: UpdateEvent[]): UpdateState => es.reduce(nextUpdate, s)
const idle: UpdateState = { phase: 'idle' }
const look: UpdateEvent = { type: 'check', manual: false }
const asked: UpdateEvent = { type: 'check', manual: true }
/** Found with 자동 업데이트 off: nothing is downloaded. */
const found: UpdateEvent = { type: 'available', version: '0.1.9', download: false }
/** Found with it on: the engine goes on to download. */
const taken: UpdateEvent = { type: 'available', version: '0.1.9', download: true }
const press: UpdateEvent = { type: 'download' }
const half: UpdateEvent = { type: 'progress', percent: 50, transferred: 56_000_000, total: 112_000_000 }
const zero = { percent: 0, transferred: 0, total: 0 }
const there: UpdateState = { phase: 'available', version: '0.1.9' }

describe('update states', () => {
  it('found → the button; pressed → downloading with progress → ready, only once macOS accepted it', () => {
    expect(run(idle, look, found)).toEqual(there)
    expect(run(idle, asked, found)).toEqual(there)
    expect(run(idle, look, found, press)).toEqual({ phase: 'downloading', version: '0.1.9', manual: true, ...zero })
    expect(run(idle, look, found, press, half)).toEqual({ phase: 'downloading', version: '0.1.9', manual: true, percent: 50, transferred: 56_000_000, total: 112_000_000 })
    expect(run(idle, look, found, press, half, { type: 'staged' })).toEqual({ phase: 'ready', version: '0.1.9' })
    // Nothing is ready, or moving, that was not asked for.
    expect(run(idle, look, found, { type: 'staged' })).toEqual(there)
    expect(run(idle, look, found, half)).toEqual(there)
    expect(run(idle, press)).toEqual(idle)
    expect(run(idle, { type: 'staged' })).toEqual(idle)
  })
  it('자동 업데이트 on: found goes straight to downloading, as its own', () => {
    expect(run(idle, look, taken)).toEqual({ phase: 'downloading', version: '0.1.9', manual: false, ...zero })
    expect(run(idle, look, taken, half, { type: 'staged' })).toEqual({ phase: 'ready', version: '0.1.9' })
    // Turned on while the button is up: the next look takes it.
    expect(run(there, look, taken)).toEqual({ phase: 'downloading', version: '0.1.9', manual: false, ...zero })
  })
  it('a download that fails or is canceled goes back to the button; only a failure leaves a word for 설정', () => {
    expect(run(there, press, half, { type: 'failed' })).toEqual({ ...there, last: 'failed' })
    expect(run(there, press, half, { type: 'canceled' })).toEqual(there)
    expect(run(idle, look, taken, { type: 'failed' })).toEqual({ ...there, last: 'failed' })
    // Pressing again starts from nothing; looking again keeps the button and drops the word.
    expect(run(there, press, { type: 'failed' }, press)).toEqual({ phase: 'downloading', version: '0.1.9', manual: true, ...zero })
    expect(run(there, press, { type: 'failed' }, look, found)).toEqual(there)
    // A look that finds nothing or fails while the button is up changes nothing.
    for (const e of [{ type: 'none' }, { type: 'failed' }, { type: 'canceled' }] as UpdateEvent[]) expect(run(there, look, e)).toEqual(there)
    // A newer one found meanwhile.
    expect(run(there, look, { ...found, version: '0.2.0' })).toEqual({ phase: 'available', version: '0.2.0' })
  })
  it('a look that finds nothing or fails says nothing; one that was asked for answers', () => {
    expect(run(idle, look, { type: 'none' })).toEqual(idle)
    expect(run(idle, look, { type: 'failed' })).toEqual(idle)
    expect(run(idle, look, { type: 'canceled' })).toEqual(idle)
    expect(run(idle, asked, { type: 'none' })).toEqual({ phase: 'idle', last: 'latest' })
    expect(run(idle, asked, { type: 'failed' })).toEqual({ phase: 'idle', last: 'failed' })
    // Asked while an automatic one runs: it answers too. The next automatic one clears the answer.
    expect(run(idle, look, asked, { type: 'none' })).toEqual({ phase: 'idle', last: 'latest' })
    expect(run(idle, asked, { type: 'none' }, look, { type: 'none' })).toEqual(idle)
  })
  it('progress stays between 0 and 100, and a download is not started twice', () => {
    const d = run(there, press)
    expect(run(d, { type: 'progress', percent: 140, transferred: 9, total: 9 })).toMatchObject({ percent: 100 })
    expect(run(d, { type: 'progress', percent: Number.NaN, transferred: 0, total: 0 })).toMatchObject({ percent: 0 })
    expect(run(d, half, press)).toMatchObject({ percent: 50 })
    expect(run(d, half, taken)).toMatchObject({ percent: 50, manual: true })
    expect(run(d, half, look)).toMatchObject({ phase: 'downloading', percent: 50 })
  })
  it('ready stays ready, off stays off', () => {
    const ready: UpdateState = { phase: 'ready', version: '0.1.9' }
    for (const e of [look, asked, found, taken, press, half, { type: 'none' }, { type: 'failed' }, { type: 'canceled' }] as UpdateEvent[]) {
      expect(nextUpdate(ready, e)).toBe(ready)
      expect(nextUpdate({ phase: 'off' }, e)).toEqual({ phase: 'off' })
    }
  })
  it('how far, in words', () => {
    expect(progressText({ percent: 43.6, transferred: 49_400_000, total: 112_000_000 })).toBe('44% · 49 / 112 MB')
    expect(progressText(zero)).toBe('0%')
  })
})

describe('when it looks, and when it downloads', () => {
  let tell: (e: UpdateEvent) => void
  const mocks = () => ({ check: vi.fn<(download: boolean) => void>(), download: vi.fn<() => void>(), cancel: vi.fn<() => void>(() => tell({ type: 'canceled' })), restart: vi.fn<() => void>() })
  let engine: UpdateEngine & ReturnType<typeof mocks>
  let seen: UpdateState[]
  const load = vi.fn(async () => engine as UpdateEngine)
  const HOUR = 3600_000
  beforeEach(() => {
    vi.useFakeTimers()
    load.mockClear()
    seen = []
    engine = { ...mocks(), on: (f) => (tell = f) }
  })
  afterEach(() => vi.useRealTimers())
  const make = (can = true): Updates => new Updates(can ? load : null, (s) => seen.push(s))

  it('off (the default): looks a little after the start and every few hours, and never downloads by itself', async () => {
    const u = make()
    u.start(false)
    expect(load).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(engine.check.mock.calls).toEqual([[false]])
    tell({ type: 'none' })
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    // The second one never ended, so nothing was started on top of it.
    expect(engine.check).toHaveBeenCalledTimes(2)
    tell({ type: 'failed' })
    await vi.advanceTimersByTimeAsync(4 * HOUR)
    expect(engine.check).toHaveBeenCalledTimes(3)
    tell(found)
    expect(u.get()).toEqual(there)
    // It goes on looking while the button is up (a newer one may come), still without downloading.
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(engine.check.mock.calls.every(([d]) => d === false)).toBe(true)
    expect(engine.download).not.toHaveBeenCalled()
    expect(load).toHaveBeenCalledTimes(1)
    u.stop()
  })
  it('the button downloads, × stops it and the button is back', async () => {
    const u = make()
    u.download()
    u.cancel()
    expect(load).not.toHaveBeenCalled()
    await u.check(true)
    u.download()
    expect(engine.download).not.toHaveBeenCalled()
    tell(found)
    u.download()
    u.download()
    expect(engine.download).toHaveBeenCalledTimes(1)
    tell(half)
    expect(u.get()).toMatchObject({ phase: 'downloading', manual: true, percent: 50 })
    u.cancel()
    expect(engine.cancel).toHaveBeenCalledTimes(1)
    expect(u.get()).toEqual(there)
    u.cancel()
    expect(engine.cancel).toHaveBeenCalledTimes(1)
    u.download()
    tell({ type: 'failed' })
    expect(u.get()).toEqual({ ...there, last: 'failed' })
    expect(seen.map((s) => s.phase)).toEqual(['checking', 'available', 'downloading', 'downloading', 'available', 'downloading', 'available'])
  })
  it('on: what is found is downloaded at once', async () => {
    const u = make()
    u.start(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(engine.check.mock.calls).toEqual([[true]])
    tell(taken)
    expect(u.get()).toMatchObject({ phase: 'downloading', manual: false })
    expect(engine.download).not.toHaveBeenCalled()
    u.stop()
  })
  it('turning it on looks now and takes what the button offered; turning it off stops its own download, not one that was asked for', async () => {
    const u = make()
    u.start(false)
    await u.check(true)
    tell(found)
    u.setAuto(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.check.mock.calls).toEqual([[false], [true]])
    tell(taken)
    u.setAuto(false)
    expect(engine.cancel).toHaveBeenCalledTimes(1)
    expect(u.get()).toEqual(there)
    u.download()
    u.setAuto(true)
    u.setAuto(false)
    expect(engine.cancel).toHaveBeenCalledTimes(1)
    expect(u.get()).toMatchObject({ phase: 'downloading', manual: true })
    u.stop()
  })
  it('restarts only when asked, and only when ready; then it stops looking', async () => {
    const u = make()
    u.start(false)
    await u.check(true)
    u.restart()
    tell(found)
    u.download()
    u.restart()
    expect(engine.restart).not.toHaveBeenCalled()
    tell({ type: 'staged' })
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(engine.check).toHaveBeenCalledTimes(1)
    expect(engine.restart).not.toHaveBeenCalled()
    u.restart()
    expect(engine.restart).toHaveBeenCalledTimes(1)
    expect(seen.map((s) => s.phase)).toEqual(['checking', 'available', 'downloading', 'ready'])
    u.stop()
  })
  it('a copy that cannot update: off, and nothing ever runs', async () => {
    const u = make(false)
    u.start(true)
    u.setAuto(false)
    u.setAuto(true)
    await u.check(true)
    u.download()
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
