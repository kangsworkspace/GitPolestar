import { useEffect, useState } from 'react'
import { byteSize, type ImagePair, type ImageSide } from '@shared/images'
import type { FileDiff } from '@shared/diff'
import { t } from '@shared/i18n'
import type { DiffReq } from '@shared/types'

/** A changed picture: before and after, side by side. */
export function ImageDiff({ root, req, file }: { root: string; req: DiffReq; file: FileDiff }) {
  const [pair, setPair] = useState<ImagePair>()
  useEffect(() => {
    let live = true
    void window.tail.images(root, req).then((p) => live && setPair(p))
    return () => {
      live = false
    }
    // `file` is another object when the diff was read again and differs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, file])
  if (!pair) return <p className="dim dpad">{t('common.loading')}</p>
  if (!pair.old && !pair.now) return <p className="dim dpad">{t('diff.binary')}</p>
  return (
    <div className="imgd">
      {pair.old && <Side side={pair.old} name={t('diff.before')} cls="del" />}
      {pair.now && <Side side={pair.now} name={t('diff.after')} cls="add" />}
    </div>
  )
}

function Side({ side, name, cls }: { side: ImageSide; name: string; cls: string }) {
  const [dim, setDim] = useState('')
  const [bad, setBad] = useState(false)
  return (
    <figure className={cls}>
      {side.url && !bad && <img src={side.url} alt={name} onLoad={(e) => setDim(`${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`)} onError={() => setBad(true)} />}
      <figcaption>
        <b>{name}</b> <span className="mono">{[dim, byteSize(side.size)].filter(Boolean).join(' · ')}</span>
      </figcaption>
    </figure>
  )
}
