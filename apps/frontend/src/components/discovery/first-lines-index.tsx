import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CountUp } from '@/components/motion/count-up'
import { TypewriterText } from '@/components/motion/typewriter-text'
import { Reveal } from '@/components/motion/reveal'
import { useLang } from '@/lib/i18n'
import { essayGenreLabel } from '@/lib/essay-genres'
import { lastOpened, minutesLabel, rememberOpened, takeReturnFocus, type ReadingOrigin } from '@/lib/first-lines'
import type { FirstLineCard } from '@/hooks/api/use-first-lines'

/**
 * 首句索引 · An index of first lines.
 *
 * Someone with ten minutes and no title in mind chooses by how a piece begins,
 * how long it takes and whether people are already talking about it. Each
 * entry is set like a line in an anthology's index of first lines: the
 * opening in the reading serif, minutes where a page number would be, and the
 * margin conversation in the margin ink from round one.
 *
 * Viewers who may not read bodies (overseas guests) see the author's own
 * summary instead of the opening; the API never sends them the words.
 */

const TEN = 10

function kindLabel(item: FirstLineCard): string {
  return item.content_track === 'essay' ? essayGenreLabel(item.content_genre) : '研究长文'
}

function displayTitle(item: FirstLineCard): string {
  return item.short_title?.trim() || item.title
}

/** How many entries, read in order, fit inside ten minutes. */
function fitsInTen(items: FirstLineCard[]): number {
  let used = 0
  let count = 0
  for (const item of items) {
    const m = item.reading_minutes ?? 0
    if (!m || used + m > TEN) break
    used += m
    count += 1
  }
  return count
}

/** The ten-minute track: each piece a segment, in reading order. */
function TenMinuteRule({ items }: { items: FirstLineCard[] }) {
  // The scale is hidden from screen readers (the track has its own label), and
  // the runtime translator skips hidden text, so the unit is chosen here.
  const lang = useLang()
  const timed = items.filter((item) => item.reading_minutes)
  const total = timed.reduce((sum, item) => sum + (item.reading_minutes ?? 0), 0)
  if (!timed.length) return null
  const fit = fitsInTen(items)
  // Segments in reading order: each starts where the previous one ended.
  const segments = timed.map((item, i) => {
    const start = timed.slice(0, i).reduce((sum, prev) => sum + (prev.reading_minutes ?? 0), 0)
    return { item, start, width: Math.min(item.reading_minutes ?? 0, TEN - start) }
  })
  return (
    <div className="mt-5">
      <div
        role="img"
        aria-label={`十分钟里读得完 ${fit} 篇，共 ${timed.length} 篇约 ${total} 分钟`}
        className="relative h-6"
      >
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" aria-hidden />
        {Array.from({ length: TEN + 1 }, (_, i) => (
          <span
            key={i}
            aria-hidden
            className={cn('absolute top-1/2 w-px -translate-y-1/2 bg-border', i % 5 === 0 ? 'h-3' : 'h-1.5')}
            style={{ left: `${(i / TEN) * 100}%` }}
          />
        ))}
        {segments.map(({ item, start, width }, i) => {
          if (width <= 0) return null
          return (
            <span
              key={item.id}
              aria-hidden
              className={cn(
                'fl-segment absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full',
                i % 2 ? 'bg-primary/55' : 'bg-primary',
              )}
              style={{ left: `calc(${(start / TEN) * 100}% + 1px)`, width: `calc(${(width / TEN) * 100}% - 2px)` }}
            />
          )
        })}
      </div>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted-foreground" aria-hidden>
        <span>0</span>
        <span>5</span>
        <span>{lang === 'en' ? `${TEN} min` : `${TEN} 分钟`}</span>
      </div>
    </div>
  )
}

interface FirstLinesIndexProps {
  items: FirstLineCard[]
  /** where the reader is choosing from; null for guests (nothing is remembered) */
  from: ReadingOrigin | null
  variant: 'home' | 'discover' | 'cover'
  totalWorks: number
  showsOpenings: boolean
  /** the Forum's thread count, for the closing line on a quiet day */
  threadCount?: number
  className?: string
}

