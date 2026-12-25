import { useLang } from '@/lib/i18n'
import { useXpBubble } from '@/components/growth/xp-bubble'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { AlertTriangle, Check, Clock3, Download, Eye, FileText, Maximize2, X } from 'lucide-react'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import {
  downloadSubmissionFile,
  useAcceptAssignment,
  useDeclineAssignment,
  useMyReviewAssignments,
  useReviewAssignment,
  useReviewSubmissionDetail,
  useSubmissionDownloadTicket,
  useReviewDraft,
  useSaveReviewDraft,
  useSubmitReview,
  useUploadReviewAttachment,
} from '@/hooks/api/use-modules'
import type { AssignmentStatus, ReviewSubmit, SubmissionStatus } from '@/lib/types'
import { typeLabel } from '@/lib/resource-labels'
import { cn, extractError, formatDateTime } from '@/lib/utils'
import { isSafeExternalUrl, safeHref } from '@/lib/url-safety'
import { PageHeader } from '@/components/common/page-header'
import { ReviewerConflictCard } from '@/components/review/reviewer-conflict-card'
import { Pagination } from '@/components/common/pagination'
import { MarkdownContent } from '@/components/common/markdown-content'
import { ModuleErrorBoundary } from '@/components/common/error-boundary'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import {
  ReviewAttachmentLinks,
  ReviewAttachmentPicker,
  ReviewAttachmentUploadButton,
} from '@/components/common/review-attachments'
import {
  EMPTY_REVIEW_FORM,
  ReviewReportFields,
  normalizeReviewForm,
  type ReviewFormValue,
} from '@/components/review/review-report-fields'
import {
  TRACK_DIMENSIONS,
  dimensionIssue,
  emptyDimensionReviews,
  scoreReviewTotal,
} from '@/components/review/rubric-score-fields'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { waitingChip } from '@/components/common/waiting-chip'

/**
 * 互评详情页的摘要来自结构化元数据，正文又常常自带「摘要 / Keywords」开头。
 * 两处并排展示会像重复作品；这里只在正文开头是题录前言时剥掉，正文本身的
 * 摘要（例如没有结构化摘要的旧稿）保持不动。
 */
function stripManuscriptFrontMatter(body: string): string {
  const text = body.trim()
  const firstSection = text.search(
    /^#{1,6}\s+(?:(?:1|一)\s*[.、]?\s*)?(引言|绪论|Introduction|背景|研究背景|Related\s+Work)/im,
  )
  if (firstSection > 0) {
    const prefix = text.slice(0, firstSection)
    if (/摘\s*要|Abstract|关键词|Keywords/i.test(prefix)) {
      return text.slice(firstSection)
    }
  }
  return text
}

