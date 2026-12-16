// The per-repository queue: writes one at a time, reads at once, repositories independent.
//
// M4b (flaky tests): these used to race sleeps against each other (a 40 ms write vs 5 + 20 ms
// reads); a busy machine delayed one timer past another and the order assertions failed. Now each
// task waits on a gate the test opens, so the order is decided by the test, not by the clock.
import { describe, expect, it } from 'vitest'
import { Queues, RepoQueue } from '../src/main/git/queue'

interface Gate {
  open(): void
  started: Promise<void>
}

/** A task that logs `name+` when it starts, waits for its gate, then logs `name-`. */
function gated(log: string[], name: string, fail = false): { task: () => Promise<string>; gate: Gate } {
  let open!: () => void
  let started!: () => void
  const opened = new Promise<void>((r) => (open = r))
  const gate: Gate = { open, started: new Promise<void>((r) => (started = r)) }
  const task = async () => {
    log.push(`${name}+`)
    started()
    await opened
    log.push(`${name}-`)
    if (fail) throw new Error(name)
    return name
  }
  return { task, gate }
}

const tick = () => new Promise((r) => setImmediate(r))

describe('RepoQueue', () => {
  it('runs writes strictly one after another, in order', async () => {
    const q = new RepoQueue()
    const log: string[] = []
    const a = gated(log, 'a')
    const b = gated(log, 'b')
    const c = gated(log, 'c')
    const all = Promise.all([q.write('a', a.task), q.write('b', b.task), q.write('c', c.task)])
    expect(q.state).toEqual({ running: null, waiting: 3 })
    await a.gate.started
    // b and c have not started while a is still running — whatever the clock does.
    await tick()
    expect(log).toEqual(['a+'])
    c.gate.open()
    b.gate.open()
    a.gate.open()
    expect(await all).toEqual(['a', 'b', 'c'])
    expect(log).toEqual(['a+', 'a-', 'b+', 'b-', 'c+', 'c-'])
    expect(q.state).toEqual({ running: null, waiting: 0 })
  })

  it('lets reads run at the same time — with each other and with a write', async () => {
    const q = new RepoQueue()
    const log: string[] = []
    const w = gated(log, 'w')
    const r1 = gated(log, 'r1')
    const r2 = gated(log, 'r2')
    const wp = q.write('w', w.task)
    await w.gate.started
    const reads = Promise.all([q.read(r1.task), q.read(r2.task)])
    // Both reads start while the write is still running.
    await Promise.all([r1.gate.started, r2.gate.started])
    expect(log).toEqual(['w+', 'r1+', 'r2+'])
    r2.gate.open()
    r1.gate.open()
    await reads
    expect(log).not.toContain('w-')
    w.gate.open()
    await wp
    expect(log.at(-1)).toBe('w-')
  })

  it('a failed write does not block the next one', async () => {
    const q = new RepoQueue()
    const log: string[] = []
    const a = gated(log, 'a', true)
    const b = gated(log, 'b')
    const ap = q.write('a', a.task)
    const bp = q.write('b', b.task)
    a.gate.open()
    b.gate.open()
    await expect(ap).rejects.toThrow('a')
    expect(await bp).toBe('b')
    expect(log).toEqual(['a+', 'a-', 'b+', 'b-'])
  })

  it('reports running / waiting to listeners', async () => {
    const q = new RepoQueue()
    const seen: string[] = []
    q.onChange((s) => seen.push(`${s.running ?? '-'}/${s.waiting}`))
    await Promise.all([q.write('push', () => tick()), q.write('fetch', () => tick())])
    expect(seen).toEqual(['-/1', '-/2', 'push/1', '-/1', 'fetch/0', '-/0'])
    expect(q.busy).toBe(false)
  })
})

describe('Queues', () => {
  it('different repositories do not wait for each other', async () => {
    const qs = new Queues()
    const log: string[] = []
    const a = gated(log, 'a')
    const b = gated(log, 'b')
    const ap = qs.get('/r/shop-web').write('a', a.task)
    const bp = qs.get('/r/shop-api').write('b', b.task)
    // b starts and ends while a (another repository) is still running.
    await Promise.all([a.gate.started, b.gate.started])
    b.gate.open()
    await bp
    expect(log).toEqual(['a+', 'b+', 'b-'])
    a.gate.open()
    await ap
    expect(log).toEqual(['a+', 'b+', 'b-', 'a-'])
    expect(qs.get('/r/shop-web')).toBe(qs.get('/r/shop-web'))
  })
})
