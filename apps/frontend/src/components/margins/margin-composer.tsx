import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Loader2, TextQuote, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useCreateMarginTopic } from '@/hooks/api/use-work-margins'
import { cn, extractError } from '@/lib/utils'
import { useTitleMarks } from '@/hooks/use-title-marks'
import { useIsPhone } from '@/hooks/use-is-mobile'
import type { MarginTopic, ParagraphChoice, Passage } from '@/lib/margins'
import { MarginLabel, MarginQuote } from './margin-quote'

interface MarginComposerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  resourceId: number
  workTitle: string
  workLang?: string
  /** preset from a selection; null = ask about the whole piece */
  initialPassage: Passage | null
  /** start with the paragraph list open (keyboard and touch path) */
  startPicking?: boolean
  /** quotable paragraphs, read from the rendered article when the drawer opens */
  choices: ParagraphChoice[]
  onPassageChange?: (passage: Passage | null) => void
  onPublished: (topic: MarginTopic) => void
}

/**
 * A slip of paper beside the text. On a phone it opens as a full-screen page
 * so writing and the paragraph picker are never squeezed into a bottom sheet;
 * on a wider screen it slides in from the right, where the margin already is,
 * so the passage you are asking about stays visible on the left.
 */
export function MarginComposer({
  open,
  onOpenChange,
  resourceId,
  workTitle,
  workLang,
  initialPassage,
  startPicking = false,
  choices,
  onPassageChange,
  onPublished,
}: MarginComposerProps) {
  const [passage, setPassage] = useState<Passage | null>(initialPassage)
  const [picking, setPicking] = useState(startPicking && !initialPassage)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const mut = useCreateMarginTopic()
  const ids = useId()
  const marks = useTitleMarks()
  const phone = useIsPhone()
  const [phoneViewport, setPhoneViewport] = useState<{
    height: number
    offsetTop: number
    layoutHeight: number
  } | null>(null)

  // Each opening starts from what the reader just did: a fresh selection, a
  // paragraph choice, or a question about the whole piece.
  useEffect(() => {
    if (!open) return
    setPassage(initialPassage)
    setPicking(startPicking && !initialPassage)
    setError(null)
  }, [open, initialPassage, startPicking])

  useEffect(() => {
    onPassageChange?.(open ? passage : null)
  }, [open, passage, onPassageChange])

  // 手机整页写作：跟随 visualViewport，键盘弹出时把整页压到键盘上方，
  // 保证正在写的正文和底部发布条都在可见区域内。
  useEffect(() => {
    if (!open || !phone) {
      setPhoneViewport(null)
      return
    }
    const vv = window.visualViewport
    if (!vv) return
    const sync = () => {
      setPhoneViewport((current) => {
        const layoutHeight = Math.max(current?.layoutHeight ?? window.innerHeight, vv.height)
        return { height: vv.height, offsetTop: vv.offsetTop, layoutHeight }
      })
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
    }
  }, [open, phone])

  // 手机整页打开时锁住正文滚动，Esc 仍可关闭。
  useEffect(() => {
    if (!open || !phone) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, phone, onOpenChange])

  // 手机整页打开后聚焦问题标题（从选段进入时先不抢焦点）。
  useEffect(() => {
    if (!open || !phone) return
    if (startPicking && !initialPassage) return
    const timer = window.setTimeout(() => titleRef.current?.focus(), 120)
    return () => window.clearTimeout(timer)
  }, [open, phone, startPicking, initialPassage])

  const titleOk = title.trim().length >= 2
  const bodyOk = passage ? true : body.trim().length >= 2
  const canSend = titleOk && bodyOk && !mut.isPending

  const send = async () => {
    if (!canSend) return
    setError(null)
    try {
      const topic = await mut.mutateAsync({ resourceId, title, body, passage })
      setTitle('')
      setBody('')
      onOpenChange(false)
      onPublished(topic)
      if (topic.moderation_status === 'manual_review') {
        toast.success('已提交。核验通过后，其他读者会在页边看到它。')
      } else {
        toast.success('已写进页边，也发到了讨论问答。')
      }
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: { code?: string; message?: string } } } })
        ?.response?.data?.detail
      if (detail && typeof detail === 'object' && detail.code === 'passage_not_found') {
        setError('这段文字和作品正文对不上，可能作者刚改过。请回到正文重新选一次。')
      } else {
        setError(extractError(err, '没有发出去，请稍后再试。'))
      }
    }
  }

  const choose = (choice: ParagraphChoice) => {
    setPassage(choice.passage)
    setPicking(false)
    window.requestAnimationFrame(() => titleRef.current?.focus())
  }

  const fields = (
    <>
      <section aria-labelledby={`${ids}-passage`}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id={`${ids}-passage`} className="margin-caption text-xs font-medium text-muted-foreground">
            {passage ? '你在问这一段' : '引一段原文（可选）'}
          </h3>
          {passage ? (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="text-margin-ink hover:text-margin-ink"
                onClick={() => setPicking(true)}
              >
                换一段
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="text-muted-foreground"
                onClick={() => {
                  setPassage(null)
                  setPicking(false)
                }}
              >
                改问整篇
              </Button>
            </div>
          ) : null}
        </div>

        {passage && !picking ? (
          <MarginQuote text={passage.quote} lang={workLang} clamp={4} />
        ) : null}

        {!passage && !picking ? (
          <button
            type="button"
            onClick={() => setPicking(true)}
            disabled={choices.length === 0}
            className="flex w-full items-center gap-2 rounded-lg border border-dashed border-margin-ink-soft px-3 py-3 text-left text-sm text-muted-foreground transition-colors hover:border-margin-ink hover:bg-margin-wash hover:text-foreground focus-visible:border-margin-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-margin-wash disabled:cursor-not-allowed disabled:opacity-60"
          >
            <TextQuote className="h-4 w-4 shrink-0 text-margin-ink" />
            <span className="min-w-0 flex-1">从正文里选一段；不选就是问整篇。</span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </button>
        ) : null}

        {picking ? (
          <fieldset className="space-y-1.5">
            <legend className="sr-only">选择要引用的段落</legend>
            <p className="mb-2 text-[12px] leading-5 text-muted-foreground">
              点一段引用；想引更短的一句，可以直接在正文里选中。
            </p>
            <div className="max-h-[38dvh] space-y-1.5 overflow-y-auto pr-1 sm:max-h-[46dvh]">
              {choices.map((choice, index) => {
                const id = `${ids}-${choice.key}`
                const checked = passage?.quote === choice.passage.quote
                return (
                  <label
                    key={choice.key}
                    htmlFor={id}
                    onClick={(event) => {
                      if (!(event.target instanceof HTMLInputElement)) choose(choice)
                    }}
                    className={cn(
                      'group flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                      'hover:border-margin-ink-soft hover:bg-margin-wash',
                      'has-[:focus-visible]:border-margin-ink has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-margin-wash',
                      checked ? 'border-margin-ink bg-margin-wash' : 'border-border bg-background/60',
                    )}
                  >
                    <input
                      id={id}
                      type="radio"
                      name={`${ids}-paragraph`}
                      className="sr-only"
                      checked={checked}
                      autoFocus={index === 0 && !passage}
                      onChange={() => setPassage(choice.passage)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          event.stopPropagation()
                          choose(choice)
                        }
                      }}
                    />
                    <span
                      aria-hidden
                      className="mt-1 text-[11px] font-medium tabular-nums text-margin-ink"
                    >
                      ¶{index + 1}
                    </span>
                    <span
                      data-i18n-skip
                      lang={workLang}
                      className="line-clamp-3 min-w-0 flex-1 text-[14px] leading-6"
                    >
                      {choice.passage.quote}
                      {choice.trimmed ? '…' : ''}
                    </span>
                  </label>
                )
              })}
            </div>
            <div className="flex justify-end pt-1">
              <Button type="button" variant="ghost" size="xs" onClick={() => setPicking(false)}>
                收起
              </Button>
            </div>
          </fieldset>
        ) : null}
      </section>

      <div className="space-y-1.5">
        <label htmlFor={`${ids}-title`} className="text-xs font-medium text-muted-foreground">
          你的问题
        </label>
        {/* A question can run two lines; the field grows instead of clipping it.
            Enter moves on to "say more" rather than inserting a line break. */}
        <textarea
          id={`${ids}-title`}
          ref={titleRef}
          value={title}
          onChange={(event) => setTitle(event.target.value.replace(/\s*\n\s*/g, ' '))}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              bodyRef.current?.focus()
            }
          }}
          rows={1}
          maxLength={200}
          required
          aria-invalid={error ? true : undefined}
          placeholder={passage ? '关于这一段，你想问什么？' : '读完整篇，你想问什么？'}
          className="block min-h-10 w-full resize-none border-0 border-b border-border bg-transparent px-0 pb-2 text-[19px] leading-8 outline-none transition-colors [field-sizing:content] placeholder:text-muted-foreground focus:border-margin-ink"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${ids}-body`} className="text-xs font-medium text-muted-foreground">
          {passage ? '多说一点（可选）' : '多说一点'}
        </label>
        <textarea
          id={`${ids}-body`}
          ref={bodyRef}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={5}
          maxLength={20000}
          placeholder="你读到了什么、卡在哪里、想听谁说说……支持 Markdown。"
          className="w-full resize-y rounded-lg border bg-background/70 px-3 py-2.5 text-[15px] leading-7 outline-none transition-colors placeholder:text-muted-foreground focus:border-margin-ink focus:ring-[3px] focus:ring-margin-wash"
        />
      </div>

      {error ? (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </>
  )

  const formKeyDown = (event: ReactKeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void send()
    }
  }

  if (phone) {
    if (!open) return null
    const keyboardOpen = Boolean(
      phoneViewport && phoneViewport.layoutHeight - phoneViewport.height > 120,
    )
    const overlayStyle: CSSProperties =
      keyboardOpen && phoneViewport
        ? { top: phoneViewport.offsetTop, height: phoneViewport.height }
        : { top: 0, height: '100dvh' }
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label="在页边提问"
        className="fixed right-0 bottom-auto left-0 z-[100] flex flex-col bg-background"
        style={overlayStyle}
      >
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
          onKeyDown={formKeyDown}
        >
          <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 gap-1.5 px-2 text-muted-foreground"
              onClick={() => onOpenChange(false)}
            >
              <ArrowLeft className="h-4 w-4" />
              返回作品
            </Button>
            <span className="ml-auto text-xs text-muted-foreground">页边提问</span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="border-b px-4 pt-4 pb-3">
              <MarginLabel>页边</MarginLabel>
              <h2 className="mt-2 text-xl leading-snug font-semibold tracking-tight">
                在页边提问
              </h2>
              <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
                <span>写在</span>
                <span data-i18n-skip lang={workLang} className="mx-0.5 font-medium text-foreground">
                  {`${marks[0]}${workTitle}${marks[1]}`}
                </span>
                <span>旁边。</span> <span>问题会发到讨论问答，回应在那里继续。</span>
              </p>
            </div>
            <div className="space-y-5 px-4 py-5">{fields}</div>
          </div>

          <div className="flex shrink-0 items-center gap-2 border-t bg-background px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 flex-1"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={!canSend} className="min-h-11 flex-[2]">
              {mut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {mut.isPending ? '发布中…' : '写进页边'}
            </Button>
          </div>
        </form>
      </div>,
      document.body,
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          if (picking) return
          event.preventDefault()
          titleRef.current?.focus()
        }}
        className={cn(
          'margin-slip flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0',
          'translate-x-0 translate-y-0',
          // desktop: a slip along the right edge, where the margin is
          'sm:top-0 sm:right-0 sm:bottom-0 sm:left-auto sm:h-[100dvh] sm:max-h-none sm:w-[460px] sm:max-w-[calc(100vw-2rem)] sm:rounded-none sm:rounded-l-2xl sm:border-y-0 sm:border-r-0 sm:border-l',
          'sm:data-[state=open]:slide-in-from-right-8 sm:data-[state=closed]:slide-out-to-right-8 data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100',
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b px-5 pt-4 pb-3 sm:px-6 sm:pt-6">
          <div className="min-w-0">
            <MarginLabel>页边</MarginLabel>
            <DialogTitle className="mt-2 text-xl leading-snug tracking-tight">
              在页边提问
            </DialogTitle>
            <DialogDescription className="mt-1 text-[13px] leading-5 text-muted-foreground">
              <span>写在</span>
              <span data-i18n-skip lang={workLang} className="mx-0.5 font-medium text-foreground">
                {`${marks[0]}${workTitle}${marks[1]}`}
              </span>
              <span>旁边。</span>{' '}
              <span>问题会发到讨论问答，回应在那里继续。</span>
            </DialogDescription>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="-mr-2 shrink-0 text-muted-foreground"
            aria-label="关闭"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
          onKeyDown={formKeyDown}
        >
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
            {fields}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
            <p className="min-w-0 flex-1 basis-56 text-[11px] leading-5 text-muted-foreground">
              发在「记录与复盘」，并留在这篇作品的页边。Ctrl / ⌘ + Enter 发布。
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                取消
              </Button>
              <Button type="submit" disabled={!canSend} className="min-w-24">
                {mut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {mut.isPending ? '发布中…' : '写进页边'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