function SimilarityNotice({
  score,
  matches,
}: {
  score?: number | null
  matches?: Array<{ kind: 'resource' | 'submission'; id: number; title: string; score: number }>
}) {
  if (score == null || score < 35) return null
  return (
    <div className="rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50/70 p-3 text-xs dark:bg-amber-950/20">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">站内相似度 {score.toFixed(1)} / 100</Badge>
        <span className="text-muted-foreground">
          {score >= 70 ? '高度重复，建议核对' : '建议核对'} · 仅比对本站资源与已公开作品，不是外部查重系统结论
        </span>
      </div>
      {(matches?.length ?? 0) > 0 ? (
        <ul className="mt-2 space-y-1">
          {matches!.slice(0, 3).map((m) => (
            <li key={`${m.kind}-${m.id}`} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">
                {m.kind === 'resource' ? '已公开' : '作品'}：{m.title}
              </span>
              <span className="shrink-0 tabular-nums">{m.score.toFixed(1)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

interface ReviewSearch {
  tab?: 'assignments'
  status?: AssignmentStatus | 'all' | 'todo'
  overdue?: boolean | string
  page?: number
  /** 通知深链：把这一条邀请放到最上面，并给出当下能做的动作。 */
  assignment?: number
}

const STATUS_TABS: { value: AssignmentStatus | 'all' | 'todo'; label: string }[] = [
  { value: 'todo', label: '待处理' },
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待回应' },
  { value: 'accepted', label: '已接受' },
  { value: 'declined', label: '已拒绝' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已撤销' },
]

const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  pending: '待初筛',
  under_review: '互评中',
  major_revision: '待大改',
  minor_revision: '待小改',
  rework_requested: '待修改',
  resubmitted: '修改版待复核',
  accepted: '已录用',
  rejected: '已不通过',
  withdrawn: '已撤稿',
}

function submissionStatusLabel(status: string): string {
  return SUBMISSION_STATUS_LABELS[status as SubmissionStatus] ?? status
}

function statusBadge(status: AssignmentStatus) {
  switch (status) {
    case 'pending':
      return <Badge variant="secondary">待回应</Badge>
    case 'accepted':
      return <Badge className="bg-primary/15 text-primary">已接受</Badge>
    case 'declined':
      return <Badge variant="outline">已拒绝</Badge>
    case 'completed':
      return <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">已完成</Badge>
    case 'cancelled':
      return <Badge variant="outline">已撤销</Badge>
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}

export function ReviewAssignments() {
  const showXp = useXpBubble()
  const en = useLang() === 'en'
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as ReviewSearch
  // 默认「待处理」：以前默认「全部」，评过几十篇的人一进来先看到一屏 Done，
  // 真正要回应/要交意见的邀请反而被压到后面。
  const statusTab = (search.status ?? 'todo') as AssignmentStatus | 'all' | 'todo'
  const overdueOnly = search.overdue === true || search.overdue === 'true'
  const page = search.page ?? 1
  const status = statusTab === 'all' ? undefined : statusTab

  const { data, isLoading, isError, refetch } = useMyReviewAssignments(
    status,
    page,
    20,
    overdueOnly,
  )
  const linkedAssignmentId = Number(search.assignment ?? 0)
  const linkedAssignment = useReviewAssignment(linkedAssignmentId)
  const acceptMut = useAcceptAssignment()
  const declineMut = useDeclineAssignment()
  const submitMut = useSubmitReview()
  const uploadAttachmentMut = useUploadReviewAttachment()
  const saveDraftMut = useSaveReviewDraft()

  const [reviewTargetId, setReviewTargetId] = useState<number | null>(null)
  const [mobilePane, setMobilePane] = useState<'manuscript' | 'form'>('manuscript')
  const [reviewForm, setReviewForm] = useState<ReviewFormValue>(EMPTY_REVIEW_FORM)
  const [reviewAttachments, setReviewAttachments] = useState<File[]>([])
  const [dirty, setDirty] = useState(false)
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false)
  const [declineTargetId, setDeclineTargetId] = useState<number | null>(null)
  // 查看作品详情的 assignmentId（仅 pending/accepted/completed 可查）
  const [submissionViewId, setSubmissionViewId] = useState<number | null>(null)
  const draftQ = useReviewDraft(reviewTargetId ?? 0)
  // 已回填的草稿版本（assignmentId + updated_at）；草稿更新但用户未改动时允许刷新。
  const draftAppliedRef = useRef<string | null>(null)
  const dirtyRef = useRef(false)

  const markDirty = () => {
    dirtyRef.current = true
    setDirty(true)
  }

  const closeReviewNow = () => {
    setConfirmCloseOpen(false)
    setReviewTargetId(null)
    setReviewAttachments([])
    dirtyRef.current = false
    setDirty(false)
  }

  const requestCloseReview = () => {
    if (submitMut.isPending || saveDraftMut.isPending) return
    if (!dirtyRef.current) {
      closeReviewNow()
      return
    }
    setConfirmCloseOpen(true)
  }

  const updateSearch = (patch: Partial<ReviewSearch>) => {
    void navigate({
      to: '/studio/review',
      search: { tab: 'assignments', ...search, ...patch },
      replace: true,
    })
  }

  const onAccept = async (id: number) => {
    try {
      await acceptMut.mutateAsync(id)
      toast.success('已接受互评邀请')
    } catch (err) {
      toast.error(extractError(err, '没能接受互评邀请，可再试一次'))
    }
  }

  const onConfirmDecline = async () => {
    if (declineTargetId === null) return
    const id = declineTargetId
    setDeclineTargetId(null)
    try {
      await declineMut.mutateAsync(id)
      toast.success('已拒绝邀请')
    } catch (err) {
      toast.error(extractError(err, '没能拒绝互评邀请，可再试一次'))
    }
  }

  const openReviewForm = (id: number) => {
    draftAppliedRef.current = null
    dirtyRef.current = false
    setDirty(false)
    setConfirmCloseOpen(false)
    setReviewForm({ ...EMPTY_REVIEW_FORM, dimensions: emptyDimensionReviews('academic') })
    setReviewAttachments([])
    setMobilePane('manuscript')
    setReviewTargetId(id)
  }

  // 同一版本草稿只回填一次；草稿更新（其它设备保存 / 重试读取成功）且用户尚未
  // 改动时允许刷新。旧草稿可能缺字段或存成 JSON 字符串，统一走 normalizeReviewForm。
  useEffect(() => {
    if (reviewTargetId === null) return
    if (!draftQ.isSuccess) return
    const version = `${reviewTargetId}:${draftQ.data?.updated_at ?? 'empty'}`
    if (draftAppliedRef.current === version) return
    if (dirtyRef.current) {
      // 网络慢时用户已经动手填写：不能用后来返回的旧草稿覆盖用户输入。
      draftAppliedRef.current = version
      return
    }
    const payload = draftQ.data?.payload
    if (payload !== null && payload !== undefined) {
      setReviewForm(normalizeReviewForm(payload))
    }
    draftAppliedRef.current = version
  }, [draftQ.data, draftQ.isSuccess, reviewTargetId])

  const onSaveDraft = async (silent = false): Promise<boolean> => {
    if (reviewTargetId === null) return false
    try {
      const payload = normalizeReviewForm(reviewForm)
      await saveDraftMut.mutateAsync({
        id: reviewTargetId,
        payload: payload as unknown as Record<string, unknown>,
      })
      dirtyRef.current = false
      setDirty(false)
      if (!silent) toast.success('互评草稿已保存，下次打开会自动续写')
      return true
    } catch (err) {
      toast.error(extractError(err, '草稿保存失败'))
      return false
    }
  }

  const onSaveAndClose = async () => {
    const ok = await onSaveDraft(true)
    if (!ok) return
    toast.success('互评草稿已保存')
    closeReviewNow()
  }

  const onFormChange = (next: ReviewFormValue) => {
    markDirty()
    setReviewForm(next)
  }

  const onAttachmentsChange = (files: File[]) => {
    markDirty()
    setReviewAttachments(files)
  }

  const onSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault()
    if (reviewTargetId === null) return
    const form = normalizeReviewForm(reviewForm)
    if (form.special_issue && form.special_issue_reason.trim().length < 10) {
      validationError('勾选「特别篇」后必须填写不少于 10 字的理由')
      return
    }
    const dims = TRACK_DIMENSIONS[form.track]
    const incomplete = dims
      .filter((d) => dimensionIssue(d, form.dimensions[d.key]) !== null)
      .map((d) => `${d.label}（${dimensionIssue(d, form.dimensions[d.key])}）`)
    if (incomplete.length) {
      toast.error(`还有 ${incomplete.length} 个条目未完成：${incomplete.join('、')}`)
      return
    }
    const summary = scoreReviewTotal(form.track, form.dimensions)
    const body: ReviewSubmit = {
      recommendation: form.recommendation,
      scores: {
        rubric_version: '5.1',
        track: form.track,
        dimensions: Object.fromEntries(
          dims.map((d) => [
            d.key,
            {
              score: form.dimensions[d.key]?.score,
              reason: form.dimensions[d.key]?.reason.trim(),
              evidence: form.dimensions[d.key]?.evidence.trim(),
              suggestion: form.dimensions[d.key]?.suggestion.trim() ?? '',
            },
          ]),
        ),
        score: summary.total,
        grade: summary.grade,
      },
      comments_to_editor: form.comments_to_editor || undefined,
      comments_to_author: form.comments_to_author || undefined,
      is_anonymous: form.is_anonymous,
      special_issue: form.special_issue || undefined,
      special_issue_reason: form.special_issue
        ? form.special_issue_reason || '互评成员确认篇幅例外'
        : undefined,
    }
    try {
      const report = await submitMut.mutateAsync({ id: reviewTargetId, body })
      let attachmentError: unknown = null
      for (const file of reviewAttachments) {
        try {
          await uploadAttachmentMut.mutateAsync({ reportId: report.id, file })
        } catch (err) {
          attachmentError = err
          break
        }
      }
      if (attachmentError) {
        toast.warning(
          `互评意见已提交，但附件上传失败：${extractError(attachmentError, '请到已完成任务里补传')}`,
        )
      } else {
        const count = reviewAttachments.length
        const detail = en
          ? (count ? `${count} attachment${count === 1 ? '' : 's'} received. ` : '') + 'View or add files under Completed.'
          : (count ? `已收到 ${count} 个附件，` : '') + '可在「已完成」里查看或补传附件。'
        if (!showXp('review', report.xp_awarded, { detail })) {
          toast.success((en ? 'Review submitted. ' : '互评意见已提交。') + detail)
        }
      }
      closeReviewNow()
    } catch (err) {
      toast.error(extractError(err, '提交失败'))
    }
  }

  const normalizedForm = normalizeReviewForm(reviewForm)
  const missingReviewDims = TRACK_DIMENSIONS[normalizedForm.track].filter(
    (d) => dimensionIssue(d, normalizedForm.dimensions[d.key]) !== null,
  )
  const specialIssueInvalid =
    normalizedForm.special_issue && normalizedForm.special_issue_reason.trim().length < 10
  const statusCounts = data?.counts ?? {}
  const allAssignmentCount = Object.values(statusCounts).reduce((sum, n) => sum + n, 0)
  const completedCount = statusCounts.completed ?? 0
  const todoIsEmpty = statusTab === 'todo' && allAssignmentCount > 0

  return (
    <div>
      {/* Strata · web: the invitations come first; the declaration, the references and how to write
          follow the list, so a reviewer reaches the work waiting for them on the first screen. */}
      <PageHeader title="互评工作台" />

      {linkedAssignment.data ? (
        <div className="mb-4 rounded-lg border border-primary/30 bg-primary/[0.035] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] text-muted-foreground">
                通知里提到的作品
              </p>
              <h2 className="mt-1 text-lg">
                {linkedAssignment.data.submission_title || `作品 #${linkedAssignment.data.submission_id}`}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {linkedAssignment.data.status === 'pending'
                  ? '邀请还等你回应。接受后就可以写意见；不接受也没关系，说清楚就行。'
                  : linkedAssignment.data.status === 'accepted'
                    ? '你已经接受了这份邀请，可以接着写。'
                    : linkedAssignment.data.status === 'completed'
                      ? '这份互评已经交过了。'
                      : '这份邀请已经结束。'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {'pending' === linkedAssignment.data.status ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => void onAccept(linkedAssignment.data.id)}
                    disabled={acceptMut.isPending}
                  >
                    <Check className="h-4 w-4" /> 接受邀请
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDeclineTargetId(linkedAssignment.data.id)}
                    disabled={declineMut.isPending}
                  >
                    <X className="h-4 w-4" /> 拒绝
                  </Button>
                </>
              ) : null}
              {['pending', 'accepted', 'completed'].includes(linkedAssignment.data.status) ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSubmissionViewId(linkedAssignment.data.id)}
                >
                  <Eye className="h-4 w-4" /> 看作品
                </Button>
              ) : null}
              {linkedAssignment.data.status === 'accepted' ? (
                <Button size="sm" onClick={() => openReviewForm(linkedAssignment.data.id)}>
                  <FileText className="h-4 w-4" /> 继续写
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}



      <div
        role="tablist"
        aria-label="按互评状态筛选"
        className="scroll-fade-x mb-5 -mx-1 flex flex-nowrap items-center gap-1 overflow-x-auto border-b px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {STATUS_TABS.map((t) => {
          const active = statusTab === t.value
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => updateSearch({ status: t.value, page: 1 })}
              className={cn(
                'shrink-0 rounded-md px-2.5 py-1.5 text-xs transition-colors',
                active
                  ? 'bg-primary/10 font-medium text-primary'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {t.label}
              {(() => {
                const counts = data?.counts ?? {}
                const value =
                  t.value === 'todo'
                    ? (counts.pending ?? 0) + (counts.accepted ?? 0)
                    : t.value === 'all'
                      ? Object.values(counts).reduce((sum, n) => sum + n, 0)
                      : (counts[t.value] ?? 0)
                return value > 0 ? (
                  <span className={cn('ml-1 tabular-nums', active ? 'text-primary/70' : 'text-muted-foreground/70')}>
                    {value}
                  </span>
                ) : null
              })()}
            </button>
          )
        })}
      </div>

      {(data?.overdue_count ?? 0) > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => updateSearch({ overdue: overdueOnly ? undefined : true, page: 1 })}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 transition-colors',
              overdueOnly
                ? 'border-destructive/40 bg-destructive/10 text-destructive'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300',
            )}
          >
            <Clock3 className="h-3.5 w-3.5" />
            {overdueOnly ? '正在看逾期任务，点此查看全部待处理' : `${data?.overdue_count} 个任务已过截止`}
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : isError ? (
        <ErrorState message="互评任务加载失败，可重试。" onRetry={() => refetch()} />
      ) : !data || data.data.length === 0 ? (
        <EmptyState
          title={todoIsEmpty ? '待处理队列是空的' : '暂无互评任务'}
          description={
            todoIsEmpty
              ? `目前没有待回应或已接受的互评；你已完成 ${completedCount} 条，可以切到「全部」回看。`
              : '内容整理分配互评任务后会显示在这里。'
          }
          action={
            todoIsEmpty ? (
              <Button size="sm" variant="outline" onClick={() => updateSearch({ status: 'all', page: 1 })}>
                查看全部 {allAssignmentCount} 条
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="divide-y border-y">
          {data.data.map((a) => {
            const isOverdue =
              Boolean(a.due_date) &&
              (a.status === 'pending' || a.status === 'accepted') &&
              new Date(a.due_date as string).getTime() < Date.now()
            return (
            <div key={a.id} className="py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-medium leading-snug">
                    {a.submission_title ?? `#${a.submission_id}`}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {statusBadge(a.status)}
                    {(a.status === 'pending' || a.status === 'accepted') &&
                      waitingChip(a.invited_at, {
                        urgentAfterDays: 5,
                        urgentSuffix: ' · 请尽快',
                      })}
                    <span>邀请于 {formatDateTime(a.invited_at)}</span>
                    {a.due_date && (
                      <span className={isOverdue ? 'font-medium text-destructive' : undefined}>
                        · {isOverdue ? '已逾期' : '截止'} {formatDateTime(a.due_date)}
                      </span>
                    )}
                    {a.completed_at && (
                      <span>· 完成于 {formatDateTime(a.completed_at)}</span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {['pending', 'accepted', 'completed'].includes(a.status) && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSubmissionViewId(a.id)}
                    >
                      <Eye className="h-4 w-4" /> 查看作品
                    </Button>
                  )}
                  {a.status === 'pending' && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => onAccept(a.id)}
                        disabled={acceptMut.isPending}
                      >
                        <Check className="h-4 w-4" /> 接受邀请
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDeclineTargetId(a.id)}
                        disabled={declineMut.isPending}
                      >
                        <X className="h-4 w-4" /> 拒绝
                      </Button>
                    </>
                  )}
                  {a.status === 'accepted' && (
                    <Button size="sm" onClick={() => openReviewForm(a.id)}>
                      <FileText className="h-4 w-4" /> 写互评意见
                    </Button>
                  )}
                  {a.status === 'completed' && (
                    <Badge variant="outline" className="gap-1">
                      <Eye className="h-3 w-3" /> 意见已提交
                    </Badge>
                  )}
                </div>
              </div>
              {a.status === 'completed' && a.report_id && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
                  <ReviewAttachmentLinks
                    reportId={a.report_id}
                    attachments={a.attachments}
                  />
                  <ReviewAttachmentUploadButton
                    reportId={a.report_id}
                    onUploaded={() => void refetch()}
                  />
                </div>
              )}
            </div>
          )
          })}
        </div>
      )}

      {data && (
        <Pagination
          page={data.meta.page}
          totalPages={data.meta.total_pages}
          onPageChange={(p) => updateSearch({ page: p })}
        />
      )}

      <section className="review-before" aria-labelledby="review-before-head">
        <h2 id="review-before-head" className="web-section-head">写意见之前</h2>
        <p className="review-before-note">
          写互评意见：先过四问，再按作品类型逐项核对。可以写 Markdown，也可以先看作者/内容整理两个视角；作品默认下载 Word，也能切 PDF。
        </p>
        <div className="mb-4">
          <ReviewerConflictCard />
        </div>
      <div className="mb-4 rounded-md border border-dashed bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
        <span className="mr-2 font-medium text-foreground">互评参考：</span>
        <a className="font-medium text-primary hover:underline" href="/templates/rubbish-submission-template.docx" download>
          Word 模板
        </a>
        <span className="mx-2">·</span>
        <a className="font-medium text-primary hover:underline" href="/templates/rubbish-submission-template-word.md" download>
          排版说明
        </a>
        <span className="mx-2">·</span>
        <a className="font-medium text-primary hover:underline" href="/templates/rubbish-editorial-standards.md" download>
          内容整理规范
        </a>
        <span className="mx-2">·</span>
        <Link className="font-medium text-primary hover:underline" to="/guide" search={{ tab: 'authors' }}>
          发布指南
        </Link>
        <div className="mt-1">互评时请对照发布规范看结构、材料、出处和完成度，不必套研究模板。</div>
      </div>
      </section>

      {/* 互评报告 Dialog */}
      <Dialog
        open={reviewTargetId !== null}
        onOpenChange={(o) => {
          if (!o) requestCloseReview()
        }}
      >
        <DialogContent mobileFullscreen mobilePadding={0} className="h-[82dvh] max-h-none w-auto max-w-none overflow-hidden rounded-2xl p-0 sm:h-[96dvh] sm:max-h-[96dvh] sm:w-[96vw] sm:max-w-[96vw] sm:rounded-lg">
          <div className="flex h-full min-h-0 flex-col">
            <DialogHeader className="shrink-0 border-b px-5 py-4">
              <DialogTitle>互评工作台</DialogTitle>
              <DialogDescription>
                电脑端左侧读稿、右侧打分；手机端在下方切换「读作品 / 写互评」。草稿保存在服务端，换设备也能续写。
                {dirty ? (
                  <span className="ml-1 font-medium text-amber-700 dark:text-amber-300">· 有未保存修改</span>
                ) : null}
              </DialogDescription>
            </DialogHeader>
            <Tabs
              value={mobilePane}
              onValueChange={(v) => setMobilePane(v as 'manuscript' | 'form')}
              className="shrink-0 border-b px-4 py-2 lg:hidden"
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="manuscript">读作品</TabsTrigger>
                <TabsTrigger value="form">写互评</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1fr)_440px] lg:overflow-hidden">
              <div
                className={`shrink-0 border-b px-5 py-4 lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r ${
                  mobilePane === 'form' ? 'hidden lg:block' : ''
                }`}
              >
                {reviewTargetId !== null && (
                  <ModuleErrorBoundary name="稿件阅读区" resetKeys={[reviewTargetId]}>
                    <ReviewManuscriptPane assignmentId={reviewTargetId} />
                  </ModuleErrorBoundary>
                )}
              </div>
              <form
                onSubmit={onSubmitReview}
                className={`flex flex-col lg:min-h-0 ${
                  mobilePane === 'manuscript' ? 'hidden lg:flex' : ''
                }`}
              >
                <div className="space-y-4 px-4 py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                  {draftQ.isError && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs leading-5 text-destructive"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <p className="min-w-0 flex-1">
                        没能读取上次保存的草稿，当前显示的可能是空表单。请先重试读取；恢复前暂时不能保存草稿，避免覆盖旧稿。
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void draftQ.refetch()}
                        disabled={draftQ.isFetching}
                      >
                        {draftQ.isFetching ? '读取中…' : '重试读取'}
                      </Button>
                    </div>
                  )}
                  {draftQ.isLoading && (
                    <p className="text-xs text-muted-foreground">正在读取上次保存的草稿…</p>
                  )}
                  <ModuleErrorBoundary name="互评表单" resetKeys={[reviewTargetId]}>
                    <ReviewReportFields
                      value={reviewForm}
                      onChange={onFormChange}
                      disabled={submitMut.isPending}
                    />
                    <ReviewAttachmentPicker
                      files={reviewAttachments}
                      onChange={onAttachmentsChange}
                      disabled={submitMut.isPending}
                    />
                  </ModuleErrorBoundary>
                </div>
                <DialogFooter className="sticky bottom-0 flex-col border-t bg-background px-4 py-3 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={requestCloseReview}
                    disabled={submitMut.isPending || saveDraftMut.isPending}
                  >
                    取消
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void onSaveDraft()}
                    disabled={saveDraftMut.isPending || submitMut.isPending || draftQ.isError}
                    title={draftQ.isError ? '请先重试读取旧草稿，避免覆盖' : undefined}
                  >
                    {saveDraftMut.isPending ? '保存中…' : '保存草稿'}
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      submitMut.isPending ||
                      missingReviewDims.length > 0 ||
                      specialIssueInvalid
                    }
                  >
                    {submitMut.isPending
                      ? '提交中…'
                      : missingReviewDims.length > 0
                        ? `还差 ${missingReviewDims.length} 项`
                        : '提交互评意见'}
                  </Button>
                </DialogFooter>
              </form>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 未保存内容确认：点遮罩、按 Esc 或点取消都不该让用户白写一场 */}
      <Dialog
        open={confirmCloseOpen}
        onOpenChange={(o) => {
          if (!o && !saveDraftMut.isPending) setConfirmCloseOpen(false)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>还有未保存的互评内容</DialogTitle>
            <DialogDescription>
              可以直接保存草稿后关闭，下次打开会接着写；不保存关闭会丢失本次填写。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmCloseOpen(false)}
              disabled={saveDraftMut.isPending}
            >
              继续填写
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={closeReviewNow}
              disabled={saveDraftMut.isPending}
            >
              不保存并关闭
            </Button>
            <Button
              type="button"
              onClick={() => void onSaveAndClose()}
              disabled={saveDraftMut.isPending}
            >
              {saveDraftMut.isPending ? '保存中…' : '保存草稿并关闭'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 拒绝确认 */}
      <Dialog
        open={declineTargetId !== null}
        onOpenChange={(o) => !o && setDeclineTargetId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>拒绝互评邀请</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            拒绝后将无法再为该作品提交互评意见。确认拒绝吗？
          </p>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeclineTargetId(null)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={onConfirmDecline}
              disabled={declineMut.isPending}
            >
              {declineMut.isPending ? '处理中…' : '确认拒绝'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 作品详情 Dialog —— 单盲剥离仅作用于作者侧的 review reports；
          评议成员需要看完整作品（abstract / file_path / keywords / jel_codes） */}
      <SubmissionDetailDialog
        assignmentId={submissionViewId}
        onClose={() => setSubmissionViewId(null)}
      />
    </div>
  )
}

