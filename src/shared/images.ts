// Pictures the window can draw (SVG is text: it has a diff of its own).
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon' }

export const imageType = (path: string): string | undefined => TYPES[/\.(\w+)$/.exec(path)?.[1].toLowerCase() ?? '']

export interface ImageSide {
  /** Bytes */
  size: number
  /** data: URL; none = too large to show */
  url?: string
}
export interface ImagePair {
  old?: ImageSide
  now?: ImageSide
}

export function byteSize(n: number): string {
  if (n < 1024) return `${n} B`
  return n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
}
