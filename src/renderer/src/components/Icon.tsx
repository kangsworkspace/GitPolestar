import { useId } from 'react'
import { DESIGN_ICONS } from '../assets/icons.gen'
import busy from '../assets/brand/busy.svg?raw'
import busySm from '../assets/brand/busy-sm.svg?raw'
import conflict from '../assets/brand/conflict.svg?raw'
import conflictSm from '../assets/brand/conflict-sm.svg?raw'
import empty from '../assets/brand/empty.svg?raw'
import success from '../assets/brand/success.svg?raw'
import successSm from '../assets/brand/success-sm.svg?raw'
import mark from '../assets/brand/mark.svg?raw'

// Line icons: 32 from assets-src/icons/sprite.svg (→ assets/icons.gen.ts, scripts/icons.mjs).
// A few the app needs that the set doesn't have are drawn here on the same 24 grid, same caps.
// Size and stroke come from tokens (.ic → --icon · --icon-sm · --icon-stroke).
const EXTRA = {
  reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7"/><path d="M19.5 4v4h-4"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M9.25 9.25l5.5 5.5M14.75 9.25l-5.5 5.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.75h.01"/>',
  key: '<circle cx="8" cy="12" r="3.75"/><path d="M11.75 12H21M17.5 12v3M20.5 12v2"/>',
  minus: '<path d="M2.25 12L12 10.3L21.75 12L12 13.7Z" fill="currentColor"/>',
  sparkle: '<path d="M12 3.5Q13.2 10.8 20.5 12Q13.2 13.2 12 20.5Q10.8 13.2 3.5 12Q10.8 10.8 12 3.5Z"/>',
  grip: '<path d="M9 6.5h.01M15 6.5h.01M9 12h.01M15 12h.01M9 17.5h.01M15 17.5h.01" stroke-width="2.6"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.6"/>',
  // 계정 (12-14)
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  external: '<path d="M13.5 4.5h6v6M19.5 4.5l-8 8"/><path d="M18 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1H10"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  // 창 틀 (12-15)
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.25M12 18.25v2.25M3.5 12h2.25M18.25 12h2.25M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6"/><circle cx="12" cy="12" r="6.25"/>',
  keyboard: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><path d="M7 10h.01M10.33 10h.01M13.67 10h.01M17 10h.01M8 14h8" stroke-linecap="round"/>',
  contrast: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17Z" fill="currentColor" stroke="none"/>',
  'eye-off': '<path d="M3.5 12S6.5 6.5 12 6.5 20.5 12 20.5 12 17.5 17.5 12 17.5 3.5 12 3.5 12Z"/><path d="M5 19 19 5"/>',
  zoom: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>'
} as const

export const ICONS = { ...DESIGN_ICONS, ...EXTRA }
export type IconName = keyof typeof ICONS

/**
 * One four-pointed star (별자리): + upright, x turned 45°, − its two side points. Filled, so the line
 * only rounds the points (.ic.star). Long and thin on purpose — see test/icons.test.ts.
 */
const STARS: ReadonlySet<IconName> = new Set<IconName>(['x', 'plus', 'minus'])

export function Icon({ name, small, className }: { name: IconName; small?: boolean; className?: string }) {
  return (
    <svg
      className={['ic', small && 'sm', STARS.has(name) && 'star', className].filter(Boolean).join(' ')}
      viewBox="0 0 24 24"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  )
}

// 별자리 (브랜드 컨셉, 결정 2026-12-13). The cat set is kept in assets/archive/cat (not loaded).
// Scenes come from scripts/brand-assets.mjs; size 'sm' (bands · toast) uses the cropped, bolder -sm cut.
const SCENES = { empty, busy, success, conflict } as const
const SCENES_SM: Partial<Record<SceneName, string>> = { busy: busySm, success: successSm, conflict: conflictSm }
export type SceneName = keyof typeof SCENES

/**
 * A brand scene. Colours are theme tokens (--sc-*), size is the `size` class. Gradient ids are made
 * unique per instance: two copies of one scene (band + toast) must not share ids — a hidden copy's
 * gradient would otherwise paint the visible one blank.
 * Motion (twinkle · comet · pop) lives in CSS under prefers-reduced-motion: no-preference.
 */
export function Scene({ scene, size = 'md', className }: { scene: SceneName; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const uid = useId().replace(/[^\w-]/g, '')
  const svg = (size === 'sm' && SCENES_SM[scene]) || SCENES[scene]
  return (
    <span
      className={['scene', `scene-${size}`, `is-${scene}`, className].filter(Boolean).join(' ')}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svg.replace(/(id="|url\(#)(sc-[\w-]+)/g, `$1$2-${uid}`) }}
    />
  )
}

/** App mark — five stars, the top one (= HEAD, the polestar) in the accent. */
export function Mark({ className }: { className?: string }) {
  return <span className={['mark', className].filter(Boolean).join(' ')} aria-hidden="true" dangerouslySetInnerHTML={{ __html: mark }} />
}