function SubmissionDownloadLinks({
  submissionId,
  compact = false,
}: {
  submissionId: number
  compact?: boolean
}) {
  const pdfTicket = useSubmissionDownloadTicket(submissionId, 'pdf')
  const docxTicket = useSubmissionDownloadTicket(submissionId, 'docx')
  const isWeChat = /MicroMessenger/i.test(navigator.userAgent)
  const [wechatUrl, setWechatUrl] = useState<string | null>(null)

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('下载链接已复制')
    } catch {
      const input = document.createElement('textarea')
      input.value = url
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      document.execCommand('copy')
      input.remove()
      toast.success('下载链接已复制')
    }
  }

  const link = (
    format: 'docx' | 'pdf',
    ticket: string | undefined,
  ) => {
    const label = format === 'pdf' ? '下载 PDF' : '下载 Word'
    const className = compact
      ? 'inline-flex shrink-0 items-center gap-1 text-primary hover:underline'
      : 'inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-sm font-medium hover:bg-muted'
    return (
      <a
        href={ticket ?? '#'}
        // 浏览器（含手机浏览器）一律按文件保存；只有微信不加 download，
        // 因为它不支持直接落盘，改走“浏览器打开”引导。
        download={!isWeChat}
        rel="noopener"
        className={className}
        onClick={(e) => {
          // 票据还没取到/取失败时回退到带 Authorization 的 Blob 下载。
          if (!ticket) {
            e.preventDefault()
            void downloadSubmissionFile(submissionId, format)
            return
          }
          // 微信内置浏览器不会直接保存 PDF，拦下来给可执行的打开方式。
          if (isWeChat) {
            e.preventDefault()
            setWechatUrl(ticket)
            void copyLink(ticket)
          }
        }}
      >
        <Download className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        {label}
      </a>
    )
  }

  return (
    <>
      {link('docx', docxTicket.data)}
      {link('pdf', pdfTicket.data)}
      <Dialog
        open={wechatUrl !== null}
        onOpenChange={(open) => !open && setWechatUrl(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>微信里不能直接保存 PDF</DialogTitle>
            <DialogDescription>
              下载链接已复制。请点右上角「···」→「在浏览器打开」，粘贴到地址栏即可下载。
            </DialogDescription>
          </DialogHeader>
          <div className="break-all rounded-md bg-muted p-2 text-xs text-muted-foreground">
            {wechatUrl}
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => wechatUrl && void copyLink(wechatUrl)}
            >
              复制链接
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (wechatUrl) window.location.href = wechatUrl
              }}
            >
              仍然尝试打开
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * 审稿正文阅读器。
 *
 * 评审要在稿子里来回找证据，55dvh 的小窗只够扫一眼；这里保留页内速览，
 * 另给一个占满屏幕的「放大阅读」，行宽收在可读区间内、字号放大，Esc 退出。
 */
