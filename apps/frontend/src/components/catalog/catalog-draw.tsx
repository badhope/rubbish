import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen, RotateCcw, Sparkles } from 'lucide-react'
import type { ResourceResponse } from '@/lib/types'
import { formatAuthors } from '@/lib/utils'

/**
 * 不知道先读哪篇时，别在长长的列表里来回滑。
 * 从刚放上桌的作品里摇一卷书签：签筒转几圈，落下一篇；
 * 不满意可以再抽，抽中后直接进入阅读。
 */
export function CatalogDraw({ works, en = false }: { works: ResourceResponse[]; en?: boolean }) {
  const [drawn, setDrawn] = useState<ResourceResponse | null>(null)
  const [preview, setPreview] = useState<string>('')
  const [rolling, setRolling] = useState(false)
  const timerRef = useRef<number | null>(null)
  const timeoutRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (timerRef.current) window.clearInterval(timerRef.current)
    if (timeoutRef.current) window.clearTimeout(timeoutRef.current)
  }, [])

  const empty = !works.length

  const draw = () => {
    if (rolling || empty) return
    const pick = () => works[Math.floor(Math.random() * works.length)] ?? works[0]
    const reduce =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      const chosen = pick()
      setDrawn(chosen)
      setPreview('')
      return
    }
    setRolling(true)
    setDrawn(null)
    let step = 0
    const interval = window.setInterval(() => {
      step += 1
      const item = works[(step * 3 + Math.floor(Math.random() * works.length)) % works.length]
      setPreview(item?.short_title?.trim() || item?.title || '')
    }, 85)
    timerRef.current = interval
    timeoutRef.current = window.setTimeout(() => {
      window.clearInterval(interval)
      timerRef.current = null
      timeoutRef.current = null
      setDrawn(pick())
      setPreview('')
      setRolling(false)
    }, 680)
  }

  const shown = drawn
  const displayTitle = shown
    ? shown.short_title?.trim() || shown.title
    : preview || (en ? 'Not sure where to start?' : '不知道从哪篇读起？')

  return (
    <section className="catalog-draw" aria-label={en ? 'Draw a work' : '抽一卷作品'} aria-busy={empty || undefined}>
      <div className="catalog-draw-stack" aria-hidden="true" data-rolling={rolling || undefined}>
        <span className="catalog-draw-slip catalog-draw-slip-1">R</span>
        <span className="catalog-draw-slip catalog-draw-slip-2">阅</span>
        <span className="catalog-draw-slip catalog-draw-slip-3">
          <Sparkles />
        </span>
      </div>
      <div className="catalog-draw-copy" aria-live="polite">
        <span className="catalog-draw-kicker">
          <BookOpen aria-hidden="true" />
          {en ? 'Draw one from the newest works' : '手气签 · 从新放上桌的作品里抽一卷'}
        </span>
        <strong className="catalog-draw-title" data-rolling={rolling || undefined}>{displayTitle}</strong>
        <span className="catalog-draw-meta">
          {shown
            ? `${formatAuthors(shown.authors)}${shown.year ? ` · ${shown.year}` : ''}`
            : rolling
              ? (en ? 'Shaking the slip cup…' : '签筒正在转……')
              : (en ? 'Let the slip cup turn one page for you.' : '让签筒替你翻一页，抽中就走，不纠结。')}
        </span>
      </div>
      <div className="catalog-draw-actions">
        <button
          type="button"
          className="catalog-draw-button"
          onClick={draw}
          disabled={rolling || empty}
        >
          {empty ? (
            en ? 'Loading…' : '准备中…'
          ) : rolling ? (
            en ? 'Drawing…' : '摇签中…'
          ) : drawn ? (
            <><RotateCcw aria-hidden="true" />{en ? 'Draw again' : '再抽一卷'}</>
          ) : (
            <><Sparkles aria-hidden="true" />{en ? 'Draw one' : '抽一卷'}</>
          )}
        </button>
        {shown ? (
          <Link
            to="/catalog/$resourceId"
            params={{ resourceId: String(shown.id) }}
            className="catalog-draw-read"
          >
            {en ? 'Read this' : '就读这篇'}
            <ArrowRight aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </section>
  )
}
