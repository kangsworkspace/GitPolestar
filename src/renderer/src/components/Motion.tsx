import { useId } from 'react'
import type { MotionKind } from '@shared/motion'
import { motionInfo } from '@shared/motion'
import { t } from '@shared/i18n'
import { tipAttrs } from '../tip'
import '../motion.css'

// 별자리 움직임 (M4c): the drawings from scripts/brand-assets.mjs, the motion from motion.css.
const RAW = import.meta.glob<string>('../assets/brand/fx/*.svg', { query: '?raw', import: 'default', eager: true })
const FX: Record<string, string> = Object.fromEntries(Object.entries(RAW).map(([p, s]) => [p.replace(/^.*\/|\.svg$/g, ''), s]))

/**
 * One motion, played once when it mounts — give it a new `key` to play it again. Gradient ids are
 * made unique per copy (the same reason as Scene). `loop` = keep going (fetch / pull in progress).
 */
export function Motion({ kind, size = 'sm', loop, className }: { kind: MotionKind; size?: 'sm' | 'xs'; loop?: boolean; className?: string }) {
  const uid = useId().replace(/[^\w-]/g, '')
  const svg = FX[kind] ?? ''
  return (
    <span
      className={['fx-slot', size === 'xs' && 'xs', loop && 'loop', className].filter(Boolean).join(' ')}
      aria-hidden="true"
      title={undefined}
      data-motion-kind={kind}
      dangerouslySetInnerHTML={{ __html: svg.replace(/(id="|url\(#)(sc-[\w-]+)/g, `$1$2-${uid}`) }}
    />
  )
}

export const motionWords = (k: MotionKind) => motionInfo(k).words

/** 충돌 예상 mark for labels and the sidebar: two tiny stars leaning together, a dashed pull between. */
export function ClashMark({ title }: { title: string }) {
  // The card's title already says 「충돌 예상」: its note keeps only who with and how many files.
  const mark = t('predict.mark')
  const note = title === mark ? undefined : title.startsWith(`${mark} · `) ? title.slice(mark.length + 3) : title
  return (
    // title="": the label it sits on has a native tooltip of its own, which would come up over the card.
    <span className="clashmark" title="" role="img" aria-label={title} {...tipAttrs({ title: mark, does: t('tip.clash'), note, fx: 'approach' })}>
      <svg viewBox="0 0 24 16" fill="none" strokeLinecap="round">
        <path className="p" d="M8.5 8H15.5" stroke="currentColor" strokeWidth="1.8" strokeDasharray="1.4 1.6" />
        <path d="M5 3.2Q6 7 9.8 8Q6 9 5 12.8Q4 9 0.2 8Q4 7 5 3.2Z" fill="var(--sc-l0)" stroke="var(--sc-ink)" strokeWidth="0.8" />
        <path d="M19 3.2Q20 7 23.8 8Q20 9 19 12.8Q18 9 14.2 8Q18 7 19 3.2Z" fill="var(--sc-l1)" stroke="var(--sc-ink)" strokeWidth="0.8" />
      </svg>
    </span>
  )
}
