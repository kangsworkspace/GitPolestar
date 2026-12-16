import { t } from '@shared/i18n'
import { shortHash } from '../format'
import { pastItems } from '../menuFiles'
import { copy, popup, SEP } from '../menuKit'
import { useStore, type Tab } from '../store'
import { FileList, Totals } from './Detail'
import { DiffSlot } from './DiffSlot'
import { Icon } from './Icon'

/** 「지금 작업과 비교」 (12-16): the commit's pane, with what differs from the files on disk instead of what it changed. */
export function Compare({ tab, compare, wide }: { tab: Tab; compare: NonNullable<Tab['compare']>; wide: boolean }) {
  const toggleDiff = useStore((s) => s.toggleDiff)
  const compareWith = useStore((s) => s.compareWith)
  const { hash, files, error } = compare
  const d = tab.diff?.req.kind === 'against' ? tab.diff : undefined
  return (
    <aside className="detail" aria-live="polite" aria-label={t('commit.menu.compare')}>
      <div className="cph">
        <Icon name="diff" small />
        <b>{t('compare.title', { hash: shortHash(hash) })}</b>
        <span className="sp" />
        <button className="ib" title={t('common.closeEsc')} aria-label={t('compare.close')} onClick={() => void compareWith(tab.root, undefined)}>
          <Icon name="x" small />
        </button>
      </div>
      {error && <p className="derr">{error}</p>}
      {files ? (
        <>
          <div className="dsec">
            <span>{t('common.changedFiles')}</span> <span className="n">{files.length}</span>
            <Totals files={files} />
          </div>
          <FileList
            files={files}
            open={d?.req.path}
            onOpen={(f) => toggleDiff(tab.root, { kind: 'against', hash, path: f.path, from: f.from })}
            onMenu={(f) =>
              void popup([
                ...pastItems(tab, f.path, { gone: f.status === 'D' }),
                SEP,
                { label: t('common.openEditor'), enabled: f.status !== 'D', run: () => void window.tail.openEditor(tab.root, f.path) },
                { label: t('common.finder'), enabled: f.status !== 'D', run: () => window.tail.revealFile(tab.root, f.path) },
                copy(t('file.menu.copyPath'), f.path)
              ])
            }
          />
        </>
      ) : (
        !error && <p className="dim">{t('common.loading')}</p>
      )}
      <DiffSlot tab={tab} diff={wide ? undefined : d} place={`against:${hash}`} />
    </aside>
  )
}
