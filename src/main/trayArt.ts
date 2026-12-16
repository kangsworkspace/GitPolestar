// Menu bar icon frames (M5) on raw BGRA pixels — no Electron here, so test/tray.test.ts checks them.
// The icon is a template image: macOS only reads the alpha channel and paints it in the menu bar's
// colour. So 「반짝임」 is a second frame with less alpha, and the 「주의 점」 is a filled dot (alpha 255)
// in the top-right corner with a clear ring around it so it reads apart from the stars.

/** A copy with every pixel's alpha times `k` (0…1). */
export function dimBitmap(bgra: Buffer, k: number): Buffer {
  const out = Buffer.from(bgra)
  for (let i = 3; i < out.length; i += 4) out[i] = Math.round(out[i] * k)
  return out
}

/** A copy with a dot in the top-right corner (radius ≈ 17 % of the width) and a clear ring around it. */
export function dotBitmap(bgra: Buffer, w: number, h: number): Buffer {
  const out = Buffer.from(bgra)
  const r = Math.max(2, w * 0.17)
  const ring = Math.max(1, w * 0.07)
  const cx = w - r - 0.5
  const cy = r + 0.5
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      if (d > r + ring) continue
      const i = (y * w + x) * 4
      if (d <= r) {
        out[i] = 0
        out[i + 1] = 0
        out[i + 2] = 0
        out[i + 3] = 255
      } else out[i + 3] = 0
    }
  }
  return out
}

/** Which frame to show: plain · dim (busy blink) · dot · dot + dim. */
export type TrayFrame = 'plain' | 'dim' | 'dot' | 'dot-dim'

export function trayFrame(s: { busy: boolean; alert: boolean; blink: boolean }): TrayFrame {
  if (s.alert) return s.busy && s.blink ? 'dot-dim' : 'dot'
  return s.busy && s.blink ? 'dim' : 'plain'
}
