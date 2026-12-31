import { useEffect, useRef, useState, type RefObject } from 'react'
// 走 nohighlight 入口：预览不挂代码高亮（refractor 全量语言表约 2.7MB），
// 与只读侧 MarkdownContent 行为一致；需要高亮时再切回默认入口。
import MDEditor, { commands } from '@uiw/react-md-editor/nohighlight'
import { ImagePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmojiStickerPicker } from '@/components/common/emoji-sticker-picker'
import { useMentionSuggest } from '@/components/common/mention-suggest'
import { cn } from '@/lib/utils'
import '@uiw/react-md-editor/markdown-editor.css'
import '@uiw/react-markdown-preview/markdown.css'

/**
 * 论坛编辑器：基于开源 @uiw/react-md-editor，不再维护自绘 toolbar。
 * 只保留说话所需的高频命令，表情与图片上传放在底部一行，移动端优先聚焦正文。
 */
export function ForumEditor({
  value,
  onChange,
  placeholder,
  minHeight = 240,
  disabled,
  onUploadImage,
  onSubmitShortcut,
  autoFocus,
  textareaRef,
  ariaLabel,
}: {
  value: string
  onChange: (next: string) => void
  placeholder?: string
  minHeight?: number
  disabled?: boolean
  onUploadImage?: (file: File) => Promise<string>
  onSubmitShortcut?: () => void
  autoFocus?: boolean
  textareaRef?: RefObject<HTMLTextAreaElement | null>
  ariaLabel?: string
}) {
  const innerRef = useRef<HTMLTextAreaElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [colorMode, setColorMode] = useState<'light' | 'dark'>('light')
  const [uploading, setUploading] = useState(false)
  const [mode, setMode] = useState<'edit' | 'live' | 'preview'>('edit')
  const [area, setArea] = useState<HTMLTextAreaElement | null>(null)

  const plainText = value
    .replace(/[#>*`_~()!-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const cjkCount = (plainText.match(/[\u4e00-\u9fff]/g) || []).length
  const wordCount = (plainText.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length
  const countedWords = cjkCount + wordCount

  const heading2 = {
    ...commands.title2,
    icon: <span className="text-[11px] font-semibold">H2</span>,
    buttonProps: { ...commands.title2.buttonProps, 'aria-label': '二级标题', title: '二级标题' },
  }

  useEffect(() => {
    const root = document.documentElement
    const sync = () => setColorMode(root.classList.contains('dark') ? 'dark' : 'light')
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const textarea = containerRef.current?.querySelector('textarea') ?? null
    innerRef.current = textarea
    setArea(textarea)
    if (textareaRef) textareaRef.current = textarea
    if (autoFocus) textarea?.focus()
  }, [autoFocus, textareaRef, mode])

  const mention = useMentionSuggest({ textarea: area, onChange, enabled: !disabled })

  const insertText = (before: string, after = '') => {
    const el = innerRef.current
    if (!el) {
      onChange(value + before + after)
      return
    }
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = value.slice(start, end)
    const next = value.slice(0, start) + before + selected + after + value.slice(end)
    onChange(next)
    requestAnimationFrame(() => {
      el.focus()
      const cursor = start + before.length + selected.length
      el.setSelectionRange(cursor, cursor)
    })
  }

  const uploadImage = async (file: File) => {
    if (!onUploadImage) return
    setUploading(true)
    try {
      const url = await onUploadImage(file)
      insertText(`![图片](${url})`)
    } finally {
      setUploading(false)
    }
  }

  return (
    <div
      className={cn('forum-md-editor', disabled && 'pointer-events-none opacity-70')}
      ref={containerRef}
      data-color-mode={colorMode}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault()
          onSubmitShortcut?.()
        }
      }}
    >
      <div className="mb-3 flex items-center gap-1 rounded-full border bg-muted/35 p-0.5 w-fit">
        {([
          ['edit', '编辑'],
          ['live', '分栏'],
          ['preview', '预览'],
        ] as const).map(([next, label]) => (
          <button
            key={next}
            type="button"
            aria-pressed={mode === next}
            className={cn(
              'rounded-full px-2.5 py-1 text-[11px] transition-colors',
              mode === next
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
            onClick={() => setMode(next)}
          >
            {label}
          </button>
        ))}
      </div>
      <MDEditor
        value={value}
        onChange={(next) => onChange(next ?? '')}
        preview={mode}
        height={minHeight}
        visibleDragbar={false}
        textareaProps={{
          placeholder,
          'aria-label': ariaLabel ?? '主题帖正文',
          autoFocus,
        }}
        commands={[
          heading2,
          commands.bold,
          commands.italic,
          commands.quote,
          commands.unorderedListCommand,
          commands.orderedListCommand,
          commands.link,
        ]}
      />

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <EmojiStickerPicker
          onInsert={(text) => insertText(text)}
          disabled={disabled}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            innerRef.current?.focus()
          }}
        />
        {!disabled ? (
          <span className="text-[11px] text-muted-foreground">
            输入 @ 可以叫到具体的人 · Ctrl/⌘+B 粗体 · Ctrl/⌘+Enter 发布
          </span>
        ) : null}
        {onUploadImage ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void uploadImage(file)
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-1.5 text-xs text-muted-foreground"
              disabled={disabled || uploading}
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              {uploading ? '上传中…' : '图片'}
            </Button>
          </>
        ) : null}
        <span className="ml-auto text-[10px] tabular-nums text-muted-foreground">
          {countedWords} 字词 · {value.length} 字符
        </span>
      </div>
      {mention}
    </div>
  )
}