const ManuscriptReader = memo(function ManuscriptReader({
  submissionId,
  body,
}: {
  submissionId: number
  body: string
}) {
  const [expanded, setExpanded] = useState(false)
  const text = useMemo(() => stripManuscriptFrontMatter(body), [body])
  return (
    <div>
      <div className="sticky top-0 z-10 -mx-1 mb-1 flex flex-wrap items-center justify-between gap-2 bg-background/95 px-1 py-1 backdrop-blur">
        <div className="text-xs text-muted-foreground">
          正文（双盲稿已自动隐藏作者姓名与邮箱）
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* 下载入口跟着吸顶行走：读到一半想存一份 PDF，不必先滚到文末。 */}
          <SubmissionDownloadLinks submissionId={submissionId} compact />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setExpanded(true)}
            aria-haspopup="dialog"
            aria-expanded={expanded}
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden />
            放大阅读
          </Button>
        </div>
      </div>
      {/* 桌面端让左栏统一滚动，正文不再套一层 55dvh 的小滚动框；
          手机端仍保留限高，避免把「写互评」挤到屏幕之外。 */}
      <div className="max-h-[55dvh] overflow-y-auto rounded-md border bg-muted/20 p-3 lg:max-h-none lg:overflow-visible">
        <MarkdownContent text={text} className="text-sm leading-relaxed lg:text-[15px] lg:leading-8" />
      </div>
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent
          className="flex h-[88dvh] w-[min(96vw,72rem)] max-w-[calc(100%-1.5rem)] flex-col gap-3 p-4 sm:max-w-[min(94vw,72rem)] sm:p-6"
          style={{ overflow: 'hidden' }}
        >
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-base">正文阅读</DialogTitle>
            <DialogDescription className="text-xs">
              双盲稿已自动隐藏作者姓名与邮箱；按 Esc 关闭。
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-md border bg-muted/10 px-4 py-5 sm:px-8">
            <MarkdownContent
              text={text}
              className="mx-auto max-w-3xl text-[15px] leading-8"
            />
          </div>
          <DialogFooter className="shrink-0 flex-wrap items-center justify-start gap-x-3 gap-y-2 border-t pt-3 sm:justify-start">
            <SubmissionDownloadLinks submissionId={submissionId} />
            <span className="text-xs text-muted-foreground">
              PDF/Word 由在线稿现场排版，第一次生成大约几秒。
            </span>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
})

