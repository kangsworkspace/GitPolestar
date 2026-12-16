import { t } from '@shared/i18n'
import { headName, prTone, type PrCheck, type PullRequest } from '@shared/pr'
import { Icon, type IconName } from './Icon'

const CHECK: Record<PrCheck['state'], IconName> = { pass: 'check', fail: 'alert', pending: 'clock', skip: 'minus' }

/** One check · all of them: ✓ passed, ✕ failed, clock running */
export function CheckMark({ state, title }: { state: PrCheck['state']; title?: string }) {
  return (
    <span className={`prm ${state}`} title={title ?? t(`pr.checks.${state}`)} role="img" aria-label={t(`pr.checks.${state}`)}>
      <Icon name={CHECK[state]} small />
    </span>
  )
}

/** Where the review stands: a person, green · red · grey */
export function ReviewMark({ review }: { review: NonNullable<PullRequest['review']> }) {
  return (
    <span className={`prm ${review}`} title={t(`pr.review.${review}`)} role="img" aria-label={t(`pr.review.${review}`)}>
      <Icon name="user" small />
    </span>
  )
}

/** On a graph label there is room for one dot only: red = something is in the way, green = ready, hollow = waiting · draft */
export function PrDot({ pr }: { pr: PullRequest }) {
  return <i className={`prdot ${prTone(pr)}`} />
}

/** Everything about a PR in a tooltip */
export function prTip(p: PullRequest): string {
  const state = [p.draft && t('pr.draftTag'), p.checks && t(`pr.checks.${p.checks}`), p.review && t(`pr.review.${p.review}`)].filter(Boolean).join(' · ')
  return [
    `#${p.number} ${p.title}`,
    `${headName(p)} → ${p.base}${p.author ? ` · ${p.author}` : ''}`,
    state,
    p.reviewers.length ? `${t('pr.reviewers')}: ${p.reviewers.join(', ')}` : '',
    p.labels.map((l) => l.name).join(', ')
  ].filter(Boolean).join('\n')
}
