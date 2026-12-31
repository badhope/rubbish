import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Gavel,
  History,
  MailWarning,
  Search,
  Send,
  Sparkles,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { useAuth } from '@/hooks/use-auth'
import {
  useBatchAssign,
  useAutoAssignReviews,
  useCancelAssignment,
  useCheckConflicts,
  useEditorDecision,
  useEditorEmailDigestRecords,
  useRetryEmailDigestRecord,
  useEditorWorkbench,
  useDisciplines,
  useRemindReviewers,
  useReviewerCandidates,
  useReviewerWorkload,
  useEditorReportSearch,
  useSubmissionReports,
  useSubmissionTimeline,
  useSubmission,
  useSubmissionDownloadTicket,
  useSubmissionMarkdown,
  useWaiveReview,
  type ConflictCandidate,
  type EditorColumnItem,
} from '@/hooks/api/use-modules'
import { downloadSubmissionFile } from '@/hooks/api/use-submissions'
import { REVIEW_DIMENSION_LABELS, reviewDimensionEntries } from '@/lib/review-dimensions'
import { extractError } from '@/lib/utils'
import { canDirectAcceptRevision, isRevisionSubmission } from '@/lib/revision'
import { canFinalDecision } from '@/lib/editor-roles'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { RevisionEvidencePanel } from '@/components/editor/revision-evidence'
import { MarkdownContent } from '@/components/common/markdown-content'
import { PageHeader } from '@/components/common/page-header'
import { HelpTip } from '@/components/common/help-tip'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

type ColumnKey = 'to_assign' | 'in_review' | 'rework' | 'to_decide' | 'decided'

const COLUMN_META: { key: ColumnKey; title: string; accent: string }[] = [
  { key: 'to_assign', title: '待指派', accent: 'bg-slate-100 text-slate-700 dark:text-slate-300 dark:bg-slate-800' },
  { key: 'in_review', title: '互评中', accent: 'bg-blue-100 text-blue-700 dark:text-blue-300 dark:bg-blue-950/40' },
  { key: 'rework', title: '修改中', accent: 'bg-violet-100 text-violet-700 dark:text-violet-300 dark:bg-violet-950/40' },
  { key: 'to_decide', title: '待复核', accent: 'bg-amber-100 text-amber-800 dark:text-amber-300 dark:bg-amber-950/40' },
  { key: 'decided', title: '已完成', accent: 'bg-emerald-100 text-emerald-700 dark:text-emerald-300 dark:bg-emerald-950/40' },
]

const DIGEST_STATUS_LABEL: Record<string, string> = {
  sent: '已发送',
  failed: '发送失败',
  skipped_no_smtp: '未配置 SMTP',
  skipped_disabled: '总开关关闭',
  skipped_user_pref: '用户已关闭',
  skipped_duplicate: '近期已通知',
  skipped_obsolete: '邀请或收件信息已失效',
  queued: '等待发送',
}

const MAX_REVIEWERS = 5

