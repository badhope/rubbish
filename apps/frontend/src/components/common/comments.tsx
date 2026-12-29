import { MedalButton } from '@/components/growth/medal'
import { useInlineReward } from '@/components/growth/feedback'
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { BadgeCheck, Flag, ImagePlus, Loader2, MessageSquare, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { uploadForumImage } from '@/lib/forum'
import { MarkdownContent } from '@/components/common/markdown-content'
import { mediaThumb } from '@/lib/media'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import {
  useComments,
  useCreateComment,
  useDeleteComment,
  useRespondComment,
  type CommentItem,
  type CommentKind,
} from '@/hooks/api/use-comments'
import { useClampPage } from '@/hooks/use-clamp-page'
import { useAuth } from '@/hooks/use-auth'
import { extractError, formatDateTime } from '@/lib/utils'
import { trackProductEvent, trackProductEventOnce } from '@/lib/product-events'
import { ConfirmDialog } from '@/components/common/confirm-dialog'

// 超过 160 字的评论默认折叠，展开/收起切换。
function LongText({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 160
  if (!long) {
    return <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">{text}</p>
  }
  return (
    <div>
      <p
        className={
          'mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground/90 ' +
          (open ? '' : 'line-clamp-3')
        }
      >
        {text}
      </p>
      <button
        onClick={() => setOpen((v) => !v)}
        className="mt-1 text-xs text-primary hover:underline"
      >
        {open ? '收起' : '展开全文'}
      </button>
    </div>
  )
}

const KIND_META: Record<CommentKind, { label: string; hint: string; tone: string }> = {
  note: { label: '留言', hint: '普通留言', tone: 'border-border text-muted-foreground' },
  question: {
    label: '提问',
    hint: '请作者说清楚一个前提、方法或结论',
    tone: 'border-amber-300/70 bg-amber-50 dark:bg-amber-500/12 text-amber-800 dark:text-amber-300',
  },
  supplement: {
    label: '补充',
    hint: '补一个材料、数据或不同视角',
    tone: 'border-emerald-300/70 bg-emerald-50 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-300',
  },
  challenge: {
    label: '反对',
    hint: '不同意这个判断，说明理由',
    tone: 'border-rose-300/70 bg-rose-50 dark:bg-rose-500/12 text-rose-800 dark:text-rose-300',
  },
}

const KIND_OPTIONS: { value: CommentKind; label: string }[] = [
  { value: 'question', label: '提问' },
  { value: 'supplement', label: '补充' },
  { value: 'challenge', label: '反对' },
]

// 读者评论区：游客可见可读，登录后可发言；不可编辑（时间线保持诚实），
// 可删自己的评论，管理员可删任何评论（审计留痕）。作者可对一条留言做一次公开回应。
export function Comments({ resourceId, title }: { resourceId: number; title?: string }) {
  const { isAuthenticated } = useAuth()
  const qc = useQueryClient()
  const [page, setPage] = useState(1)
  const mainFileRef = useRef<HTMLInputElement | null>(null)
  const replyFileRef = useRef<HTMLInputElement | null>(null)
  const [draft, setDraft] = useState('')
  const [kind, setKind] = useState<CommentKind>('question')
  const [responding, setResponding] = useState<{ id: number; author: string } | null>(null)
  const [responseDraft, setResponseDraft] = useState('')
  const [reporting, setReporting] = useState<{ id: number; body: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; author: string } | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  // 一层楼回复：只挂顶层评论，回复的回复继续挂在同一个根上。
  const [replyTo, setReplyTo] = useState<{ id: number; author: string } | null>(null)
  const [replyDraft, setReplyDraft] = useState('')
  const [replyKind, setReplyKind] = useState<CommentKind>('question')
  const { data, isLoading, isError, refetch } = useComments(resourceId, page)
  useClampPage(page, data?.meta.total_pages, setPage)
  const createMut = useCreateComment(resourceId)
  const reward = useInlineReward()
  const deleteMut = useDeleteComment(resourceId)
  const respondMut = useRespondComment(resourceId)
  const { user } = useAuth()

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const anchor = (e.nativeEvent as SubmitEvent).submitter
    const body = draft.trim()
    if (!body) return
    try {
      const posted = await createMut.mutateAsync({ body, kind })
      trackProductEvent('comment_submit', {
        path: `/catalog/${resourceId}`,
        resourceId,
        detail: kind,
      })
      setDraft('')
      setPage(1)
      reward.show('comment', posted?.xp_awarded, '回应已发布', anchor)
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status
      if (status === 401) {
        toast.error('登录状态已过期，请重新登录')
      } else {
        toast.error('发布失败，稍后再试')
      }
    }
  }

  const onRespond = async () => {
    if (!responding || !responseDraft.trim()) return
    try {
      await respondMut.mutateAsync({ commentId: responding.id, body: responseDraft.trim() })
      toast.success('作者回应已发布')
      setResponding(null)
      setResponseDraft('')
    } catch (err) {
      const status = (err as { response?: { status?: number; data?: { detail?: string } } })
        .response?.status
      if (status === 409) toast.error('这条留言已经回应过')
      else toast.error('回应失败，稍后再试')
    }
  }

  const onDelete = async () => {
    if (!deleteTarget) return
    const id = deleteTarget.id
    setDeleteTarget(null)
    try {
      await deleteMut.mutateAsync(id)
      toast.success('已删除')
    } catch {
      toast.error('删除失败')
    }
  }

  async function submitReport() {
    if (!reporting || !reporting.body.trim()) return
    setReportLoading(true)
    try {
      await api.post('/forum/content-reports', {
        target_type: 'comment',
        target_id: reporting.id,
        reason: reporting.body.trim(),
      })
      toast.success('已举报，站务会尽快处理')
      setReporting(null)
    } catch (err) {
      toast.error(
        (err as { response?: { data?: { detail?: string } } }).response?.data?.detail ||
          '举报失败，稍后再试',
      )
    } finally {
      setReportLoading(false)
    }
  }

  const onReply = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const anchor = event.currentTarget
    if (!replyTo || !replyDraft.trim()) return
    try {
      const posted = await createMut.mutateAsync({
        body: replyDraft.trim(),
        kind: replyKind,
        parent_id: replyTo.id,
      })
      setReplyTo(null)
      setReplyDraft('')
      reward.show('reply', posted?.xp_awarded, '回复已发布', anchor)
    } catch (err) {
      const status = (err as { response?: { status?: number; data?: { detail?: string } } })
        .response?.status
      if (status === 401) toast.error('登录状态已过期，请重新登录')
      else if (status === 422) toast.error('这条评论不支持再回复')
      else toast.error('回复失败，稍后再试')
    }
  }

  const threads = (() => {
    const items = data?.data ?? []
    const byParent = new Map<number, CommentItem[]>()
    for (const item of items) {
      if (!item.parent_id) continue
      const arr = byParent.get(item.parent_id) ?? []
      arr.push(item)
      byParent.set(item.parent_id, arr)
    }
    const ids = new Set(items.map((item) => item.id))
    const roots = items.filter((item) => !item.parent_id || !ids.has(item.parent_id))
    return roots.map((root) => ({ root, children: byParent.get(root.id) ?? [] }))
  })()

  // 单条评论（含作者回应、举报、删除）；回复的回复都挂同一个根评论，避免多层缩进。
  const renderRow = (c: CommentItem, threadRoot: CommentItem, isChild: boolean) => {
    const mine = user?.id === c.user_id
    return (
      <div className={isChild ? 'rounded-lg bg-card px-3 py-2' : ''}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {c.author_avatar_url ? (
              <img
                src={mediaThumb(c.author_avatar_url, 48)}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-5 w-5 rounded-full object-cover"
              />
            ) : null}
            <p className="text-sm font-medium">{c.author_name}</p>
            {c.primary_badge && <MedalButton medal={c.primary_badge} primary />}
            {c.author_verified ? (
              <BadgeCheck className="h-3.5 w-3.5 text-sky-500" aria-label="官方认证" />
            ) : null}
            {!isChild && c.pinned ? <span className="rounded-full border border-primary/40 bg-primary/[0.06] px-2 py-0.5 text-[10px] text-primary">作者置顶</span> : null}
            {isChild && (
              <span className="text-[11px] text-muted-foreground">
                回复 {threadRoot.author_name}
              </span>
            )}
            {c.kind !== 'note' && (
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] ${KIND_META[c.kind].tone}`}
              >
                {KIND_META[c.kind].label}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <time className="text-xs text-muted-foreground">{formatDateTime(c.created_at)}</time>
            {isAuthenticated ? (
              <button
                onClick={() => {
                  setReplyTo({ id: threadRoot.id, author: threadRoot.author_name })
                  setReplyDraft(`@${threadRoot.author_name} `)
                }}
                aria-label={`回复 ${c.author_name}`}
                className="text-xs text-muted-foreground transition-colors hover:text-primary"
              >
                {isChild ? '再说一句' : '回复'}
              </button>
            ) : null}
            {!isChild && c.can_respond && isAuthenticated ? (
              <button
                onClick={async () => {
                  try { await api.post(`/comments/${c.id}/pin`); toast.success('置顶状态已更新'); void qc.invalidateQueries({ queryKey: ['comments'] }) }
                  catch (e: unknown) { toast.error(extractError(e, '操作失败')) }
                }}
                aria-label={c.pinned ? '取消置顶评论' : '置顶评论'}
                className={`text-xs transition-colors hover:text-primary ${c.pinned ? 'text-primary' : 'text-muted-foreground'}`}
              >
                {c.pinned ? '取消置顶' : '置顶'}
              </button>
            ) : null}
            {!mine && isAuthenticated ? (
              <button
                onClick={() => setReporting({ id: c.id, body: '' })}
                aria-label="举报评论"
                className="text-muted-foreground transition-colors hover:text-amber-600"
              >
                <Flag className="h-3.5 w-3.5" />
              </button>
            ) : null}
            {(mine || user?.is_admin) && (
              <button
                onClick={() => setDeleteTarget({ id: c.id, author: c.author_name })}
                disabled={deleteMut.isPending}
                aria-label="删除评论"
                className="text-muted-foreground transition-colors hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        {c.body.includes('![') ? <div className="mt-1.5"><MarkdownContent text={c.body} /></div> : <LongText text={c.body} />}
        {c.author_response ? (
          <div className="mt-2 rounded-lg border-l-2 border-primary bg-primary/5 px-3 py-2">
            <p className="text-xs font-medium text-primary">作者回应</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
              {c.author_response}
            </p>
            {c.author_responded_at && (
              <time className="mt-1 block text-[11px] text-muted-foreground">
                {formatDateTime(c.author_responded_at)}
              </time>
            )}
          </div>
        ) : c.can_respond ? (
          responding?.id === c.id ? (
            <div className="mt-2 space-y-2 rounded-lg border bg-card p-3">
              <Textarea
                value={responseDraft}
                onChange={(e) => setResponseDraft(e.target.value)}
                aria-label={`回应 ${c.author_name} 的留言`}
                placeholder="作者回应会公开显示在这条留言下方；请直接回答，不辩解、不删改原留言。≤1000 字。"
                rows={2}
                maxLength={1000}
              />
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setResponding(null)
                    setResponseDraft('')
                  }}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={respondMut.isPending || !responseDraft.trim()}
                  onClick={onRespond}
                >
                  {respondMut.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                  发布回应
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setResponding({ id: c.id, author: c.author_name })
                setResponseDraft('')
              }}
              className="mt-2 text-xs text-primary hover:underline"
            >
              回应这条留言
            </button>
          )
        ) : null}
      </div>
    )
  }

  const total = data?.meta.total ?? 0

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageSquare className="h-4 w-4 text-primary" />
          读者回应
          {reward.line}
          {total > 0 && (
            <span className="text-sm font-normal text-muted-foreground">（{total}）</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {isAuthenticated ? (
          <form onSubmit={onSubmit} className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-muted-foreground">这条留言是</span>
              {KIND_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={kind === option.value}
                  onClick={() => setKind(option.value)}
                  className={
                    'rounded-full border px-3 py-1 text-xs transition-colors ' +
                    (kind === option.value
                      ? KIND_META[option.value].tone
                      : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground')
                  }
                >
                  {option.label}
                </button>
              ))}
            </div>
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={() =>
                trackProductEventOnce('comment_open', String(resourceId), {
                  path: `/catalog/${resourceId}`,
                  resourceId,
                })
              }
              aria-label={title ? `回应作品《${title}》` : '写下读者回应'}
              placeholder={`${KIND_META[kind].hint}（≤1000 字，发布后不可编辑）`}
              rows={3}
              maxLength={1000}
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {draft.length}/1000 · 发布后不可编辑
              </span>
              <div className="flex items-center gap-1.5">
                <input ref={mainFileRef} type="file" accept="image/*" className="hidden" onChange={async (e) => {
                  const f = e.target.files?.[0]; e.target.value = ''
                  if (!f) return
                  try { const url = await uploadForumImage(f); setDraft((d) => `${d}${d ? '\n' : ''}![图片](${url})\n`) }
                  catch { toast.error('图片上传失败') }
                }} />
                <Button type="button" variant="ghost" size="sm" className="h-8 px-2" onClick={() => mainFileRef.current?.click()} aria-label="插入图片"><ImagePlus className="h-4 w-4" /></Button>
                <Button type="submit" size="sm" disabled={createMut.isPending || !draft.trim()}>
                  {createMut.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                  发布回应
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-card px-4 py-3">
            <p className="text-sm text-muted-foreground">
              未登录可阅读评论；登录后可参与讨论。
            </p>
            <Button asChild size="sm" variant="outline">
              <Link to="/login" search={{ redirect: `/catalog/${resourceId}` }}>
                登录参与
              </Link>
            </Button>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-3 py-2" aria-hidden>
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="animate-pulse space-y-1.5 rounded-lg border p-3">
                <div className="h-3 w-28 rounded bg-muted" />
                <div className="h-3 w-full rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <p className="py-2 text-sm text-muted-foreground">
            评论加载失败，
            <button className="text-primary hover:underline" onClick={() => refetch()}>
              重试
            </button>
          </p>
        ) : total === 0 ? (
          <div className="flex items-start gap-3 border-t py-5 text-sm text-muted-foreground">
            <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-primary/60" />
            <div>
              <p className="font-medium text-foreground">还没有回应</p>
              <p className="mt-1 text-xs">第一个问题或补充的位置留给你。</p>
            </div>
          </div>
        ) : (
          <ul className="space-y-3">
            {threads.map(({ root, children }) => (
              <li key={root.id} className="border-b pb-3 last:border-0">
                {renderRow(root, root, false)}
                {children.length > 0 && (
                  <ul className="mt-2 space-y-2 border-l-2 border-border/60 pl-3">
                    {children.map((child) => (
                      <li key={child.id}>{renderRow(child, root, true)}</li>
                    ))}
                  </ul>
                )}
                {replyTo?.id === root.id ? (
                  <div className="mt-2 space-y-2 rounded-lg border bg-card p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-xs text-muted-foreground">回复这条</span>
                      {KIND_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={replyKind === option.value}
                          onClick={() => setReplyKind(option.value)}
                          className={
                            'rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ' +
                            (replyKind === option.value
                              ? KIND_META[option.value].tone
                              : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground')
                          }
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                    <Textarea
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      aria-label={`回复 ${root.author_name}`}
                      placeholder={`回复 @${root.author_name}（≤1000 字）`}
                      rows={2}
                      maxLength={1000}
                      autoFocus
                    />
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">{replyDraft.length}/1000</span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setReplyTo(null)
                            setReplyDraft('')
                          }}
                        >
                          取消
                        </Button>
                        <input ref={replyFileRef} type="file" accept="image/*" className="hidden" onChange={async (e) => {
                          const f = e.target.files?.[0]; e.target.value = ''
                          if (!f) return
                          try { const url = await uploadForumImage(f); setReplyDraft((d) => `${d}${d ? '\n' : ''}![图片](${url})\n`) }
                          catch { toast.error('图片上传失败') }
                        }} />
                        <Button type="button" variant="ghost" size="sm" className="h-8 px-2" onClick={() => replyFileRef.current?.click()} aria-label="插入图片"><ImagePlus className="h-4 w-4" /></Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={createMut.isPending || !replyDraft.trim()}
                          onClick={onReply}
                        >
                          {createMut.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                          发布回复
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {data && data.meta.total_pages > 1 && (
          <div className="flex items-center justify-between text-sm">
            <Button
              variant="ghost"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              上一页
            </Button>
            <span className="text-xs text-muted-foreground">
              第 {data.meta.page} / {data.meta.total_pages} 页
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={page >= data.meta.total_pages}
              onClick={() => setPage((p) => p + 1)}
            >
              下一页
            </Button>
          </div>
        )}
      </CardContent>

      <Dialog open={Boolean(reporting)} onOpenChange={(o) => !o && setReporting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>举报这条评论</DialogTitle>
            <DialogDescription>
              写清问题（广告、辱骂、侵权等）。恶意举报会被记录；站务可驳回、下架评论或停用作者。
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reporting?.body ?? ''}
            onChange={(e) =>
              setReporting((prev) => (prev ? { ...prev, body: e.target.value } : prev))
            }
            aria-label="填写举报原因"
            maxLength={200}
            rows={3}
            placeholder="举报原因（≤200 字）"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setReporting(null)}>
              取消
            </Button>
            <Button
              onClick={submitReport}
              disabled={reportLoading || !reporting?.body.trim()}
            >
              {reportLoading ? '提交中…' : '提交举报'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="删除这条评论？"
        description={
          deleteTarget
            ? `评论会从作品页立即移除，且不能恢复。作者：${deleteTarget.author}。`
            : undefined
        }
        confirmText="删除评论"
        destructive
        onConfirm={() => void onDelete()}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      />
    </Card>
  )
}
