import { useState, type CSSProperties, type FormEvent } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Heart, ImagePlus, MessageCircle, PenLine, Send, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'

import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { extractError } from '@/lib/utils'
import { uploadForumImage } from '@/lib/forum'
import { Masthead } from '@/components/layout/masthead'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { InlineLoading, LoadingSkeleton, ErrorState, EmptyState } from '@/components/common/state'
import { formatRelativeTime } from '@/lib/time'

interface Author {
  id: number
  username: string
  display_name?: string | null
  avatar_url?: string | null
}

interface Thought {
  id: number
  body: string
  images: string[]
  like_count: number
  reply_count: number
  viewer_liked: boolean
  mine: boolean
  created_at: string
  author: Author
}

interface ThoughtList {
  data: Thought[]
  meta: { page: number; page_size: number; total: number }
}

interface ThoughtReply {
  id: number
  body: string
  created_at: string
  mine: boolean
  author: Author
}

type Tab = 'latest' | 'hot'

export const Route = createFileRoute('/thoughts')({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    search.tab === 'hot' ? { tab: 'hot' } : {},
  component: ThoughtsPage,
})


function nameOf(a: Author): string {
  return a.display_name || a.username
}

function Avatar({ author, size = 36 }: { author: Author; size?: number }) {
  if (author.avatar_url) {
    return (
      <img
        src={author.avatar_url}
        alt=""
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-medium text-primary"
      style={{ width: size, height: size }}
    >
      {nameOf(author).slice(0, 1)}
    </span>
  )
}

function ThoughtsPage() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const search = Route.useSearch()
  const isAuthed = useAuthStore((s) => Boolean(s.user))
  const tab: Tab = search.tab === 'hot' ? 'hot' : 'latest'
  const [draft, setDraft] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)

  const listQ = useQuery({
    queryKey: ['thoughts', tab],
    queryFn: async () =>
      (await api.get<ThoughtList>('/thoughts', { params: { tab, page: 1, page_size: 20 } })).data,
    staleTime: 20_000,
  })

  const createMut = useMutation({
    mutationFn: async () => (await api.post<Thought>('/thoughts', { body: draft.trim(), images })).data,
    onSuccess: () => {
      setDraft('')
      setImages([])
      toast.success('想法已发布')
      void qc.invalidateQueries({ queryKey: ['thoughts'] })
    },
    onError: (err) => toast.error(extractError(err, '发布没成功')),
  })

  const likeMut = useMutation({
    mutationFn: async (id: number) => (await api.post(`/thoughts/${id}/like`)).data as { active: boolean; like_count: number },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['thoughts'] }),
    onError: (err) => toast.error(extractError(err, '操作没成功')),
  })

  const deleteMut = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/thoughts/${id}`)
    },
    onSuccess: () => {
      toast.success('已删除')
      void qc.invalidateQueries({ queryKey: ['thoughts'] })
    },
    onError: (err) => toast.error(extractError(err, '删除没成功')),
  })

  async function pickImages(files: FileList | null) {
    if (!files?.length) return
    const room = 3 - images.length
    const picked = Array.from(files).slice(0, room)
    if (!picked.length) {
      validationError('最多 3 张图片')
      return
    }
    setUploading(true)
    try {
      const urls: string[] = []
      for (const file of picked) {
        urls.push(await uploadForumImage(file))
      }
      setImages((prev) => [...prev, ...urls].slice(0, 3))
    } catch (err) {
      toast.error(extractError(err, '图片上传没成功'))
    } finally {
      setUploading(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!isAuthed) {
      validationError('登录后才能发布想法')
      return
    }
    if (!draft.trim()) return
    createMut.mutate()
  }

  const setTab = (next: Tab) => {
    if (next === tab) return
    void navigate({
      to: '/thoughts',
      search: next === 'hot' ? { tab: 'hot' } : {},
      replace: true,
    })
  }

  const thoughts = listQ.data?.data ?? []

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-7 sm:py-10">
      <Masthead
        title="想法"
        note="一句话、一小段，或者三张图。短也可以认真，这里不要求你写完整。"
      />

      {isAuthed ? (
        <form onSubmit={submit} className="mb-6 rounded-2xl border bg-card p-4">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={200}
            rows={3}
            placeholder="此刻在想什么？最多 200 字。"
            className="w-full resize-none rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2.5 text-[15px] leading-relaxed outline-none transition placeholder:text-muted-foreground focus:border-primary/40 focus:bg-background"
          />
          {images.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {images.map((url, i) => (
                <div key={url} className="group relative aspect-square overflow-hidden rounded-xl border bg-muted/30">
                  <img src={url} alt={`配图 ${i + 1}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label="移除图片"
                    onClick={() => setImages((prev) => prev.filter((x) => x !== url))}
                    className="absolute right-1.5 top-1.5 rounded-full bg-background/90 p-1 text-foreground shadow-sm transition hover:bg-background"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition hover:border-primary/40 hover:text-foreground ${
                  images.length >= 3 || uploading ? 'pointer-events-none opacity-50' : ''
                }`}
              >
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
              <span className="text-xs text-muted-foreground">{draft.length}/200</span>
            </div>
            <Button
              type="submit"
              size="sm"
              className="gap-1.5 rounded-full px-4"
              disabled={createMut.isPending || !draft.trim() || uploading}
            >
              <Send className="h-3.5 w-3.5" />
              {createMut.isPending ? '发布中…' : '发布'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed bg-muted/20 px-4 py-4 text-sm">
          <span className="text-muted-foreground">登录后可以发布想法、点赞和评论。</span>
          <Button asChild size="sm" variant="outline" className="rounded-full">
            <Link to="/login" search={{ redirect: '/thoughts' }}>
              <PenLine className="mr-1.5 h-3.5 w-3.5" />
              去登录
            </Link>
          </Button>
        </div>
      )}

      <div
        className="mb-4 flex w-full gap-1 rounded-2xl border border-border/70 bg-muted/30 p-1 sm:w-fit"
        role="group"
        aria-label="想法排序"
      >
        {(['latest', 'hot'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={`flex-1 rounded-xl px-4 py-1.5 text-sm transition-colors sm:flex-none ${
              tab === value
                ? 'bg-card font-medium text-foreground shadow-sm ring-1 ring-border/70'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {value === 'latest' ? '最新' : '热门'}
          </button>
        ))}
      </div>

      {listQ.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : listQ.isError ? (
        <ErrorState message="想法没加载出来" onRetry={() => void listQ.refetch()} />
      ) : thoughts.length === 0 ? (
        <EmptyState
          title="还没有人发想法"
          description="写第一条吧，短一点也没关系。"
          action={
            isAuthed ? undefined : (
              <Button asChild variant="outline" size="sm">
                <Link to="/login" search={{ redirect: '/thoughts' }}>登录后发布</Link>
              </Button>
            )
          }
        />
      ) : (
        <ol className="space-y-4">
          {thoughts.map((t, index) => (
            <li
              key={t.id}
              className="motion-reveal"
              data-reveal="up"
              style={{ '--motion-delay': `${Math.min(index * 40, 200)}ms` } as CSSProperties}
            >
              <ThoughtCard
                thought={t}
                onLike={() => likeMut.mutate(t.id)}
                onDelete={() => deleteMut.mutate(t.id)}
                likePending={likeMut.isPending}
                deletePending={deleteMut.isPending}
                isAuthed={isAuthed}
              />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function ThoughtCard({
  thought,
  onLike,
  onDelete,
  likePending,
  deletePending,
  isAuthed,
}: {
  thought: Thought
  onLike: () => void
  onDelete: () => void
  likePending: boolean
  deletePending: boolean
  isAuthed: boolean
}) {
  const [openComments, setOpenComments] = useState(false)
  const [comment, setComment] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(thought.body)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteReply, setDeleteReply] = useState<ThoughtReply | null>(null)
  const qc = useQueryClient()
  const isAdmin = useAuthStore((s) => Boolean(s.user?.is_admin))

  const repliesQ = useQuery({
    queryKey: ['thoughts', thought.id, 'replies'],
    enabled: openComments,
    queryFn: async () => (await api.get<ThoughtReply[]>(`/thoughts/${thought.id}/replies`)).data,
  })

  const replyMut = useMutation({
    mutationFn: async () =>
      (await api.post(`/thoughts/${thought.id}/replies`, { body: comment.trim() })).data,
    onSuccess: () => {
      setComment('')
      void qc.invalidateQueries({ queryKey: ['thoughts', thought.id, 'replies'] })
      void qc.invalidateQueries({ queryKey: ['thoughts'] })
    },
    onError: (err) => toast.error(extractError(err, '评论没发出去')),
  })

  const replyDeleteMut = useMutation({
    mutationFn: async (replyId: number) => {
      await api.delete(`/thoughts/${thought.id}/replies/${replyId}`)
    },
    onSuccess: () => {
      toast.success('评论已删除')
      void qc.invalidateQueries({ queryKey: ['thoughts', thought.id, 'replies'] })
      void qc.invalidateQueries({ queryKey: ['thoughts'] })
    },
    onError: (err) => toast.error(extractError(err, '评论没删掉')),
  })

  const editMut = useMutation({
    mutationFn: async () =>
      (
        await api.patch(`/thoughts/${thought.id}`, {
          body: draft.trim(),
          images: thought.images ?? [],
        })
      ).data,
    onSuccess: () => {
      setEditing(false)
      toast.success('想法已更新')
      void qc.invalidateQueries({ queryKey: ['thoughts'] })
    },
    onError: (err) => toast.error(extractError(err, '保存失败')),
  })

  const imgs = thought.images ?? []

  return (
    <article className="rounded-2xl border bg-card p-4 sm:p-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar author={thought.author} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{nameOf(thought.author)}</p>
            <p className="text-xs text-muted-foreground">{formatRelativeTime(thought.created_at)}</p>
          </div>
        </div>
        {thought.mine || isAdmin ? (
          <div className="flex shrink-0 items-center gap-1">
            {thought.mine ? (
              <button
                type="button"
                onClick={() => {
                  setDraft(thought.body)
                  setEditing((v) => !v)
                }}
                aria-label={editing ? '取消编辑' : '编辑这条想法'}
                className="rounded-full p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                {editing ? <X className="h-4 w-4" /> : <PenLine className="h-4 w-4" />}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              disabled={deletePending}
              aria-label="删除这条想法"
              className="rounded-full p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ) : null}
      </header>

      {editing ? (
        <div className="mt-3 space-y-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            maxLength={200}
            aria-label="编辑想法正文"
            className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-[15px] leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{draft.trim().length}/200</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-md px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                取消
              </button>
              <button
                type="button"
                disabled={editMut.isPending || !draft.trim()}
                onClick={() => editMut.mutate()}
                className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {editMut.isPending ? '保存中…' : '保存修改'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-relaxed">{thought.body}</p>
      )}

      {imgs.length > 0 && (
        <div className={`mt-3 grid gap-2 ${imgs.length === 1 ? 'grid-cols-1' : imgs.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
          {imgs.map((url, i) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noreferrer"
              className={`overflow-hidden rounded-xl border bg-muted/30 ${imgs.length === 1 ? 'max-h-[420px]' : 'aspect-square'}`}
            >
              <img src={url} alt={`配图 ${i + 1}`} className="h-full w-full object-cover" loading="lazy" />
            </a>
          ))}
        </div>
      )}

      <footer className="mt-4 flex items-center gap-1 border-t border-border/60 pt-3 text-sm text-muted-foreground">
        <button
          type="button"
          disabled={!isAuthed || likePending}
          onClick={onLike}
          aria-pressed={thought.viewer_liked}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition hover:bg-muted disabled:opacity-60 ${
            thought.viewer_liked ? 'text-rose-600 dark:text-rose-400' : 'hover:text-foreground'
          }`}
        >
          <Heart className={`h-4 w-4 ${thought.viewer_liked ? 'fill-current' : ''}`} />
          {thought.like_count > 0 ? thought.like_count : '赞同'}
        </button>
        <button
          type="button"
          onClick={() => setOpenComments((v) => !v)}
          aria-expanded={openComments}
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition hover:bg-muted hover:text-foreground"
        >
          <MessageCircle className="h-4 w-4" />
          {thought.reply_count > 0 ? thought.reply_count : '评论'}
        </button>
      </footer>

      {openComments && (
        <div className="mt-3 space-y-3 rounded-xl border border-border/60 bg-muted/15 p-3">
          {repliesQ.isLoading ? (
            <InlineLoading label="评论加载中…" className="py-1" />
          ) : repliesQ.isError ? (
            <p className="text-xs text-muted-foreground">评论没加载出来。</p>
          ) : repliesQ.data?.length ? (
            <ul className="space-y-2.5">
              {repliesQ.data.map((r) => (
                <li key={r.id} className="flex items-start gap-2 text-sm">
                  <Avatar author={r.author} size={26} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{nameOf(r.author)}</span>
                      {' · '}
                      {formatRelativeTime(r.created_at)}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words leading-relaxed">{r.body}</p>
                  </div>
                  {r.mine || thought.mine || isAdmin ? (
                    <button
                      type="button"
                      onClick={() => setDeleteReply(r)}
                      disabled={replyDeleteMut.isPending}
                      aria-label="删除这条评论"
                      className="mt-0.5 shrink-0 rounded-full p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">还没有评论，来说一句。</p>
          )}

          {isAuthed ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (comment.trim()) replyMut.mutate()
              }}
              className="flex items-center gap-2"
            >
              <input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={500}
                placeholder="写一句评论…"
                className="min-h-9 flex-1 rounded-full border border-border/70 bg-background px-3.5 text-sm outline-none focus:border-primary/40"
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                className="rounded-full"
                disabled={replyMut.isPending || !comment.trim()}
              >
                发送
              </Button>
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">
              <Link to="/login" className="text-primary hover:underline">
                登录
              </Link>
              {' '}后可以评论。
            </p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="删除这条想法？"
        description="删除后不能恢复，下面的评论也不会再显示。"
        confirmText="删除"
        destructive
        onConfirm={() => {
          setConfirmDelete(false)
          onDelete()
        }}
      />
      <ConfirmDialog
        open={deleteReply !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteReply(null)
        }}
        title="删除这条评论？"
        description="删除后不能恢复。"
        confirmText="删除"
        destructive
        onConfirm={() => {
          if (deleteReply) replyDeleteMut.mutate(deleteReply.id)
          setDeleteReply(null)
        }}
      />
    </article>
  )
}
