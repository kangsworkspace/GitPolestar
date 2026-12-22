// Edits in the working folder don't touch .git, so the watcher says nothing about them. While the window can
// be seen — beside a terminal or an editor, with or without the focus — the files are looked at now and then.

/** The shortest wait between two looks. */
export const EVERY_MS = 3000
/** On a big repository one look takes long: it may use at most 1/20 of the time. */
const SHARE = 20

export const nextLook = (tookMs: number): number => Math.max(EVERY_MS, tookMs * SHARE)

/** Look again and again while the page is visible (macOS: not minimised, not fully covered); at once when it comes into view. Returns the way out. */
export function followFiles(look: () => Promise<void>, doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> = document): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let looking = false
  let done = false
  const wait = (ms: number) => {
    clearTimeout(timer)
    if (!done && doc.visibilityState === 'visible') timer = setTimeout(() => void go(), ms)
  }
  const go = async () => {
    if (looking) return
    looking = true
    const from = performance.now()
    await look().catch(() => undefined)
    looking = false
    wait(nextLook(performance.now() - from))
  }
  const seen = () => wait(0)
  doc.addEventListener('visibilitychange', seen)
  wait(EVERY_MS)
  return () => {
    done = true
    clearTimeout(timer)
    doc.removeEventListener('visibilitychange', seen)
  }
}
