import { Fragment, type ReactNode } from 'react'
import type { Block } from './read'

const LATIN = /^[\x20-\x7e\u2013\u2014\u2018\u2019\u201c\u201d]+$/

function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\n)/).map((piece, index) => {
    if (piece === '\n') return <br key={index} />
    if (piece.startsWith('**')) return <strong key={index}>{piece.slice(2, -2)}</strong>
    if (piece.startsWith('*') && piece.length > 2) return <em key={index}>{piece.slice(1, -1)}</em>
    return <Fragment key={index}>{piece}</Fragment>
  })
}

/** Paragraphs and lists of a supplied document. English lines inside the Chinese text say so to a screen reader. */
export function Blocks({ blocks }: { blocks: readonly Block[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.kind === 'list') return <ul key={index}>{block.items.map((item) => <li key={item}>{inline(item)}</li>)}</ul>
        const lang = LATIN.test(block.text) ? 'en' : undefined
        if (block.kind === 'h3') return <h3 key={index} lang={lang}>{inline(block.text)}</h3>
        return <p key={index} lang={lang}>{inline(block.text)}</p>
      })}
    </>
  )
}