const ReviewManuscriptPane = memo(function ReviewManuscriptPane({ assignmentId }: { assignmentId: number }) {
  const { data, isLoading, isError, error } = useReviewSubmissionDetail(assignmentId)
  if (isLoading) return <LoadingSkeleton rows={6} />
  if (isError) return <ErrorState message={extractError(error, '加载作品失败')} />
  if (!data) return null
  return (
    <div className="space-y-4 text-sm">
      <div>
        <h3 className="text-lg font-semibold leading-snug">{data.title}</h3>
        <div className="mt-2 flex flex-wrap gap-1">
          <Badge variant="secondary">{typeLabel(data.type)}</Badge>
          <Badge variant="outline">{data.discipline}</Badge>
          {data.subdiscipline && <Badge variant="outline">{data.subdiscipline}</Badge>}
          <Badge variant="outline">状态：{submissionStatusLabel(data.status)}</Badge>
        </div>
      </div>
      <div>
        <div className="text-xs text-muted-foreground">署名</div>
        <div>{(data.authors ?? []).join(' · ') || '—'}</div>
      </div>
      <div>
        <div className="text-xs text-muted-foreground">开头</div>
        <p className="whitespace-pre-wrap leading-relaxed">{data.abstract || '—'}</p>
      </div>
      <SimilarityNotice score={data.similarity_score} matches={data.similarity_matches} />
      {data.manuscript_body ? (
        <ManuscriptReader submissionId={data.id} body={data.manuscript_body} />
      ) : data.preview ? (
        <div>
          <div className="text-xs text-muted-foreground">正文预览（完整正文请打开下方 PDF/Word）</div>
          <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
            {data.preview}
          </p>
        </div>
      ) : null}
      {(data.keywords?.length ?? 0) > 0 && (
        <div>
          <div className="text-xs text-muted-foreground">话题</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {data.keywords.map((k) => (
              <Badge key={k} variant="outline" className="text-xs">
                {k}
              </Badge>
            ))}
          </div>
        </div>
      )}
      {(data.file_path || data.manuscript_body) && (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <SubmissionDownloadLinks submissionId={data.id} />
        </div>
      )}
    </div>
  )
})