export function EditorPipeline() {
  const { isAdmin, user } = useAuth()
  const isChief = canFinalDecision(isAdmin, user?.roles)
  const { data, isLoading, isError, refetch } = useEditorWorkbench()
  // 待指派勾选：先于候选查询声明，勾选单篇后可以把方向直接传给服务端筛选。
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [onlySameDiscipline, setOnlySameDiscipline] = useState(false)
  const disciplines = useDisciplines()
  const disciplineNames = new Map(
    (disciplines.data ?? []).map((item) => [item.slug, item.name]),
  )
  const checkedDiscipline =
    checked.size === 1 && data?.columns
      ? (Object.values(data.columns)
          .flatMap((col) => col.items)
          .find((item) => checked.has(item.submission_id))?.discipline ?? null)
      : null
  const checkedDisciplineSlug = checkedDiscipline
    ? (disciplines.data ?? []).find((d) => d.name === checkedDiscipline)?.slug
    : undefined
  const candidates = useReviewerCandidates(
    200,
    undefined,
    onlySameDiscipline ? checkedDisciplineSlug : undefined,
  )
  const workload = useReviewerWorkload()
  const batchMut = useBatchAssign()
  const autoAssignMut = useAutoAssignReviews()
  const cancelAssignMut = useCancelAssignment()
  const conflictsMut = useCheckConflicts()
  const remindMut = useRemindReviewers()
  const decisionMut = useEditorDecision()
  const waiveMut = useWaiveReview()

  const [assignOpen, setAssignOpen] = useState(false)
  const [selectedReviewers, setSelectedReviewers] = useState<number[]>([])
  const [dueDays, setDueDays] = useState(14)
  const [conflicts, setConflicts] = useState<Record<number, ConflictCandidate>>({})

  // 待复核：当前正在复核的作品 id
  const [decidingId, setDecidingId] = useState<number | null>(null)
  // 查看作品（复核前必须能读正文，而不是只看标题）
  const [viewingId, setViewingId] = useState<number | null>(null)
  const [decision, setDecision] = useState<'accept' | 'minor_revision' | 'major_revision' | 'reject'>('major_revision')
  const [editorNote, setEditorNote] = useState('')
  // 免互评通过：只在选择「通过」时出现；理由会随 waive-review 写审计。
  const [waiveReview, setWaiveReview] = useState(false)
  const [waiveReason, setWaiveReason] = useState('')
  // 返修稿直接录用 / 低于 40 分破例：与内容台列表的决定弹层共用同一套后端校验。
  const [directAccept, setDirectAccept] = useState(false)
  const [forceAccept, setForceAccept] = useState(false)
  // 决定弹层里的当前稿详情：workbench 列表只带摘要，版本号/状态以详情为准。
  const decisionSubQ = useSubmission(decidingId ?? 0)
  const decisionTarget = decisionSubQ.data
  const isRevision = isRevisionSubmission(decisionTarget?.latest_version)
  const canDirectAccept = canDirectAcceptRevision(
    decisionTarget?.status,
    decisionTarget?.latest_version,
  )

  // 邮件摘要状态条：展开查看投递记录
  const [digestOpen, setDigestOpen] = useState(false)
  // 总协调全文检索互评意见
  const [reportsOpen, setReportsOpen] = useState(false)
  const [reportsQuery, setReportsQuery] = useState('')
  // 更换互评成员：先撤回在途邀请，再打开指派弹窗选新人。
  const [replaceTarget, setReplaceTarget] = useState<{
    submissionId: number
    assignmentIds: number[]
    names: string
  } | null>(null)

  // 后端会省略空栏（例如当前没有修改稿时不返回 rework），而页面把五栏
  // 当成固定结构渲染。这里补齐空栏，避免 columns.rework.has_more 直接抛错。
  const emptyColumn: {
    count: number
    items: EditorColumnItem[]
    page_size?: number
    has_more?: boolean
  } = { count: 0, items: [], has_more: false }
  const columns = data?.columns
    ? {
        to_assign: data.columns.to_assign,
        in_review: data.columns.in_review,
        rework: data.columns.rework ?? emptyColumn,
        to_decide: data.columns.to_decide,
        decided: data.columns.decided,
      }
    : undefined
  const digest = data?.email_digest

  // 候选已按服务端筛选返回；这里不再对前 200 人做客户端过滤。
  const allCandidates = candidates.data ?? []
  const dialogCandidates = allCandidates

  // 只有在琥珀/红两态下才按需拉 records；绿色态不需要
  const digestRecords = useEditorEmailDigestRecords({
    enabled: digestOpen && !!digest && (!digest.smtp_configured || digest.last_status === 'failed'),
  })
  const retryEmailMut = useRetryEmailDigestRecord()

  // 状态条配色与文案：必须诚实，绝不能让总协调以为邮件真发了
  type DigestTone = 'idle' | 'amber' | 'red' | 'green'
  let digestTone: DigestTone = 'idle'
  if (digest) {
    if (!digest.smtp_configured) digestTone = 'amber'
    else if (digest.last_status === 'failed') digestTone = 'red'
    else if (digest.last_status === 'sent') digestTone = 'green'
    else digestTone = 'idle' // 配了 SMTP 但还没发过任何记录
  }

  const toggleCheck = (id: number) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openAssignDialog = async (ids?: number[]) => {
    const selectedIds = ids ?? [...checked]
    if (selectedIds.length === 0) {
      toast.info('请先勾选至少一篇待指派作品')
      return
    }
    setChecked(new Set(selectedIds))
    setAssignOpen(true)
    setSelectedReviewers([])
    setOnlySameDiscipline(false)
    setConflicts({})
    // 对第一篇勾选作品跑一次冲突检查（多作品时共用候选名单；冲突提示以该作品为准）
    const firstSubId = selectedIds[0]
    if (candidates.data && candidates.data.length) {
      try {
        const res = await conflictsMut.mutateAsync({
          submission_id: firstSubId,
          reviewer_ids: candidates.data.map((c) => c.id),
        })
        const map: Record<number, ConflictCandidate> = {}
        for (const c of res.candidates) map[c.reviewer_id] = c
        setConflicts(map)
      } catch (err) {
        // 冲突接口失败不阻塞指派，仅静默降级
        console.warn('conflicts check failed', err)
      }
    }
  }

  const onConfirmReplace = async () => {
    if (!replaceTarget) return
    const target = replaceTarget
    setReplaceTarget(null)
    try {
      for (const assignmentId of target.assignmentIds) {
        await cancelAssignMut.mutateAsync({
          submissionId: target.submissionId,
          assignmentId,
        })
      }
      toast.success('已撤回旧邀请，请选择新的互评成员')
      await openAssignDialog([target.submissionId])
    } catch (err) {
      toast.error(extractError(err, '更换互评成员失败'))
    }
  }

  const onToggleReviewer = (id: number) => {
    if (!selectedReviewers.includes(id) && selectedReviewers.length >= MAX_REVIEWERS) {
      toast.info(`每篇作品最多指派 ${MAX_REVIEWERS} 位互评成员`)
      return
    }
    setSelectedReviewers((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const onBatchAssign = async () => {
    if (selectedReviewers.length === 0) {
      toast.info('请至少选择一位互评成员')
      return
    }
    const ids = [...checked]
    const batchSize = 20
    let createdCount = 0
    const skipped: Array<{ submission_id: number; reason: string }> = []
    const processedIds = new Set<number>()
    let failedBatches = 0
    for (let offset = 0; offset < ids.length; offset += batchSize) {
      const batchIds = ids.slice(offset, offset + batchSize)
      try {
        const res = await batchMut.mutateAsync({
          items: batchIds.map((submission_id) => ({
            submission_id,
            reviewer_ids: selectedReviewers,
          })),
          due_days: dueDays,
        })
        createdCount += res.created_count
        skipped.push(...res.skipped)
        batchIds.forEach((id) => processedIds.add(id))
      } catch {
        failedBatches += 1
      }
    }
    if (failedBatches > 0) {
      toast.error(
        `${failedBatches} 批指派失败，已成功指派 ${createdCount} 条互评任务；失败批次已保留勾选`,
      )
    } else {
      toast.success(`已指派 ${createdCount} 条互评任务`)
    }
    if (skipped.length > 0) {
      toast.warning(`跳过 ${skipped.length} 条（自审/状态不符）`)
    }
    if (failedBatches === 0) setAssignOpen(false)
    setChecked((prev) => new Set([...prev].filter((id) => !processedIds.has(id))))
  }

  const onAutoAssign = async () => {
    const ids = [...checked]
    if (ids.length === 0) {
      toast.info('请先勾选至少一篇待指派作品')
      return
    }
    const batchSize = 20
    const batchCount = Math.ceil(ids.length / batchSize)
    if (
      !window.confirm(
        `将为 ${ids.length} 篇作品自动配齐互评成员（每篇 2 人，优先审稿领域匹配、再按在手任务量最少，自动排除作者与同机构冲突）${
          batchCount > 1 ? `，分 ${batchCount} 批执行` : ''
        }。确认执行？`,
      )
    ) {
      return
    }

    let createdCount = 0
    const skipped: Array<{ submission_id: number; reason: string }> = []
    const processedIds = new Set<number>()
    let failedBatches = 0
    for (let offset = 0; offset < ids.length; offset += batchSize) {
      const batchIds = ids.slice(offset, offset + batchSize)
      try {
        const res = await autoAssignMut.mutateAsync({
          submission_ids: batchIds,
          reviewers_per_paper: 2,
          due_days: dueDays,
        })
        createdCount += res.created_count
        skipped.push(...res.skipped)
        batchIds.forEach((id) => processedIds.add(id))
      } catch {
        failedBatches += 1
      }
    }

    if (failedBatches > 0) {
      toast.error(
        `${failedBatches} 批自动配齐失败，已成功指派 ${createdCount} 条互评任务；请稍后重试失败批次`,
      )
    } else {
      toast.success(`已自动指派 ${createdCount} 条互评任务`)
    }
    if (skipped.length > 0) {
      const reasons = skipped
        .map((item) => item.reason)
        .filter((reason, index, all) => all.indexOf(reason) === index)
        .slice(0, 4)
        .join(' / ')
      toast.warning(`跳过 ${skipped.length} 条（${reasons}）`)
    }
    // 只清掉已提交成功的批次；失败批次保留勾选，避免用户重新找回。
    setChecked((prev) => new Set([...prev].filter((id) => !processedIds.has(id))))
  }

  const onRemind = async (assignmentIds: number[]) => {
    if (assignmentIds.length === 0) return
    try {
      const res = await remindMut.mutateAsync({ assignment_ids: assignmentIds })
      const paused = res.reminded.filter((item) => item.reminder_email_paused).length
      toast.success(
        paused
          ? `已提醒 ${res.reminded_count} 份任务，其中 ${paused} 份已暂停催审邮件`
          : `已提醒 ${res.reminded_count} 份任务`,
      )
    } catch (err) {
      toast.error(extractError(err, '催审失败'))
    }
  }

  const onDecide = async () => {
    if (decidingId === null) return
    if (decision === 'accept' && waiveReview && waiveReason.trim().length < 10) {
      validationError('免互评理由至少 10 个字，会写入审计与作者通知')
      return
    }
    if (decision === 'accept' && directAccept && !canDirectAccept) {
      validationError('当前稿件还不能直接录用：只有返修稿且状态为“互评中”才可用')
      return
    }
    if (decision === 'accept' && forceAccept && !editorNote.trim()) {
      toast.error('低于 40 分破例录用必须在给作者的说明里写明理由')
      return
    }
    try {
      if (decision === 'accept' && waiveReview) {
        await waiveMut.mutateAsync({
          id: decidingId,
          reason: waiveReason.trim(),
        })
      }
      await decisionMut.mutateAsync({
        id: decidingId,
        body: {
          decision,
          editor_note: editorNote || undefined,
          accept_after_revision:
            decision === 'accept' && directAccept ? true : undefined,
          force_accept_d_grade:
            decision === 'accept' && forceAccept ? true : undefined,
        },
      })
      toast.success('已记录内容整理决定')
      setDecidingId(null)
      setEditorNote('')
      setWaiveReview(false)
      setWaiveReason('')
      setDirectAccept(false)
      setForceAccept(false)
    } catch (err) {
      toast.error(extractError(err, '复核失败'))
    }
  }

  const openDecide = (submissionId: number) => {
    setDecidingId(submissionId)
    setDecision('major_revision')
    setEditorNote('')
    setWaiveReview(false)
    setWaiveReason('')
    setDirectAccept(false)
    setForceAccept(false)
  }

  return (
    <div>
      <PageHeader
        title="内容进度看板"
        description="五栏进度看板：待指派 → 互评中 → 修改中 → 待复核 → 已完成。"
        actions={
          <>
            <Link to="/studio/editorial">
              <Button variant="outline" size="sm">
                待处理列表
              </Button>
            </Link>
            <Link to="/studio/editorial" search={{ stage: 'triage' }}>
              <Button variant="outline" size="sm">
                <FileText className="mr-1 h-4 w-4" aria-hidden />
                待处理
              </Button>
            </Link>
            <Link to="/studio/editorial" search={{ tab: 'calibration' }}>
              <Button variant="outline" size="sm">
                季度校准
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={() => setReportsOpen(true)}>
              <Search className="mr-1 h-4 w-4" aria-hidden />
              互评意见检索
            </Button>
          </>
        }
      />

      {!isChief && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          你以分类整理身份查看进度看板：可以初审、指派互评成员、催审并查看正文，
          最终通过 / 修改 / 不通过由内容整理（L8）作出；本页不显示决定按钮。
        </div>
      )}

      {/* 批量指派条放在顶部：待指派列表可能很长，按钮不能沉到列表底部。 */}
      {columns && columns.to_assign.count > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-3">
          <span className="text-sm text-muted-foreground">
            待指派 {columns.to_assign.count} 篇 · 已勾选{' '}
            <span className="font-semibold text-foreground">{checked.size}</span> 篇
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setChecked(new Set())}
              disabled={checked.size === 0}
            >
              清空
            </Button>
            <Button
              variant="outline"
              onClick={() => void onAutoAssign()}
              disabled={checked.size === 0 || autoAssignMut.isPending}
            >
              <Sparkles className="h-4 w-4" /> 自动配齐
            </Button>
            <Button
              onClick={() => openAssignDialog()}
              disabled={checked.size === 0 || batchMut.isPending}
            >
              <UserPlus className="h-4 w-4" /> 批量指派
            </Button>
          </div>
        </div>
      )}

      {columns && (columns.to_assign.has_more || columns.in_review.has_more || columns.rework.has_more || columns.to_decide.has_more || columns.decided.has_more) && (
        <p className="mb-3 text-xs text-muted-foreground">
          每栏最多展示 50 篇；当前共 待指派 {columns.to_assign.count} / 互评中 {columns.in_review.count} / 修改中 {columns.rework.count} / 待复核 {columns.to_decide.count} / 已完成 {columns.decided.count} 篇。
        </p>
      )}

      <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
        <HelpTip text="指派前先看利益冲突；复核必须写 20 字以上处置说明；分数/分区重审要记录结论。" />
        指派与复核的边界
      </p>

      {/* 邮件摘要状态条：诚实报告"邮件到底有没有发出去"。
          站内通知照常，邮件侧若没配 SMTP 必须明说，不能写成"已通知"。 */}
      {digest && digestTone !== 'idle' && (
        <div className="mb-4 overflow-hidden rounded-lg border">
          <div
            className={
              digestTone === 'amber'
                ? 'border-amber-300 dark:border-amber-500/40 bg-amber-50 text-amber-900 dark:bg-amber-950/20 dark:text-amber-200'
                : digestTone === 'red'
                  ? 'border-red-300 dark:border-red-500/40 bg-red-50 text-red-900 dark:bg-red-950/20 dark:text-red-200'
                  : 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200'
            }
          >
            <div className="flex items-start gap-2 px-4 py-2.5 text-sm">
              {digestTone === 'amber' && <MailWarning className="mt-0.5 h-4 w-4 shrink-0" />}
              {digestTone === 'red' && <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
              {digestTone === 'green' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
              <div className="min-w-0 flex-1">
                {digestTone === 'amber' && (
                  <p className="font-medium">
                    邮件摘要未发送：服务器未配置 SMTP，已记录 {digest.skipped_count} 条待发摘要，仅站内通知生效。
                  </p>
                )}
                {digestTone === 'red' && (
                  <p className="font-medium">
                    邮件摘要发送失败：最近一次尝试{' '}
                    {digest.last_attempt_at
                      ? new Date(digest.last_attempt_at).toLocaleString()
                      : '未知'}
                    ，近 30 天共 {digest.failed_count} 条投递失败。站内通知不受影响。
                  </p>
                )}
                {digestTone === 'green' && (
                  <p className="font-medium">
                    邮件摘要已发送
                    {digest.last_attempt_at
                      ? `（最近 ${new Date(digest.last_attempt_at).toLocaleString()}）`
                      : ''}
                    。
                  </p>
                )}
              </div>
              {digestTone !== 'green' && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 shrink-0 px-2 text-xs"
                  onClick={() => setDigestOpen((v) => !v)}
                >
                  {digestOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  查看记录
                </Button>
              )}
            </div>

            {digestTone !== 'green' && digestOpen && (
              <div className="border-t border-current/10 px-4 py-2 text-xs">
                {digestRecords.isLoading ? (
                  <p className="py-2 text-muted-foreground">加载记录中…</p>
                ) : digestRecords.isError ? (
                  <p className="py-2 text-muted-foreground">投递记录加载失败</p>
                ) : (digestRecords.data?.items.length ?? 0) === 0 ? (
                  <p className="py-2 text-muted-foreground">暂无投递记录</p>
                ) : (
                  <ul className="max-h-64 space-y-1 overflow-y-auto py-1">
                    {(digestRecords.data?.items ?? []).map((r) => (
                      <li key={r.id} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-black/5 dark:hover:bg-white/5">
                        <Badge
                          variant="outline"
                          className={
                            r.status === 'sent'
                              ? 'border-emerald-400 text-emerald-700 dark:text-emerald-300'
                              : r.status === 'failed'
                                ? 'border-red-400 text-red-700 dark:text-red-300'
                                : 'border-amber-400 text-amber-700 dark:text-amber-300'
                          }
                        >
                          {DIGEST_STATUS_LABEL[r.status] ?? r.status}
                        </Badge>
                        <span className="truncate" title={r.subject}>
                          {r.subject}
                        </span>
                        <span className="shrink-0 text-muted-foreground">
                          {r.channel ?? 'smtp'} · {r.attempts ?? 0} 次
                        </span>
                        <span className="ml-auto shrink-0 text-muted-foreground">
                          {r.recipient_email} · {new Date(r.created_at).toLocaleString()}
                        </span>
                        {r.status === 'failed' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 shrink-0 px-2 text-xs"
                            disabled={retryEmailMut.isPending}
                            onClick={() => {
                              retryEmailMut.mutate(
                                { id: r.id },
                                {
                                  onSuccess: () => toast.success('已重新排队发送'),
                                  onError: (err) => toast.error(extractError(err, '重试失败')),
                                },
                              )
                            }}
                          >
                            重试
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {workload.data && workload.data.length > 0 && (
        <Card className="mb-4">
          <CardContent className="py-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-medium">
              <Users className="h-4 w-4" />
              互评成员负载
              <span className="text-xs font-normal text-muted-foreground">按接受中任务排序</span>
            </div>
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full table-fixed text-[11px]">
                <thead className="text-muted-foreground">
                  <tr className="border-b text-left">
                    <th className="py-1 pr-2 font-normal">互评成员</th>
                    <th className="py-1 pr-2 font-normal">接受中</th>
                    <th className="py-1 pr-2 font-normal">已完成</th>
                    <th className="py-1 pr-2 font-normal">逾期</th>
                    <th className="py-1 font-normal">邀请</th>
                  </tr>
                </thead>
                <tbody>
                  {workload.data.map((r) => (
                    <tr key={r.reviewer_id} className="border-b border-border/50 last:border-0">
                      <td className="py-1.5 pr-2"><div className="truncate" title={r.username}>{r.username}</div></td>
                      <td className="py-1.5 pr-2 font-medium">{r.active_count}</td>
                      <td className="py-1.5 pr-2">{r.completed_count}</td>
                      <td className={`py-1.5 pr-2 ${r.overdue_count > 0 ? 'font-semibold text-red-600' : ''}`}>
                        {r.overdue_count}
                      </td>
                      <td className="py-1.5">{r.total_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : isError ? (
        <ErrorState message="工作台数据加载失败，可重试。" onRetry={() => refetch()} />
      ) : !columns ? (
        <EmptyState title="还没有进行中的作品" description="新作品发布后会出现在这里。" />
      ) : (
        <>
          {/* 桌面四列 / 移动横向滚动 */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
            {COLUMN_META.map((col) => {
              const bucket = columns[col.key]
              return (
                <div key={col.key} className="space-y-2">
                  <div
                    className={`flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium ${col.accent}`}
                  >
                    <span>{col.title}</span>
                    <Badge variant="secondary">{bucket.count}</Badge>
                  </div>
                  {bucket.items.length === 0 ? (
                    <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                      — 空 —
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {bucket.items.map((item) => (
                        <Card
                          key={item.submission_id}
                          className={
                            item.is_overdue
                              ? 'border-red-400 bg-red-50/50 dark:bg-red-950/10'
                              : undefined
                          }
                        >
                          <CardContent className="space-y-2 py-3 text-sm">
                            <div className="flex items-start gap-2">
                              {col.key === 'to_assign' && (
                                <input
                                  type="checkbox"
                                  checked={checked.has(item.submission_id)}
                                  onChange={() => toggleCheck(item.submission_id)}
                                  className="mt-1 h-4 w-4 shrink-0"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium">
                                  {item.title ?? `#${item.submission_id}`}
                                </p>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  {item.type ?? '未分类'} · 提交于{' '}
                                  {new Date(item.submitted_at).toLocaleDateString()}
                                </p>
                                {isRevisionSubmission(item.latest_version) && (
                                  <Badge
                                    variant="outline"
                                    className="mt-1 border-violet-300 text-[10px] text-violet-700 dark:border-violet-800 dark:text-violet-300"
                                  >
                                    返修稿 v{item.latest_version}
                                  </Badge>
                                )}
                                {(col.key === 'to_assign' || col.key === 'in_review') && (item.interest_count ?? 0) > 0 && (
                                  <div className="mt-1 rounded bg-emerald-50/70 px-2 py-1 text-[11px] text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-300">
                                    有 {item.interest_count} 人申请互评
                                    {item.interesters?.length
                                      ? `：${item.interesters.join('、')}`
                                      : ''}
                                  </div>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="mt-1 h-6 px-1 text-[11px] text-muted-foreground"
                                  onClick={() => setViewingId(item.submission_id)}
                                >
                                  <Eye className="h-3 w-3" /> 查看正文与互评意见
                                </Button>
                              </div>
                            </div>

                            {(col.key === 'in_review' || col.key === 'to_assign') && item.assignments && (
                              <div className="space-y-1 border-t pt-2 text-xs">
                                {item.assignments.map((a) => (
                                  <div
                                    key={a.assignment_id}
                                    className={`flex items-center justify-between gap-2 rounded px-1 py-0.5 ${
                                      a.is_overdue
                                        ? 'bg-red-100/70 text-red-700 dark:text-red-300 dark:bg-red-950/30'
                                        : ''
                                    }`}
                                  >
                                    <span className={`truncate ${a.status === 'declined' ? 'text-red-600' : ''}`}>
                                      {a.reviewer_username ?? `#${a.reviewer_id}`}
                                      {' · '}
                                      {a.status_label ?? (a.status === 'completed' ? '已交意见' : a.status === 'declined' ? '已拒绝' : '未交')}
                                    </span>
                                    <span className="flex shrink-0 items-center gap-1">
                                      {a.due_label && (
                                        <span
                                          className={
                                            a.is_overdue
                                              ? 'font-semibold text-red-600'
                                              : 'text-muted-foreground'
                                          }
                                        >
                                          <Clock className="inline h-3 w-3" /> {a.due_label}
                                        </span>
                                      )}
                                      {!a.completed_at && (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          className="h-6 px-1 text-[10px]"
                                          onClick={() => onRemind([a.assignment_id])}
                                          disabled={remindMut.isPending}
                                        >
                                          <Send className="h-3 w-3" /> 催
                                        </Button>
                                      )}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {col.key === 'rework' && (
                              <div className="space-y-2 border-t pt-2 text-xs">
                                <div className="flex items-center gap-1.5">
                                  <Badge variant="outline">
                                    {item.status === 'major_revision'
                                      ? '大修'
                                      : item.status === 'minor_revision'
                                        ? '小修'
                                        : item.status === 'rework_requested'
                                          ? '待作者修改'
                                          : '已修改，待复核'}
                                  </Badge>
                                  {item.editor_note ? (
                                    <span className="line-clamp-2 text-muted-foreground">
                                      内容整理备注：{item.editor_note}
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground">内容整理未填备注</span>
                                  )}
                                </div>
                                {item.rework_due_at ? (
                                  <p
                                    className={
                                      new Date(item.rework_due_at) < new Date()
                                        ? 'font-medium text-red-600'
                                        : 'text-muted-foreground'
                                    }
                                  >
                                    <Clock className="inline h-3 w-3" /> 修回截止{' '}
                                    {new Date(item.rework_due_at).toLocaleDateString()}
                                    {new Date(item.rework_due_at) < new Date() ? ' · 已逾期' : ''}
                                  </p>
                                ) : null}
                                {item.author_response ? (
                                  <div className="rounded bg-muted/40 p-2 text-muted-foreground">
                                    <span className="font-medium text-foreground">作者修改说明：</span>
                                    <span className="line-clamp-3 whitespace-pre-wrap" data-i18n-skip>{item.author_response}</span>
                                  </div>
                                ) : (
                                  <p className="text-muted-foreground">作者尚未提交修改说明。</p>
                                )}
                              </div>
                            )}

                            {col.key === 'in_review' && item.assignments && item.assignments.some(
                              (a) => a.status === 'pending' || a.status === 'accepted',
                            ) && (
                              <div className="grid grid-cols-2 gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="w-full"
                                  onClick={() => void openAssignDialog([item.submission_id])}
                                >
                                  <UserPlus className="h-3 w-3" /> 追加互评成员
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="w-full"
                                  onClick={() => {
                                    const active = (item.assignments ?? []).filter(
                                      (a) => a.status === 'pending' || a.status === 'accepted',
                                    )
                                    setReplaceTarget({
                                      submissionId: item.submission_id,
                                      assignmentIds: active.map((a) => a.assignment_id),
                                      names: active
                                        .map((a) => a.reviewer_username ?? `#${a.reviewer_id}`)
                                        .join('、'),
                                    })
                                  }}
                                >
                                  更换互评成员
                                </Button>
                              </div>
                            )}

                            {col.key === 'in_review' &&
                              isChief &&
                              ((item.completed_count ?? 0) >= 1 ||
                                (isRevisionSubmission(item.latest_version) &&
                                  item.status === 'under_review')) && (
                                <Button
                                  size="sm"
                                  className="w-full"
                                  onClick={() => openDecide(item.submission_id)}
                                >
                                  <Gavel className="h-3 w-3" />
                                  {(item.completed_count ?? 0) >= 1
                                    ? `提前复核（已有 ${item.completed_count} 份意见）`
                                    : '核对返修稿并决定'}
                                </Button>
                              )}

                            {col.key === 'to_assign' && item.needs_reassign && (
                              <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-700 dark:text-amber-300 dark:bg-amber-950/20">
                                {item.reassign_reason ?? '需要改派互评成员'}
                                {item.declined_count ? ` · 已拒审 ${item.declined_count} 人` : ''}
                              </p>
                            )}
                            {col.key === 'to_assign' && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="w-full"
                                onClick={() => openAssignDialog([item.submission_id])}
                              >
                                <UserPlus className="h-3 w-3" /> {item.needs_reassign ? '改派 / 补派互评成员' : '指派互评成员'}
                              </Button>
                            )}
                            {col.key === 'to_assign' &&
                              isChief &&
                              isRevisionSubmission(item.latest_version) &&
                              item.status === 'under_review' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="w-full"
                                  onClick={() => openDecide(item.submission_id)}
                                >
                                  <Gavel className="h-3 w-3" /> 核对返修稿并决定
                                </Button>
                              )}

                            {col.key === 'to_decide' && item.recommendations && (
                              <div className="space-y-1 border-t pt-2 text-xs">
                                {item.recommendations.map((r) => (
                                  <div key={r.reviewer_id} className="flex items-center gap-2">
                                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                    <span>互评成员 {r.reviewer_username ?? `#${r.reviewer_id}`}</span>
                                    <Badge variant="outline">{r.recommendation ?? '—'}</Badge>
                                  </div>
                                ))}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="mt-1 w-full"
                                  onClick={() => setViewingId(item.submission_id)}
                                >
                                  <FileText className="h-3 w-3" /> 查看正文与互评意见
                                </Button>
                                {isChief && (
                                  <Button
                                    size="sm"
                                    className="mt-1 w-full"
                                    onClick={() => openDecide(item.submission_id)}
                                  >
                                    <Gavel className="h-3 w-3" /> 复核
                                  </Button>
                                )}
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

        </>
      )}

      {/* 批量指派弹层 */}
      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{checked.size > 1 ? '批量指派互评成员' : '指派互评成员'}</DialogTitle>
            <DialogDescription>
              已选 {checked.size} 篇作品。黄色警告为利益冲突项，默认不选；每篇最多 {MAX_REVIEWERS} 位互评成员。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {checkedDisciplineSlug && (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={onlySameDiscipline}
                  onChange={(e) => setOnlySameDiscipline(e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                只看自选「{checkedDiscipline}」方向的互评成员
              </label>
            )}
            <div className="max-h-72 space-y-1 overflow-y-auto rounded border p-2">
              {dialogCandidates.length === 0 && (
                <p className="px-2 py-1.5 text-sm text-muted-foreground">
                  {onlySameDiscipline
                    ? '没有自选该方向的互评成员；取消筛选可查看全部候选。'
                    : '暂无候选互评成员：请先在「用户管理」里授予互评成员角色。'}
                </p>
              )}
              {dialogCandidates.map((c) => {
                const conflict = conflicts[c.id]
                const warned = conflict?.warning
                const disabled = conflict?.is_submitter || conflict?.name_matches_author
                return (
                  <label
                    key={c.id}
                    className={`flex items-start gap-2 rounded px-2 py-1.5 text-sm ${
                      warned ? 'bg-amber-50 dark:bg-amber-950/20' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedReviewers.includes(c.id)}
                      onChange={() => onToggleReviewer(c.id)}
                      disabled={disabled}
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span>{c.username}</span>
                        {(c.reviewer_disciplines ?? []).slice(0, 2).map((slug) => (
                          <Badge
                            key={slug}
                            variant="outline"
                            className="border-primary/40 text-[10px] text-primary"
                          >
                            {disciplineNames.get(slug) ?? slug}
                          </Badge>
                        ))}
                        {(c.reviewer_tags ?? []).slice(0, 3).map((tag) => (
                          <Badge key={tag} variant="secondary" className="text-[10px]">
                            {tag}
                          </Badge>
                        ))}
                        {warned && (
                          <Badge variant="outline" className="text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" /> 冲突
                          </Badge>
                        )}
                      </div>
                      {conflict?.warnings && conflict.warnings.length > 0 && (
                        <ul className="mt-1 list-disc pl-4 text-[11px] text-amber-700 dark:text-amber-300">
                          {conflict.warnings.map((w) => (
                            <li key={w}>{w}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </label>
                )
              })}
            </div>
            <div className="flex items-center gap-3">
              <Label htmlFor="due-days" className="shrink-0">
                截止天数
              </Label>
              <Input
                id="due-days"
                type="number"
                min={1}
                max={90}
                value={dueDays}
                onChange={(e) => setDueDays(Number(e.target.value) || 14)}
                className="w-24"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignOpen(false)}>
              取消
            </Button>
            <Button onClick={onBatchAssign} disabled={batchMut.isPending || selectedReviewers.length === 0}>
              {batchMut.isPending ? '指派中…' : `指派给 ${selectedReviewers.length} 位互评成员`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EditorReportSearchDialog
        open={reportsOpen}
        query={reportsQuery}
        onQuery={setReportsQuery}
        onOpenSubmission={(sid) => {
          setReportsOpen(false)
          setViewingId(sid)
        }}
        onClose={() => setReportsOpen(false)}
      />

      {/* 查看作品弹层：总协调复核前先读完整正文 */}
      <EditorManuscriptDialog
        submissionId={viewingId}
        onClose={() => setViewingId(null)}
      />

      {/* 复核弹层 */}
      <Dialog
        open={decidingId !== null}
        onOpenChange={(o) => !o && setDecidingId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              内容整理复核
              {isRevision && (
                <Badge className="ml-2 align-middle bg-violet-500/15 text-violet-700 dark:text-violet-300">
                  返修稿 v{decisionTarget?.latest_version}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>作品 #{decidingId}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[40dvh] space-y-3 overflow-y-auto pr-1">
            {decisionTarget && <RevisionEvidencePanel submission={decisionTarget} />}
            {decidingId !== null && (
              <SubmissionReportsPanel submissionId={decidingId} />
            )}
            <div className="space-y-1">
              <Label>决定</Label>
              <Select
                value={decision}
                onValueChange={(v) => {
                  setDecision(v as typeof decision)
                  if (v !== 'accept') {
                    setDirectAccept(false)
                    setForceAccept(false)
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="accept">通过</SelectItem>
                  <SelectItem value="minor_revision">小改</SelectItem>
                  <SelectItem value="major_revision">大改</SelectItem>
                  <SelectItem value="reject">不通过</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {decision === 'accept' && canDirectAccept && (
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-violet-300 bg-violet-500/5 p-3 dark:border-violet-800">
                <input
                  type="checkbox"
                  checked={directAccept}
                  onChange={(e) => {
                    setDirectAccept(e.target.checked)
                    if (e.target.checked) setWaiveReview(false)
                  }}
                  className="mt-0.5 size-4 shrink-0 accent-violet-600"
                />
                <span className="space-y-1">
                  <span className="block text-sm font-medium">
                    返修稿直接录用（v{decisionTarget?.latest_version}）
                  </span>
                  <span className="block text-xs leading-relaxed text-muted-foreground">
                    作者已按上一轮意见修回。勾选后跳过“本轮必须有通过意见”的互评闸门，
                    直接进入录用；决定会写入作者可见备注和审计日志。首次投稿不能用这一项。
                  </span>
                </span>
              </label>
            )}
            {decision === 'accept' && (
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border/70 p-3">
                <input
                  type="checkbox"
                  checked={forceAccept}
                  onChange={(e) => setForceAccept(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0"
                />
                <span className="space-y-1">
                  <span className="block text-sm font-medium">低于 40 分破例录用</span>
                  <span className="block text-xs leading-relaxed text-muted-foreground">
                    仅用于确有价值的稿子；必须在下方“给作者的说明”里写明理由。
                    该操作会单独写入审计日志。
                  </span>
                </span>
              </label>
            )}
            {decision === 'accept' && (
              <div className="space-y-2 rounded-md border border-amber-300/60 bg-amber-50/60 p-3 dark:border-amber-800 dark:bg-amber-950/20">
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={waiveReview}
                    onChange={(e) => {
                      setWaiveReview(e.target.checked)
                      if (e.target.checked) setDirectAccept(false)
                    }}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span>
                    <span className="font-medium">本篇免互评（内容整理直接通过）</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      仅用于站务特约、专题复核等确实无需互评的作品；会写审计并通知作者。
                    </span>
                  </span>
                </label>
                {waiveReview && (
                  <div className="space-y-1">
                    <Label htmlFor="waive-reason">免互评理由（至少 10 字）</Label>
                    <Input
                      id="waive-reason"
                      value={waiveReason}
                      onChange={(e) => setWaiveReason(e.target.value)}
                      placeholder="例如：站务特约，已由两位内容整理完成内部复核"
                    />
                  </div>
                )}
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="editor-note">
                给作者的说明
                {forceAccept ? '（破例录用必填）' : '（可选）'}
              </Label>
              <Input
                id="editor-note"
                value={editorNote}
                onChange={(e) => setEditorNote(e.target.value)}
                placeholder="将随决定通知发送给作者"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecidingId(null)}>
              取消
            </Button>
            <Button
              onClick={onDecide}
              disabled={decisionMut.isPending || (decision === 'accept' && waiveReview && waiveMut.isPending)}
            >
              {decisionMut.isPending || (decision === 'accept' && waiveReview && waiveMut.isPending)
                ? '提交中…'
                : decision === 'accept' && waiveReview
                  ? '记录免互评并通过'
                  : '提交决定'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={replaceTarget !== null}
        title="更换互评成员"
        description={
          replaceTarget
            ? `将撤回 ${replaceTarget.names || '当前互评成员'} 的在途邀请，再重新选择互评成员。已提交的互评意见不会被删除。`
            : undefined
        }
        confirmText="撤回并重新指派"
        destructive
        onConfirm={() => void onConfirmReplace()}
        onOpenChange={(o) => !o && setReplaceTarget(null)}
      />
    </div>
  )
}


const RECOMMENDATION_LABELS: Record<string, string> = {
  accept: '通过',
  minor_revision: '小改',
  major_revision: '大改',
  reject: '不通过',
}

function reportScore(scores: Record<string, unknown>): string | null {
  const raw = scores?.score
  if (typeof raw === 'number') return raw.toFixed(1)
  if (typeof raw === 'string' && raw.trim()) return raw
  return null
}

function SubmissionReportsPanel({ submissionId }: { submissionId: number }) {
  const { data, isLoading, isError, refetch } = useSubmissionReports(submissionId)
  const subQ = useSubmission(submissionId)
  const requirements = subQ.data?.rework_requirements ?? []
  if (isLoading) return <LoadingSkeleton rows={2} />
  if (isError)
    return (
      <ErrorState message="互评意见加载失败，可重试。" onRetry={() => void refetch()} />
    )
  if (!data || data.length === 0) {
    return (
      <p className="rounded-md border border-dashed bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
        尚无已完成的互评意见；复核前应先等至少两份意见。
      </p>
    )
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
        <FileText className="h-4 w-4" /> 互评意见
        <Badge variant="secondary">{data.length} 份</Badge>
        <span className="text-xs font-normal text-muted-foreground">
          含历史轮次；通过闸门只算当前一轮
        </span>
      </div>
      {data.map((r, index) => (
        <div key={r.id} className="rounded-md border bg-card p-3 text-sm">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="font-medium">
              互评成员 {r.reviewer_username ?? `#${r.reviewer_id ?? index + 1}`}
            </span>
            <Badge variant="outline">{`第 ${r.round ?? 1} 轮`}</Badge>
            {r.assignment_status === 'cancelled' ? (
              <Badge variant="secondary">历史</Badge>
            ) : null}
            <Badge variant="outline">
              {RECOMMENDATION_LABELS[r.recommendation] ?? r.recommendation}
            </Badge>
            {reportScore(r.scores) && (
              <Badge variant="secondary">总分 {reportScore(r.scores)}</Badge>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {new Date(r.submitted_at).toLocaleString()}
            </span>
          </div>
          {r.comments_to_editor?.trim() ? (
            <div>
              <div className="text-xs text-muted-foreground">给内容整理的机密意见</div>
              <p className="whitespace-pre-wrap leading-relaxed" data-i18n-skip>{r.comments_to_editor}</p>
            </div>
          ) : null}
          {r.comments_to_author?.trim() ? (
            <div className="mt-2">
              <div className="text-xs text-muted-foreground">给作者的意见</div>
              <p className="whitespace-pre-wrap leading-relaxed" data-i18n-skip>{r.comments_to_author}</p>
            </div>
          ) : null}
          {reviewDimensionEntries(r.scores).some(([, v]) => (v.suggestion ?? '').trim()) ? (
            <div className="mt-2 space-y-0.5 rounded bg-muted/40 p-2 text-xs">
              <div className="font-medium text-muted-foreground">逐条修改意见</div>
              {reviewDimensionEntries(r.scores)
                .filter(([, v]) => (v.suggestion ?? '').trim())
                .map(([k, v]) => (
                  <p key={k}>
                    <strong>{REVIEW_DIMENSION_LABELS[k] ?? k}</strong>：{v.suggestion}
                  </p>
                ))}
            </div>
          ) : null}
        </div>
      ))}
      {requirements.length > 0 ? (
        <div className="rounded-md border border-sky-500/30 bg-sky-500/5 p-3 text-sm">
          <div className="mb-2 flex flex-wrap items-center gap-2 font-medium">
            退回修改要求
            <span className="text-xs font-normal text-muted-foreground">
              作者逐条回应，编辑复核时可对照
            </span>
          </div>
          <ol className="space-y-2">
            {requirements.map((item, index) => (
              <li key={item.id} className="rounded bg-background/70 p-2">
                <div className="flex flex-wrap items-start gap-2">
                  <span className="min-w-0 flex-1">
                    {index + 1}. {item.text}
                  </span>
                  <Badge variant={item.status === 'addressed' ? 'secondary' : item.status === 'disputed' ? 'destructive' : 'outline'}>
                    {item.status === 'addressed'
                      ? '作者已改'
                      : item.status === 'disputed'
                        ? '作者有异议'
                        : '待回应'}
                  </Badge>
                </div>
                {item.response ? (
                  <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                    作者说明：{item.response}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  )
}

function SubmissionTimelinePanel({ submissionId }: { submissionId: number }) {
  const { data, isLoading } = useSubmissionTimeline(submissionId, submissionId > 0)
  if (isLoading) return <LoadingSkeleton rows={2} />
  if (!data || data.events.length === 0) return null
  return (
    <div className="space-y-2 border-t pt-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <History className="h-4 w-4" /> 全流程追溯
        <span className="text-xs text-muted-foreground">发布 → 版本 → 邀请/拒绝 → 互评 → 复核</span>
      </div>
      <ol className="space-y-1.5 border-l pl-3 text-xs">
        {data.events.map((e, i) => (
          <li key={`${e.at}-${i}`} className="relative">
            <span className="absolute -left-[17px] top-1.5 h-2 w-2 rounded-full bg-primary" />
            <div className="flex flex-wrap gap-2">
              <span className="text-muted-foreground">{new Date(e.at).toLocaleString()}</span>
              <span className="font-medium">{e.title}</span>
            </div>
            {e.detail ? <p className="mt-0.5 text-muted-foreground" data-i18n-skip>{e.detail}</p> : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

function EditorReportSearchDialog({
  open,
  query,
  onQuery,
  onOpenSubmission,
  onClose,
}: {
  open: boolean
  query: string
  onQuery: (value: string) => void
  onOpenSubmission: (submissionId: number) => void
  onClose: () => void
}) {
  const { data, isLoading } = useEditorReportSearch(query)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>互评意见检索</DialogTitle>
          <DialogDescription>
            按作品标题、互评成员用户名或意见正文搜索全部已完成互评；只返回内容整理可见内容。
          </DialogDescription>
        </DialogHeader>
        <Input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="例如：稳健性检验 / 张三 / 样本量"
          autoFocus
        />
        {isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title="没有匹配的互评意见" description="换一个标题话题或互评成员用户名。" />
        ) : (
          <div className="max-h-[60dvh] space-y-2 overflow-y-auto pr-1">
            <p className="text-xs text-muted-foreground">命中 {data.count} 条</p>
            {data.items.map((item) => (
              <div key={item.report_id} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{item.submission_title}</span>
                  <Badge variant="outline">
                    {RECOMMENDATION_LABELS[item.recommendation] ?? item.recommendation}
                  </Badge>
                  <Badge variant="secondary">{`第 ${item.round} 轮`}</Badge>
                  {item.score != null && <Badge variant="outline">总分 {item.score}</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {item.reviewer_username ?? `#${item.reviewer_id}`} ·{' '}
                    {new Date(item.submitted_at).toLocaleString()}
                  </span>
                </div>
                {item.comments_to_editor?.trim() && (
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">
                    给内容整理：<span data-i18n-skip>{item.comments_to_editor}</span>
                  </p>
                )}
                {item.comments_to_author?.trim() && (
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs">
                    给作者：<span data-i18n-skip>{item.comments_to_author}</span>
                  </p>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => onOpenSubmission(item.submission_id)}
                >
                  打开作品与全部意见
                </Button>
              </div>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>关闭</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function EditorManuscriptDialog({
  submissionId,
  onClose,
}: {
  submissionId: number | null
  onClose: () => void
}) {
  const subQ = useSubmission(submissionId ?? 0)
  const mdQ = useSubmissionMarkdown(
    submissionId ?? 0,
    submissionId !== null && !!subQ.data?.markdown_path,
  )
  const pdfTicket = useSubmissionDownloadTicket(submissionId ?? 0, 'pdf', submissionId !== null)
  const docxTicket = useSubmissionDownloadTicket(submissionId ?? 0, 'docx', submissionId !== null)
  const data = subQ.data

  return (
    <Dialog open={submissionId !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>查看作品</DialogTitle>
          <DialogDescription>
            复核前先读正文、开头与互评意见；在线稿可直接读全文，规范 Word/PDF 与作者原件分开取。
          </DialogDescription>
        </DialogHeader>
        {subQ.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : subQ.isError ? (
          <ErrorState message="加载作品失败" onRetry={() => subQ.refetch()} />
        ) : !data ? null : (
          <div className="max-h-[72dvh] space-y-4 overflow-y-auto pr-1 text-sm">
            <div>
              <h3 className="text-base font-semibold leading-snug">{data.title}</h3>
              <div className="mt-1 flex flex-wrap gap-1">
                <Badge variant="secondary">{data.type}</Badge>
                <Badge variant="outline">{data.discipline}</Badge>
                {data.subdiscipline && <Badge variant="outline">{data.subdiscipline}</Badge>}
                <Badge variant="outline">状态：{data.status}</Badge>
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
            {mdQ.data?.content ? (
              <div>
                <div className="mb-1 text-xs text-muted-foreground">正文</div>
                <div className="rounded-md border bg-muted/20 p-3">
                  <MarkdownContent text={mdQ.data.content} className="text-sm leading-relaxed" />
                </div>
              </div>
            ) : data.preview ? (
              <div>
                <div className="text-xs text-muted-foreground">
                  正文预览（若为 PDF/Word 稿，请用下方按钮打开全文）
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
                  {data.preview}
                </p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2 border-t pt-3">
              {pdfTicket.data ? (
                <a
                  href={pdfTicket.data}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-sm font-medium hover:bg-muted"
                >
                  <FileText className="h-4 w-4" /> 在线打开 PDF
                </a>
              ) : null}
              {docxTicket.data ? (
                <a
                  href={docxTicket.data}
                  download
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-sm font-medium hover:bg-muted"
                >
                  <FileText className="h-4 w-4" /> 下载 Word
                </a>
              ) : null}
              {data.has_original || data.file_path ? (
                <button
                  type="button"
                  onClick={() => void downloadSubmissionFile(data.id, 'original')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-sm font-medium hover:bg-muted"
                >
                  <FileText className="h-4 w-4" /> 下载原件
                  {data.original_format ? ` .${data.original_format}` : ''}
                </button>
              ) : null}
              {!mdQ.data?.content && !pdfTicket.data && !docxTicket.data ? (
                <span className="text-xs text-muted-foreground">该作品暂无可打开的原件。</span>
              ) : null}
            </div>
            {data.author_response?.trim() ? (
              <div className="rounded-md border border-primary/20 bg-primary/5 p-3">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                  <FileText className="h-4 w-4" /> 作者逐条回复互评成员
                  {data.author_response_at && (
                    <span className="text-xs font-normal text-muted-foreground">
                      {new Date(data.author_response_at).toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed" data-i18n-skip>{data.author_response}</p>
              </div>
            ) : null}
            <SubmissionReportsPanel submissionId={data.id} />
            <SubmissionTimelinePanel submissionId={data.id} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>关闭</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
