// The app's themes (./themes) are Paints: colours, put on the one shape of design.ts.
// Token names: c.* colours, L lanes, g.* graph.
// Components never hard-code colours or sizes — they read CSS variables produced by toCssVars().

export type EdgeStyle =
  /** In-lane straight, leaves the dot horizontally and bends with g.radius (v2 recommended). */
  | 'round'
  /** S curve inside one row (v1). */
  | 'curve'
  /** Plain diagonal. */
  | 'straight'

export type DotStyle =
  /** v2: commit = filled, merge = hollow ring, HEAD = accent outer ring. */
  | 'v2'
  /** v1: commit = hollow ring, merge = small filled dot. */
  | 'v1'

export interface ThemeColors {
  /** List / window background */
  bg: string
  /** Panel (sidebar, detail) */
  p1: string
  /** Hover, active tab */
  p2: string
  /** Selection */
  p3: string
  /** 1px borders */
  line: string
  /** Body text */
  ink: string
  /** Secondary text */
  ink2: string
  /** Dim text */
  mute: string
  /** Title bar, command line, status bar */
  chrome: string
  /** Accent fill (HEAD, selection bar, primary button) */
  acc: string
  /** Accent used as text colour */
  accT: string
  /** Text on accent fill */
  accI: string
  ok: string
  warn: string
  err: string
  /** Drop shadow colour for floating things */
  shadow: string
}

export interface GraphTokens {
  /** Row height (px). Also the list row height. */
  rh: number
  /** Distance between lanes (px) */
  lane: number
  /** Line width (px) */
  lw: number
  /** Commit dot radius (px) */
  dot: number
  /** Corner radius for 'round' edges (px) */
  radius: number
  edge: EdgeStyle
  dots: DotStyle
  /** Gap between the dot and the accent HEAD ring (px) */
  headGap: number
}

export interface ThemeMetrics {
  /** Base font size (px) */
  fs: number
  fsSm: number
  fsXs: number
  sans: string
  mono: string
  /** Spacing scale (px), index = step: --sp-1 … */
  space: number[]
  /** Small radius (chips) / medium (buttons, rows) / large (cards, windows) */
  rSm: number
  rMd: number
  rLg: number
  /** Border width */
  bw: number
  /** Accent bar width on the selected row / chip lane bar */
  bar: number
  icon: number
  /** Icon stroke width (viewBox 24) */
  iconStroke: number
  iconSm: number
  /** Fixed chrome heights */
  hTitle: number
  hTool: number
  hHead: number
  hCmd: number
  hStatus: number
  hControl: number
  hChip: number
  /** Sidebar item height */
  hItem: number
  /** File row min height */
  hFile: number
  /** Default width of the refs column inside the list */
  refCol: number
  authorCol: number
  dateCol: number
  hashCol: number
  /** Max chip width */
  chipMax: number
  /** Left inset of the title bar for the macOS traffic lights (structure, but kept as a token) */
  trafficInset: number
  /** Opacity for disabled controls */
  offOpacity: number
}

/** Chip (이름표) shape — the biggest single carrier of a skin's character. */
export type ChipStyle = 'tint' | 'outline' | 'solid' | 'bracket' | 'dot'
/** Toolbar button shape. */
export type ToolStyle = 'inline' | 'stacked' | 'icon' | 'text' | 'segment'
/** flat = panes share borders; cards = panes float with gaps on the chrome colour (노을). */
export type PanelLayout = 'flat' | 'cards'
/**
 * Texture blocks (「질감」). Each is one CSS block keyed by a class on <html>.
 * paper: grain · scan: CRT lines + glow text · glow: glowing graph · deep: water light ·
 * warm: sunset chrome · focus: thick accent outlines
 */
export type Texture = 'paper' | 'scan' | 'glow' | 'deep' | 'warm' | 'focus'

/** Colours of the archived cat scenes (--cat-*). Defaults are derived from the skin's colours. */
export interface CatColors {
  body: string
  ink: string
  light: string
  eye: string
  mark: string
  acc: string
  line: string
  shadow: string
  y1: string
  y2: string
  ok: string
  err: string
  sweat: string
}