export function FirstLinesIndex({
  items,
  from,
  variant,
  totalWorks,
  showsOpenings,
  threadCount,
  className,
}: FirstLinesIndexProps) {
  const ids = useId()
  const [justRead, setJustRead] = useState<number | null>(null)
  const linkRefs = useRef(new Map<number, HTMLAnchorElement>())
  const total = useMemo(() => items.reduce((sum, item) => sum + (item.reading_minutes ?? 0), 0), [items])
  const fit = fitsInTen(items)
  const big = variant === 'home'
  const split = variant === 'home'
  const inlineMinutes = variant === 'cover'

  // On the way back from a piece: mark it, and give keyboard focus back to it.
  // The request is read once on mount and kept until focus lands, because the
  // index re-renders when its data refreshes in the background.
  const focusTarget = useRef<number | null>(null)
  useEffect(() => {
    // Only on the index's own page: the outgoing render during a navigation
    // away must not use up the request meant for the way back.
    const home = from === 'home' ? '/' : from === 'explore' ? '/explore' : null
    if (home && window.location.pathname === home) focusTarget.current = takeReturnFocus()
  }, [from])
  useEffect(() => {
    if (!from) return
    const last = lastOpened()
    if (last && last.from === from && items.some((item) => item.id === last.id)) setJustRead(last.id)
  }, [from, items])
  useEffect(() => {
    const focusId = focusTarget.current
    if (focusId == null) return
    // Never take focus from something the reader moved to themselves; the
    // outgoing back button counts as nobody's.
    const tryFocus = () => {
      const el = linkRefs.current.get(focusId)
      const active = document.activeElement as HTMLElement | null
      const free = !active || active === document.body || !active.isConnected || !!active.closest('[data-reading-back]')
      if (!el || !free) return
      el.focus({ preventScroll: true })
      if (document.activeElement === el) focusTarget.current = null
    }
    const timers = [0, 220, 480].map((delay) => window.setTimeout(tryFocus, delay))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [items])

  const heading =
    variant === 'cover' ? '现在桌上的几篇' : variant === 'discover' ? '从一句开头挑' : '有十分钟的话，从一句开头挑'

  return (
    <section
      aria-labelledby={`${ids}-title`}
      className={cn(
        'fl-index',
        split && 'lg:grid lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.55fr)] lg:items-start lg:gap-x-16 xl:gap-x-20',
        variant === 'cover' && 'text-left',
        className,
      )}
    >
      <header className={cn(variant === 'cover' && 'text-left', split && 'lg:sticky lg:top-24 lg:self-start')}>
        <p className="text-[10px] font-medium text-primary sm:text-[11px]">
          {big ? (
            <TypewriterText text="01 / 首句索引" speed={55} />
          ) : variant === 'cover' ? (
            '01 / 首句索引'
          ) : (
            '首句索引'
          )}
        </p>
        <h2
          id={`${ids}-title`}
          className={cn(
            'mt-2 leading-[1.12] tracking-[-0.03em]',
            big ? 'text-[1.85rem] sm:text-[2.35rem]' : 'text-[1.55rem] leading-snug sm:text-[2rem]',
          )}
        >
          {heading}
        </h2>
        {items.length ? (
          <p className="mt-3 max-w-xl text-[14px] leading-6 text-muted-foreground sm:text-[15px] sm:leading-7">
            <span>{`桌上最新的 ${items.length} 篇，加起来约 ${total || items.length} 分钟。`}</span>{' '}
            {total ? (
              <span>
                {fit === 0
                  ? '十分钟还读不完一篇。'
                  : fit >= items.length
                    ? '十分钟读得完全部。'
                    : `十分钟读得完前 ${fit} 篇。`}
              </span>
            ) : null}
          </p>
        ) : null}
        {big && items.length ? <TenMinuteRule items={items} /> : null}
      </header>

      {items.length ? (
        <ol className={cn('mt-6 border-t', big ? 'sm:mt-8 lg:col-start-2 lg:mt-0' : '')}>
          {items.map((item, index) => {
            const line = (showsOpenings && item.opening) || item.note || displayTitle(item)
            const isOpening = showsOpenings && !!item.opening
            const metaId = `${ids}-meta-${item.id}`
            const read = justRead === item.id
            return (
              <Reveal
                asChild
                key={item.id}
                direction={index % 2 === 0 ? 'left' : 'right'}
                delay={index * 80}
              >
                <li className="fl-entry group/entry relative border-b py-6 sm:py-7">
                <div
                  className={cn(
                    'grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3',
                    // the narrow guest cover keeps minutes inline, like a phone
                    !inlineMinutes && 'sm:grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:gap-x-5',
                  )}
                >
                  <span
                    aria-hidden
                    className="pt-1 text-[15px] tabular-nums text-muted-foreground [font-variant-numeric:oldstyle-nums]"
                  >
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    {!isOpening && variant === 'cover' ? (
                      <p className="mb-1 text-[11px] font-medium text-muted-foreground">{displayTitle(item)}</p>
                    ) : null}
                    <Link
                      ref={(el) => {
                        if (el) linkRefs.current.set(item.id, el)
                        else linkRefs.current.delete(item.id)
                      }}
                      to="/catalog/$resourceId"
                      params={{ resourceId: String(item.id) }}
                      search={from ? { from } : undefined}
                      aria-describedby={metaId}
                      onClick={() => {
                        if (from) rememberOpened(item.id, from, isOpening ? item.opening : null)
                      }}
                      className={cn(
                        'fl-line block rounded-sm text-foreground decoration-primary/40 decoration-1 underline-offset-[6px] transition-colors',
                        'hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                        isOpening
                          ? big
                            ? 'text-[1.25rem] leading-[1.55] sm:text-[1.65rem] sm:leading-[1.5]'
                            : 'text-[1.15rem] leading-[1.6] sm:text-[1.3rem]'
                          : 'text-[1.12rem] leading-[1.7] text-foreground/85',
                      )}
                    >
                      <span
                        data-i18n-skip
                        lang={item.lang ?? undefined}
                        className={cn(isOpening && 'line-clamp-3')}
                      >
                        {line}
                      </span>
                    </Link>
                    <p
                      id={metaId}
                      className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] leading-6 text-muted-foreground sm:text-[13px]"
                    >
                      {read ? (
                        <span className="fl-just-read mr-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
                          <Check className="h-3 w-3" aria-hidden />
                          刚读过
                        </span>
                      ) : null}
                      {isOpening || variant !== 'cover' ? (
                        <span data-i18n-skip className="font-medium text-foreground/80">
                          {displayTitle(item)}
                        </span>
                      ) : null}
                      {isOpening || variant !== 'cover' ? <span aria-hidden>·</span> : null}
                      <span data-i18n-skip>{item.author_name}</span>
                      <span aria-hidden>·</span>
                      <span>{kindLabel(item)}</span>
                      {item.reading_minutes ? (
                        <span className={inlineMinutes ? undefined : 'sm:hidden'}>
                          <span aria-hidden>· </span>
                          {minutesLabel(item.reading_minutes)}
                        </span>
                      ) : null}
                      {item.margin_count ? (
                        <span className="inline-flex items-center gap-1 text-margin-ink">
                          <span aria-hidden>·</span>
                          <span
                            aria-hidden
                            className="inline-block h-3 w-[5px] rounded-[1px] border-[1.5px] border-r-0 border-current"
                          />
                          <span>{`${item.margin_count} 条页边讨论`}</span>
                        </span>
                      ) : null}
                    </p>
                    {item.margin_latest && big ? (
                      <p className="mt-2 line-clamp-1 text-[13px] leading-5 text-muted-foreground">
                        <span>最新一条：</span>
                        <span data-i18n-skip className="text-muted-foreground">
                          {item.margin_latest.title}
                        </span>
                      </p>
                    ) : null}
                  </div>
                  {item.reading_minutes && !inlineMinutes ? (
                    <span className="fl-minutes hidden items-baseline gap-2 self-start pt-2 text-sm tabular-nums text-muted-foreground sm:flex">
                      <span aria-hidden className="fl-leader w-10 border-b border-dotted border-muted-foreground/50 lg:w-16" />
                      <span>{minutesLabel(item.reading_minutes)}</span>
                    </span>
                  ) : null}
                </div>
                </li>
              </Reveal>
            )
          })}
        </ol>
      ) : (
        <p className={cn(
          'mt-6 border-y border-dashed py-6 text-[15px] leading-7 text-muted-foreground',
          split && 'lg:col-start-2 lg:mt-0',
        )}>
          桌上还空着。第一篇可以是你的。
        </p>
      )}

      {variant !== 'cover' && items.length ? (
        <p className={cn(
          'mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted-foreground',
          split && 'lg:col-start-2',
        )}>
          <span>
            {totalWorks <= items.length ? (
              '这就是目前公开的全部。'
            ) : (
              <>内容库里一共 <CountUp value={totalWorks} /> 篇。</>
            )}
          </span>
          <Link
            to="/catalog"
            className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
          >
            全部文字
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          {threadCount ? (
            <Link
              to="/forum"
              className="inline-flex items-center gap-1 underline-offset-4 hover:text-primary hover:underline"
            >
              <>讨论问答里还有 <CountUp value={threadCount} /> 条讨论</>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </p>
      ) : null}
    </section>
  )
}
