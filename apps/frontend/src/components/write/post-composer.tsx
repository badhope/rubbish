import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Loader2, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { api } from '@/lib/api'
import { extractError } from '@/lib/utils'
import { uploadMediaImage } from '@/lib/media'
import { refreshGrowth } from '@/hooks/api/refresh-growth'
import { MarkdownEditor } from '@/components/common/markdown-editor'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export type PostKind = 'thought' | 'question' | 'discussion'

const COPY: Record<PostKind, { title: string; description: string; titlePlaceholder: string; bodyPlaceholder: string; action: string }> = {
  thought: {
    title: '记一个想法',
    description: '一句话也可以，最多 200 字，最多三张图。',
    titlePlaceholder: '',
    bodyPlaceholder: '此刻在想什么？',
    action: '发布想法',
  },
  question: {
    title: '提出一个问题',
    description: '把问题说清楚，社区里的人就可以直接回答；不会强制填写版块或格式。',
    titlePlaceholder: '用一句话写清你的问题',
    bodyPlaceholder: '补充背景、你已经尝试过什么，或者希望得到什么方向的回答…',
    action: '发布问题',
  },
  discussion: {
    title: '发起一场讨论',
    description: '分享观察、经验、资源或不同意见。标题写清楚，正文说人话。',
    titlePlaceholder: '这次想聊什么？',
    bodyPlaceholder: '展开说说你的观点或经历…',
    action: '发布讨论',
  },
}

export function PostComposer({ kind }: { kind: PostKind }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const copy = COPY[kind]
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const pickImages = async (files: FileList | null) => {
    if (!files?.length) return
    const picked = Array.from(files).slice(0, 3 - images.length)
    if (!picked.length) {
      validationError('最多 3 张图片')
      return
    }
    setUploading(true)
    try {
      const urls: string[] = []
      for (const file of picked) {
        urls.push(await uploadMediaImage(file, 'forum'))
      }
      setImages((prev) => [...prev, ...urls].slice(0, 3))
    } catch (err) {
      toast.error(extractError(err, '图片上传失败'))
    } finally {
      setUploading(false)
    }
  }

  const submit = async () => {
    if (kind === 'thought') {
      const text = body.trim()
      if (!text) {
        validationError('先写一句话再发布')
        return
      }
      setSubmitting(true)
      try {
        await api.post('/thoughts', { body: text, images })
        toast.success('想法已发布')
        void qc.invalidateQueries({ queryKey: ['thoughts'] })
        void navigate({ to: '/thoughts' })
      } catch (err) {
        toast.error(extractError(err, '发布失败'))
      } finally {
        setSubmitting(false)
      }
      return
    }

    const cleanTitle = title.trim()
    const cleanBody = body.trim()
    if (cleanTitle.length < 2) {
      validationError('标题至少写 2 个字')
      return
    }
    if (kind === 'discussion' && cleanBody.length < 2) {
      validationError('正文至少写 2 个字')
      return
    }
    setSubmitting(true)
    try {
      const { data } = await api.post('/forum/topics', {
        kind,
        title: cleanTitle,
        body: cleanBody,
      })
      refreshGrowth(qc)
      void qc.invalidateQueries({ queryKey: ['forum'] })
      if (data.xp_awarded) {
        toast.success(kind === 'question' ? '问题已发布' : '讨论已发布')
      } else if (data.moderation_status === 'manual_review' || data.moderation_status === 'pending') {
        toast.success('内容已提交，进入人工核验后会公开')
      } else {
        toast.success(kind === 'question' ? '问题已发布' : '讨论已发布')
      }
      if (kind === 'question') {
        void navigate({ to: '/qa/$questionId', params: { questionId: String(data.id) } })
      } else {
        void navigate({ to: '/forum/$topicId', params: { topicId: String(data.id) } })
      }
    } catch (err) {
      toast.error(extractError(err, '发布失败'))
    } finally {
      setSubmitting(false)
    }
  }

  if (kind === 'thought') {
    return (
      <section className="mx-auto w-full max-w-2xl rounded-xl border bg-card p-5">
        <h2 className="text-base font-semibold">{copy.title}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{copy.description}</p>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={200}
          rows={5}
          placeholder={copy.bodyPlaceholder}
          className="mt-4 w-full resize-none rounded-xl border bg-muted/15 px-3.5 py-3 text-[15px] leading-relaxed outline-none transition placeholder:text-muted-foreground focus:border-primary/40 focus:bg-background"
        />
        {images.length > 0 && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {images.map((url) => (
              <div key={url} className="group relative aspect-square overflow-hidden rounded-xl border bg-muted/30">
                <img src={url} alt="配图" className="h-full w-full object-cover" />
                <button
                  type="button"
                  aria-label="移除图片"
                  onClick={() => setImages((prev) => prev.filter((item) => item !== url))}
                  className="absolute right-1.5 top-1.5 rounded-full bg-background/90 p-1 text-foreground shadow-sm"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition hover:border-primary/40 hover:text-foreground">
              <ImagePlus className="h-3.5 w-3.5" />
              {uploading ? '上传中…' : images.length ? `配图 ${images.length}/3` : '加图'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={(e) => {
                  void pickImages(e.target.files)
                  e.target.value = ''
                }}
              />
            </label>
            <span className="text-xs text-muted-foreground">{body.length}/200</span>
          </div>
          <Button disabled={submitting || uploading || !body.trim()} onClick={() => void submit()}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {copy.action}
          </Button>
        </div>
      </section>
    )
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="text-base font-semibold">{copy.title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{copy.description}</p>
      <div className="mt-4">
        <label htmlFor="post-title" className="sr-only">
          标题
        </label>
        <Input
          id="post-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder={copy.titlePlaceholder}
          className="h-12 border-0 px-1 text-lg font-semibold shadow-none focus-visible:ring-0"
        />
        <MarkdownEditor
          value={body}
          onChange={setBody}
          placeholder={copy.bodyPlaceholder}
          minHeight={kind === 'question' ? 200 : 300}
          compact
        />
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          {kind === 'question' ? '提问可以只写标题，正文留空。' : '发布后仍可编辑。'}
        </span>
        <Button disabled={submitting} onClick={() => void submit()}>
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {copy.action}
        </Button>
      </div>
    </section>
  )
}