/**
 * Colours of the brand scenes (--sc-*): 별자리 (브랜드 컨셉, 결정 2026-12-13) — empty · busy · success · conflict,
 * drawn by scripts/brand-assets.mjs into assets/brand/. Defaults are derived from the skin (base.ts);
 * light skins set their own so stars stay gold, not brown.
 */
export interface SceneColors {
  /** Outlines (star edges, telescope) */
  ink: string
  /** Constellation lines between stars */
  line: string
  /** Star dust, dashed 「not yet」 stars */
  mute: string
  /** Star fill */
  star: string
  /** Halo behind bright stars */
  glow: string
  /** Soft patch of night sky behind each scene (carries its own alpha) */
  sky: string
  /** The polestar (= HEAD) and the comet */
  acc: string
  /** Two lane colours: telescope tube, the two meteors */
  l0: string
  l1: string
  ok: string
  err: string
  /** Hot core of the collision */
  lamp: string
  /** Highlight (glints) */
  f1: string
  /** Telescope parts */
  f2: string
  f3: string
  /** Ground shadow */
  sh: string
}

/**
 * Colours of the polestar on the graph (--pole-*, 결정 2026-12-19): a blue body, white light around it.
 * On a light theme white cannot glow on the page, so there the light is a white rim and a blue haze.
 */
export interface PoleColors {
  /** Body, at the four points */
  tip: string
  /** Body, half-way in */
  mid: string
  /** Hot centre */
  core: string
  /** Light around the star: close to it, and half-way out (each carries its own alpha; it ends in nothing) */
  halo: string
  halo2: string
  /** Thin line around the body */
  rim: string
  /** The four short rays between the points */
  ray: string
  /** 바뀐 파일 띠: the same blue as a strip, and what is written on it (4.5:1 or more) */
  band: string
  bandI: string
}

/**
 * How the graph carries the brand (별자리): HEAD drawn as the polestar, tags as bright stars.
 * 'ring' · 'plain' are the pre-brand shapes (lane dot + accent ring, tags not marked).
 */
export interface GraphMarks {
  head: 'ring' | 'polestar'
  tag: 'plain' | 'star'
}

/** Look tokens beyond colour and size. All have defaults (base.ts). */
export interface ThemeLook {
  /** Font for commit messages and titles (종이: 명조) */
  display: string
  /** Fill of hollow commit dots — must be opaque (유리: bg is translucent) */
  dotBg: string
  chip: ChipStyle
  tool: ToolStyle
  layout: PanelLayout
  fx: Texture[]
  /** Command-line prompt glyph */
  prompt: string
  /** Archived cat scenes (assets/archive/cat). Kept so the cat can come back; the app draws stars now. */
  cat: CatColors
  scene: SceneColors
  pole: PoleColors
  marks: GraphMarks
}

/** What a skin file writes: any subset; the rest comes from defaults. */
export type LookInput = Partial<Omit<ThemeLook, 'cat' | 'scene' | 'pole' | 'marks'>> & {
  cat?: Partial<CatColors>
  scene?: Partial<SceneColors>
  pole?: Partial<PoleColors>
  marks?: Partial<GraphMarks>
}

/**
 * What a theme of the app (themes/) is: colours and nothing else — design.ts holds the shape for all of them.
 * (theme/archive keeps whole `Theme`s from when every skin had its own shape.)
 */
export interface Paint {
  id: string
  mode: 'dark' | 'light'
  c: ThemeColors
  L: string[]
  cat?: Partial<CatColors>
  scene?: Partial<SceneColors>
  pole?: Partial<PoleColors>
}

export interface Theme {
  /** Its name and one line about it are `theme.<id>.name` · `.note` in src/locales */
  id: string
  mode: 'dark' | 'light'
  c: ThemeColors
  /** Lane colours, in order. Any length ≥ 1. */
  L: string[]
  g: GraphTokens
  m: ThemeMetrics
  /** Show the short-hash column (dense skins) */
  showHash?: boolean
  /** Look beyond colour/size. Optional: older skins pass with the defaults. */
  look?: LookInput
  /** Only the files in theme/archive carry it now (the app no longer groups). */
  group?: 'legacy'
}
