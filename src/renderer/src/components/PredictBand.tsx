import { clashTitle, rangeText, typeWords, type PredictItem, type TargetKind } from '@shared/predict'
import type { WriteAction } from '@shared/commands'
import { t } from '@shared/i18n'
import { preview } from '../actions'
import { predictCommand, usePredict } from '../predict'
import { useStore, type Tab } from '../store'
import { BandArt } from './BandArt'
import { tx } from './Term'

const kindWords = (k: TargetKind): string => t(`predict.kind.${k}`)

/**
 * 「부딪힐 것 같아요」 band (M4c, 충돌 미리 알림): before anything is merged, the app tried the merge in
 * memory (git merge-tree — the repository is not touched) and found files both sides changed in the
 * same place. 미리 풀기 = merge now, into the M4a conflict screen · 파일 보기 · 닫기.
 */
export function PredictBand({ tab, item }: { tab: Tab; item: PredictItem }) {
  const head = tab.refs?.head.branch ?? 'HEAD'
  const open = usePredict((s) => !!s.repos[tab.root]?.files)
  const toggle = usePredict((s) => s.toggleFiles)
  const later = usePredict((s) => s.later)
  const run = useStore((s) => s.run)
  const setPreview = useStore((s) => s.setPreview)
  const toggleDiff = useStore((s) => s.toggleDiff)
  const merge: WriteAction = { kind: 'merge', name: item.target, into: head }
  const rebase: WriteAction = { kind: 'rebase', onto: item.target, branch: head }
  const hover = (a: WriteAction, label: string) => ({
    onMouseEnter: () => setPreview(preview(a), label),
    onMouseLeave: () => setPreview(null)
  })
  const why = item.exact ? `${kindWords(item.kind)} · merge-tree` : `${kindWords(item.kind)} · ${t('predict.band.sameFileOnly')}`
  return (
    <div className="strip warn anim pdband" role="status" aria-live="polite" data-target={item.target}>
      <div className="sl">
        <BandArt scene="approach" play={`${item.head}${item.tip}`} />
        <span className="tx">
          <b title={why} onMouseEnter={() => setPreview(predictCommand(item, head), t('predict.band.preview'))} onMouseLeave={() => setPreview(null)}>
            {clashTitle(head, item)}
          </b>
        </span>
        <span className="sp" />
        <span className="bx">
          <button className="btn sm pri" onClick={() => void run(tab.root, merge)} {...hover(merge, t('predict.band.resolveNow'))}>
            {tx('predict.band.resolveNow')}
          </button>
          <button className="btn sm" aria-expanded={open} onClick={() => toggle(tab.root)}>
            {t('predict.band.files')}
          </button>
          <button className="btn sm ghost" title={t('predict.band.dismiss.tip')} onClick={() => later(tab.root, item)}>
            {t('predict.band.dismiss')}
          </button>
        </span>
      </div>
      {open && (
        <div className="pdfiles">
          <ul aria-label={t('predict.files.aria')}>
            {item.files.map((f) => (
              <li key={f.path} title={f.text}>
                <button
                  className="pdp mono"
                  onClick={() => toggleDiff(tab.root, { kind: 'range', base: item.head, tip: item.tip, path: f.path, label: item.target })}
                  onMouseEnter={() => setPreview(`git diff ${item.head.slice(0, 7)}...${item.tip.slice(0, 7)} -- ${f.path}`, f.path)}
                  onMouseLeave={() => setPreview(null)}
                >
                  {f.path}
                </button>
                <span className="pdw">{typeWords(f.type)}</span>
                {f.ranges.length > 0 && <span className="pdr mono" title={head}>{t('predict.files.lines', { lines: rangeText(f.ranges) })}</span>}
              </li>
            ))}
          </ul>
          <span className="pdalt">
            <button className="btn sm" onClick={() => void run(tab.root, rebase)} {...hover(rebase, t('predict.files.rebase.tip'))}>
              {tx('predict.files.rebase', { head, target: item.target })}
            </button>
          </span>
        </div>
      )}
    </div>
  )
}