function SubmissionDetailDialog({
  assignmentId,
  onClose,
}: {
  assignmentId: number | null
  onClose: () => void
}) {
  const { data, isLoading, isError, error } = useReviewSubmissionDetail(
    assignmentId ?? 0,
  )
  return (
    <Dialog
      open={assignmentId !== null}
      onOpenChange={(o) => !o && onClose()}
    >
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>作品详情</DialogTitle>
          <DialogDescription>
            完整作品元数据；审稿默认匿名，提交时可自行决定是否公开署名。
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : isError ? (
          <ErrorState message={extractError(error, '加载作品失败')} />
        ) : !data ? null : (
          <div className="min-w-0 space-y-4 break-words pr-1 text-sm">
            <div>
              <h3 className="text-base font-semibold">{data.title}</h3>
              <div className="mt-1 flex flex-wrap gap-1">
                <Badge variant="secondary">{typeLabel(data.type)}</Badge>
                <Badge variant="outline">{data.discipline}</Badge>
                {data.subdiscipline && (
                  <Badge variant="outline">{data.subdiscipline}</Badge>
                )}
                <Badge variant="outline">
                  状态：
                  {submissionStatusLabel(data.status)}
                </Badge>
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">署名</div>
              <div>{(data.authors ?? []).join(' · ') || '—'}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">开头</div>
              <p className="whitespace-pre-wrap leading-relaxed">
                {data.abstract || '—'}
              </p>
            </div>
            <SimilarityNotice score={data.similarity_score} matches={data.similarity_matches} />
            {data.manuscript_body ? (
              <ManuscriptReader submissionId={data.id} body={data.manuscript_body} />
            ) : data.preview ? (
              <div>
                <div className="text-xs text-muted-foreground">
                  正文预览（完整正文请用下方 PDF/Word 打开）
                </div>
                <p className="whitespace-pre-wrap text-muted-foreground">
                  {data.preview}
                </p>
              </div>
            ) : null}
            {(data.keywords?.length ?? 0) > 0 && (
              <div>
                <div className="text-xs text-muted-foreground">话题</div>
                <div className="flex flex-wrap gap-1">
                  {data.keywords.map((k) => (
                    <Badge key={k} variant="outline" className="text-xs">
                      {k}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
              {data.year && (
                <div>
                  <span className="text-muted-foreground">年份：</span>
                  {data.year}
                </div>
              )}
              {data.venue && (
                <div>
                  <span className="text-muted-foreground">来源说明：</span>
                  {data.venue}
                </div>
              )}
              {data.corresponding_author_email && (
                <div>
                  <span className="text-muted-foreground">联系邮箱：</span>
                  {data.corresponding_author_email}
                </div>
              )}
              {data.external_url && (
                <div className="col-span-2">
                  <span className="text-muted-foreground">外部链接：</span>
                  <a
                    // H1：作者可控外链走协议白名单，javascript: 等一律降级。
                    href={safeHref(data.external_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={
                      isSafeExternalUrl(data.external_url)
                        ? data.external_url
                        : '该链接协议不安全，已禁用'
                    }
                    aria-disabled={!isSafeExternalUrl(data.external_url)}
                    className="break-all text-primary hover:underline"
                  >
                    {data.external_url}
                  </a>
                </div>
              )}
              {data.download_url && (
                <div className="col-span-2">
                  <span className="text-muted-foreground">下载链接：</span>
                  <a
                    // H1：作者可控外链走协议白名单，javascript: 等一律降级。
                    href={safeHref(data.download_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={
                      isSafeExternalUrl(data.download_url)
                        ? data.download_url
                        : '该链接协议不安全，已禁用'
                    }
                    aria-disabled={!isSafeExternalUrl(data.download_url)}
                    className="break-all text-primary hover:underline"
                  >
                    {data.download_url}
                  </a>
                </div>
              )}
              {(data.file_path || data.manuscript_body || data.has_online_manuscript) && (
                <div className="col-span-2 flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">稿件下载：</span>
                  <SubmissionDownloadLinks submissionId={data.id} compact />
                  <span className="text-xs text-muted-foreground">
                    互评只提供匿名规范稿，不开放作者原件。
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
