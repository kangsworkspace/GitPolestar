// A picture that changed: what it was and what it is, for the diff view (0.1.13).
import { lstat, readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { imageType, type ImagePair, type ImageSide } from '../../shared/images'
import type { DiffReq } from '../../shared/types'
import { runGit } from './runGit'

/** Larger ones are told by their size only. */
const MAX = 12 * 1024 * 1024
const isHash = (h: string) => /^[0-9a-f]{4,64}$/i.test(h)

export async function readImages(root: string, req: DiffReq): Promise<ImagePair> {
  const from = ('from' in req && req.from) || req.path
  if (!imageType(req.path) || !imageType(from)) return {}
  const at = async (spec: string, path: string): Promise<ImageSide | undefined> => {
    const n = await runGit(root, ['cat-file', '-s', `${spec}:${path}`], { quiet: true })
    if (n.code !== 0) return undefined
    const size = Number(n.stdout.trim())
    if (size > MAX) return { size }
    const r = await runGit(root, ['cat-file', 'blob', `${spec}:${path}`], { quiet: true, raw: true })
    return r.code === 0 ? side(path, r.raw!) : undefined
  }
  const onDisk = async (): Promise<ImageSide | undefined> => {
    const full = resolve(root, req.path)
    const rel = relative(root, full)
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('.git')) return undefined
    const st = await lstat(full).catch(() => null)
    if (!st?.isFile()) return undefined
    return st.size > MAX ? { size: st.size } : side(req.path, await readFile(full))
  }
  const both = async (a: Promise<ImageSide | undefined> | undefined, b: Promise<ImageSide | undefined>): Promise<ImagePair> => {
    const [old, now] = await Promise.all([a, b])
    return { old, now }
  }
  switch (req.kind) {
    case 'commit': {
      const h = req.at ?? req.hash
      return isHash(h) ? both(at(`${h}^1`, from), at(h, req.path)) : {}
    }
    case 'work':
      if (req.untracked) return both(undefined, onDisk())
      return req.staged ? both(at('HEAD', from), at('', req.path)) : both(at('', req.path), onDisk())
    case 'against':
      return isHash(req.hash) ? both(at(req.hash, from), onDisk()) : {}
    case 'range': {
      if (!isHash(req.base) || !isHash(req.tip)) return {}
      const base = (await runGit(root, ['merge-base', req.base, req.tip], { quiet: true })).stdout.trim()
      return both(base ? at(base, req.path) : undefined, at(req.tip, req.path))
    }
  }
}

const side = (path: string, b: Buffer): ImageSide => ({ size: b.length, url: `data:${imageType(path)};base64,${b.toString('base64')}` })
