// 메뉴 막대 (Tray, M5): the 별자리 template icon. Blinks while a write runs (unless 움직임 줄이기),
// a dot when something stopped (conflict · failure · auto-fetch stopped). Menu: 최근 저장소 · Fetch · 앱 열기.
import { app, Menu, nativeImage, Tray, type NativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { trayItems, type TrayItem, type TrayState } from '../shared/tray'
import { dimBitmap, dotBitmap, trayFrame, type TrayFrame } from './trayArt'

const BLINK_MS = 600

export interface TrayHooks {
  openPath(path: string): void
  fetchAll(): void
  show(): void
  /** true = 움직임 줄이기 (no blinking) */
  reduced(): boolean
}

function trayDir(): string {
  // Packaged: electron-builder copies build/tray to Resources/tray (extraResources).
  // Dev: the project's build/tray — found from the built main file (out/main), since the app path is
  // out/main when Electron is started with that file (test runs).
  const packed = join(process.resourcesPath ?? '', 'tray')
  const dirs = [...(app.isPackaged ? [packed] : []), join(app.getAppPath(), 'build', 'tray'), join(__dirname, '..', '..', 'build', 'tray')]
  return dirs.find((d) => existsSync(join(d, 'trayTemplate@2x.png'))) ?? dirs[0]
}

export function trayFrames(): Record<TrayFrame, NativeImage> | null {
  const file = join(trayDir(), 'trayTemplate@2x.png')
  if (!existsSync(file)) return null
  const src = nativeImage.createFromPath(file)
  if (src.isEmpty()) return null
  // The @2x file: work on its 2x pixels (getSize() alone is in points, half the bitmap).
  const { width, height } = src.getSize(2)
  const bmp = src.toBitmap({ scaleFactor: 2 })
  if (bmp.length !== width * height * 4) {
    src.setTemplateImage(true)
    return { plain: src, dim: src, dot: src, 'dot-dim': src }
  }
  const make = (buf: Buffer) => {
    const img = nativeImage.createFromBitmap(buf, { width, height, scaleFactor: 2 })
    img.setTemplateImage(true)
    return img
  }
  const dot = dotBitmap(bmp, width, height)
  return { plain: make(bmp), dim: make(dimBitmap(bmp, 0.35)), dot: make(dot), 'dot-dim': make(dimBitmap(dot, 0.35)) }
}

export class AppTray {
  private tray: Tray | null = null
  private img: Record<TrayFrame, NativeImage> | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private blink = false
  private frame: TrayFrame | null = null
  state: TrayState = { recent: [], open: [], busy: false, alert: null }

  constructor(
    private hooks: TrayHooks,
    private appName: string
  ) {}

  start(): void {
    this.img = trayFrames()
    if (!this.img) return
    this.tray = new Tray(this.img.plain)
    this.tray.setToolTip(this.appName)
    this.render()
  }

  update(patch: Partial<TrayState>): void {
    const before = JSON.stringify(this.state)
    this.state = { ...this.state, ...patch }
    if (JSON.stringify(this.state) === before) return
    this.render()
  }

  /** The language changed: the same menu with other words. */
  relabel(): void {
    this.render()
  }

  /** What the menu holds now (tests read it through globalThis in test runs). */
  items(): TrayItem[] {
    return trayItems({ ...this.state, home: app.getPath('home') }, this.appName)
  }

  frameNow(): TrayFrame | null {
    return this.frame
  }

  destroy(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.tray?.destroy()
    this.tray = null
  }

  private render(): void {
    if (!this.tray) return
    const blinking = this.state.busy && !this.hooks.reduced()
    if (blinking && !this.timer) {
      this.timer = setInterval(() => {
        this.blink = !this.blink
        this.paint()
      }, BLINK_MS)
    } else if (!blinking && this.timer) {
      clearInterval(this.timer)
      this.timer = null
      this.blink = false
    }
    this.paint()
    this.tray.setContextMenu(
      Menu.buildFromTemplate(
        this.items().map((it) =>
          'separator' in it
            ? { type: 'separator' as const }
            : { label: it.label, enabled: it.enabled !== false, toolTip: it.tip, click: () => this.act(it) }
        )
      )
    )
  }

  private paint(): void {
    if (!this.tray || !this.img) return
    const f = trayFrame({ busy: this.state.busy, alert: !!this.state.alert, blink: this.blink })
    if (f === this.frame) return
    this.frame = f
    this.tray.setImage(this.img[f])
  }

  private act(it: Extract<TrayItem, { action: unknown }>): void {
    const a = it.action
    if (a.type === 'open-path') this.hooks.openPath(a.path)
    else if (a.type === 'fetch-all') this.hooks.fetchAll()
    else if (a.type === 'show') this.hooks.show()
    else app.quit()
  }
}
