import type { CSSProperties } from 'react'

import type { OnlineBook } from '@/lib/books'
import { cn } from '@/lib/utils'
import './books.css'

interface BookCoverProps {
  book: Pick<OnlineBook, 'title' | 'subtitle' | 'author' | 'accent'>
  size?: 'hero' | 'shelf' | 'mini'
  className?: string
}

/**
 * 纯 CSS 排出来的线装书封：题签竖排、右侧书口露页、左侧五眼线装。
 * 不依赖封面图片，新增书目只要给一个配色键就有一张像样的封面。
 */
export function BookCover({ book, size = 'shelf', className }: BookCoverProps) {
  const title = book.title.trim() || '无题'
  const subtitle = (book.subtitle || '').trim()
  const titleChars = Array.from(title)
  const subtitleChars = Array.from(subtitle)
  const seal = titleChars[titleChars.length - 1] || '书'
  const cjk = /[\u3400-\u9fff]/.test(title)
  const length = titleChars.length > 8 ? 'xlong' : titleChars.length > 5 ? 'long' : 'normal'
  return (
    <div
      className={cn('book-object', `book-object--${size}`, className)}
      data-accent={book.accent || 'jade'}
      role="img"
      aria-label={`${book.title}${book.subtitle ? ` · ${book.subtitle}` : ''} 书封`}
      style={{ '--book-tilt': size === 'hero' ? '-3deg' : '-1.5deg' } as CSSProperties}
    >
      <span className="book-object-pages" aria-hidden />
      <div className="book-object-cover">
        <span className="book-cover-spine" aria-hidden />
        <span className="book-cover-thread" aria-hidden>
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        <div className="book-cover-imprint" aria-hidden>
          <span>RUBBISH</span>
          <span>ONLINE BOOKS</span>
        </div>
        <div className="book-cover-title" data-length={length}>
          {cjk ? (
            <strong>
              {titleChars.map((char, index) => (
                <span key={`${char}-${index}`}>{char}</span>
              ))}
            </strong>
          ) : (
            <strong className="book-cover-title-latin">{title}</strong>
          )}
          {subtitle ? (
            <em>
              {cjk
                ? subtitleChars.map((char, index) => (
                    <span key={`${char}-${index}`}>{char}</span>
                  ))
                : subtitle}
            </em>
          ) : null}
        </div>
        <div className="book-cover-foot">
          <span className="book-cover-author">{book.author || 'Rubbish 书库'}</span>
          <span className="book-cover-seal" aria-hidden>
            {seal}
          </span>
        </div>
        <span className="book-cover-grain" aria-hidden />
      </div>
    </div>
  )
}