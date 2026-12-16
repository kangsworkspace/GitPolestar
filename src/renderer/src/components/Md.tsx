import type { CSSProperties } from 'react'
import { blocks, type Inline } from '@shared/md'
import { Icon } from './Icon'

/** Text of a PR · a comment. React draws every piece, so whatever is written in it stays text. */
export function Md({ text }: { text: string }) {
  return (
    <div className="md">
      {blocks(text).map((b, i) => {
        if (b.k === 'hr') return <hr key={i} />
        if (b.k === 'code') return <pre key={i}>{b.text}</pre>
        if (b.k !== 'li') {
          const Tag = ({ h: 'h4', quote: 'blockquote', p: 'p' } as const)[b.k]
          return <Tag key={i}><Line parts={b.text} /></Tag>
        }
        return (
          <div key={i} className="mdli" style={{ '--x': b.depth } as CSSProperties}>
            {b.done === undefined ? <span className="mdm">{b.mark}</span> : <i className={b.done ? 'mdck on' : 'mdck'}>{b.done && <Icon name="check" small />}</i>}
            <span><Line parts={b.text} /></span>
          </div>
        )
      })}
    </div>
  )
}

function Line({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.k === 'a' ? (
          <a key={i} href={p.href} target="_blank" rel="noreferrer">{p.text}</a>
        ) : p.k === 'code' ? (
          <code key={i}>{p.text}</code>
        ) : p.k === 'b' ? (
          <b key={i}>{p.text}</b>
        ) : p.k === 'i' ? (
          <em key={i}>{p.text}</em>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </>
  )
}
