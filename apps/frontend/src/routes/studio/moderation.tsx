import { useEffect, useMemo, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  Check,
  Clock3,
  Gavel,
  History,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { requireEditorGuard } from '@/lib/route-guards'
import { canFinalDecision } from '@/lib/editor-roles'
import { useAdminPreflight, preflightFailureSummary } from '@/hooks/use-admin-preflight'
import { useAuth } from '@/hooks/use-auth'
import { extractError } from '@/lib/utils'
import { plainTextPreview } from '@/lib/text-preview'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, Loading } from '@/components/common/state'
import { PreflightResults } from '@/components/admin/preflight-results'
import ForumModerationPage from '@/components/admin/pages/content/moderation'
import AdminReportsPage from '@/components/admin/pages/content/reports'
import ForumInspectionPage from '@/components/admin/pages/content/forum-inspection'
import AdminCommentsPage from '@/components/admin/pages/content/comments'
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
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

type ModerationTab = 'desk' | 'queue' | 'reports' | 'inspection' | 'comments'

const DESK_DESCRIPTION = '举报、待核验和处置记录放在同一张桌子上。先按等待时间处理，所有动作都会写审计日志。'

const MODERATION_TABS: { key: ModerationTab; label: string }[] = [
  { key: 'desk', label: '待处理' },
  { key: 'queue', label: '核验队列' },
  { key: 'reports', label: '举报记录' },
  { key: 'inspection', label: '主题巡检' },
  { key: 'comments', label: '评论审核' },
]

export const Route = createFileRoute('/studio/moderation')({
  validateSearch: (search: Record<string, unknown>): { tab?: ModerationTab; topic?: number } => {
    const tab = MODERATION_TABS.some((item) => item.key === search.tab)
      ? (search.tab as ModerationTab)
      : undefined
    const topic =
      Number.isInteger(Number(search.topic)) && Number(search.topic) > 0
        ? Number(search.topic)
        : undefined
    return {
      ...(tab && tab !== 'desk' ? { tab } : {}),
      ...(topic ? { topic } : {}),
    }
  },
  beforeLoad: () => requireEditorGuard(),
  component: ModerationPage,
})

interface Author {
  id: number
  username: string
  display_name?: string | null
}

interface Signal {
  code: string
  label: string
  detail: string
  weight: number
}

interface ReportRow {
  id: number
  source?: 'forum' | 'content'
  topic_id: number | null
  reply_id: number | null
  reason: string
  status: 'open' | 'resolved' | 'rejected'
  created_at: string
  resolved_at: string | null
  target_type: 'topic' | 'reply' | 'comment' | 'submission' | null
  target_excerpt: string | null
  target_author: Author | null
  reporter: Author | null
}

interface ReviewRow {
  id: number
  title: string
  body: string
  board_name: string | null
  board_path: string | null
  author: Author | null
  moderation_status: string
  risk_score: number
  moderation_signals: Signal[]
  manual_review_reason: string | null
  review_eta_at: string | null
  created_at: string
}

interface QueuePage {
  data: ReviewRow[]
  meta: { total: number }
}

interface ModerationStats {
  manual_review?: number
  changes_requested?: number
  published?: number
  rejected?: number
}

interface Insights {
  days: number
  decisions: Record<string, number>
  false_positive_rate: number
  first_response_median_minutes?: number | null
  signals: Array<{ code: string; hits: number; false_positive: number; false_positive_rate: number }>
}

interface EventRow {
  id: number
  action: string
  from_status: string | null
  to_status: string | null
  note: string | null
  created_at: string
  actor: Author | null
}

type CaseFilter = 'all' | 'report' | 'review'
type ReportAction = 'dismiss' | 'remove_content' | 'suspend_author'
type ReviewAction = 'approve' | 'changes' | 'reject'

interface ModerationCase {
  key: string
  kind: 'report' | 'review'
  id: number
  title: string
  preview: string
  createdAt: string
  author: Author | null
  report?: ReportRow
  review?: ReviewRow
}

const REPORT_ACTION_COPY: Record<ReportAction, { label: string; title: string; description: string }> = {
  dismiss: {
    label: '驳回举报',
    title: '驳回这条举报',
    description: '只把举报标记为不成立，不会删除内容，也不会停用作者；举报人会收到结果通知。',
  },
  remove_content: {
    label: '移除内容',
    title: '移除被举报内容',
    description: '主题帖与楼层互动会软删除，评论转为拒绝；动作会写入审计日志。',
  },
  suspend_author: {
    label: '停用作者',
    title: '移除内容并停用作者',
    description: '会下架被举报内容，并停用作者账号（现有登录态立即失效）。请先确认举报属实。',
  },
}

const REVIEW_ACTION_COPY: Record<ReviewAction, { label: string; title: string; hint: string }> = {
  approve: {
    label: '通过',
    title: '通过核验并公开',
    hint: '通过后立刻进入公开列表，作者会收到站内通知。',
  },
  changes: {
    label: '要求修改',
    title: '要求作者调整',
    hint: '主题帖会从前台撤下，作者可在原帖上修改；说明会同时写入站内通知。',
  },
  reject: {
    label: '不通过',
    title: '不通过核验',
    hint: '主题帖保持隐藏；作者仍能看到处理说明并修改后重新提交。',
  },
}

const REPORT_PRESETS = [
  '经复核，举报不成立。',
  '内容违反社区规则，已下架。',
  '多次发布违规内容，已下架并停用作者。',
]

const REVIEW_PRESETS: Record<ReviewAction, string[]> = {
  approve: ['内容已核对，符合公开标准。'],
  changes: ['请补充来源与可验证信息，修改后再提交。', '请删去未经证实的个人信息，再重新提交。'],
  reject: ['内容不符合社区规则，暂不公开。', '内容涉及人身攻击，暂不公开。'],
}

const STATUS_LABEL: Record<string, string> = {
  manual_review: '待核验',
  changes_requested: '待作者修改',
  rejected: '未通过',
  published: '已公开',
}

const EVENT_LABEL: Record<string, string> = {
  approve: '通过',
  reject: '不通过',
  changes: '要求修改',
  feedback: '误判反馈',
  batch_approve: '批量通过',
  batch_reject: '批量不通过',
  batch_changes: '批量要求修改',
  undo: '撤销处置',
}

function fmtTime(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('zh-CN', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function minutesSince(iso: string): number {
  return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
}

function waitText(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} 小时`
  return `${Math.round(minutes / (24 * 60))} 天`
}

function targetTypeLabel(row: ReportRow): string {
  if (row.target_type === 'reply') return '楼层互动'
  if (row.target_type === 'comment') return '评论'
  if (row.target_type === 'submission') return '作品'
  return '主题帖'
}

function statusBadge(status: string) {
  return (
    <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
      {STATUS_LABEL[status] ?? status}
    </Badge>
  )
}

function ModerationPage() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const search = Route.useSearch()
  const { user, isAdmin } = useAuth()
  const canSetRules = canFinalDecision(isAdmin, user?.roles ?? [])
  const activeTab: ModerationTab = canSetRules ? (search.tab ?? 'desk') : 'desk'
  const switchTab = (tab: ModerationTab) => {
    void navigate({
      to: '/studio/moderation',
      search: tab === 'desk' ? {} : { tab },
      replace: true,
    })
  }
  const preflight = useAdminPreflight()
  const [filter, setFilter] = useState<CaseFilter>('all')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [dialog, setDialog] = useState<
    | { kind: 'report'; action: ReportAction }
    | { kind: 'review'; action: ReviewAction }
    | null
  >(null)
  const [note, setNote] = useState('')

  // 举报队列的读端点只给主编/副主编（后端 require_chief_editor）。普通编辑也能进这一页做核验，
  // 不能先请求再弹 403：1.81.13 里普通编辑一进页面就看到「请求没有完成」。
  const reportsQ = useQuery({
    queryKey: ['moderation', 'overview', 'reports'],
    queryFn: async () =>
      (await api.get<ReportRow[]>('/forum/reports', { params: { status_filter: 'open' } })).data,
    enabled: canSetRules,
  })

  const queueQ = useQuery({
    queryKey: ['moderation', 'overview', 'queue'],
    queryFn: async () =>
      (
        await api.get<QueuePage>('/forum/moderation/queue', {
          params: { status: 'manual_review', sort: 'oldest', page: 1, page_size: 10 },
        })
      ).data,
  })

  const statsQ = useQuery({
    queryKey: ['moderation', 'overview', 'stats'],
    queryFn: async () => (await api.get<ModerationStats>('/forum/moderation/stats')).data,
  })

  const insightsQ = useQuery({
    queryKey: ['moderation', 'overview', 'insights'],
    queryFn: async () =>
      (await api.get<Insights>('/forum/moderation/insights', { params: { days: 30 } })).data,
  })

  const cases = useMemo<ModerationCase[]>(() => {
    const reportCases: ModerationCase[] = (reportsQ.data ?? []).map((report) => ({
      key: `report-${report.id}`,
      kind: 'report',
      id: report.id,
      title: report.reason || `${targetTypeLabel(report)}举报待处理`,
      preview: report.target_excerpt || '目标内容已不可读',
      createdAt: report.created_at,
      author: report.target_author,
      report,
    }))
    const reviewCases: ModerationCase[] = (queueQ.data?.data ?? []).map((review) => ({
      key: `review-${review.id}`,
      kind: 'review',
      id: review.id,
      title: review.title,
      preview: plainTextPreview(review.body, 180),
      createdAt: review.created_at,
      author: review.author,
      review,
    }))
    return [...reportCases, ...reviewCases].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }, [reportsQ.data, queueQ.data])

  const filteredCases = useMemo(
    () => (filter === 'all' ? cases : cases.filter((item) => item.kind === filter)),
    [cases, filter],
  )

  const selected = filteredCases.find((item) => item.key === selectedKey) ?? filteredCases[0] ?? null

  useEffect(() => {
    if (filteredCases.length === 0) {
      if (selectedKey !== null) setSelectedKey(null)
      return
    }
    if (!selectedKey || !filteredCases.some((item) => item.key === selectedKey)) {
      setSelectedKey(filteredCases[0].key)
    }
  }, [filteredCases, selectedKey])

  const historyQ = useQuery({
    queryKey: ['moderation', 'overview', 'events', selected?.review?.id],
    enabled: selected?.kind === 'review',
    queryFn: async () =>
      (await api.get<EventRow[]>(`/forum/moderation/topics/${selected?.review?.id}/events`)).data,
  })

  const reportMut = useMutation({
    mutationFn: async ({
      row,
      action,
      note: decisionNote,
    }: {
      row: ReportRow
      action: ReportAction
      note: string
    }) =>
      (
        await api.patch(
          row.source === 'content' ? `/forum/content-reports/${row.id}` : `/forum/reports/${row.id}`,
          { action, note: decisionNote || undefined },
        )
      ).data,
    onSuccess: () => {
      toast.success('举报已处理')
      setDialog(null)
      setNote('')
      preflight.reset()
      setSelectedKey(null)
      void qc.invalidateQueries({ queryKey: ['moderation', 'overview'] })
      void qc.invalidateQueries({ queryKey: ['forum'] })
    },
    onError: (err) => toast.error(extractError(err, '处理失败，可稍后重试')),
  })

  const reviewMut = useMutation({
    mutationFn: async ({ id, action, note: decisionNote }: { id: number; action: ReviewAction; note: string }) =>
      (await api.post(`/forum/moderation/topics/${id}/decision`, { action, note: decisionNote })).data,
    onSuccess: () => {
      toast.success('核验结果已记录')
      setDialog(null)
      setNote('')
      setSelectedKey(null)
      void qc.invalidateQueries({ queryKey: ['moderation', 'overview'] })
      void qc.invalidateQueries({ queryKey: ['forum'] })
    },
    onError: (err) => toast.error(extractError(err, '处理失败，可稍后重试')),
  })

  const openDialog = (next: NonNullable<typeof dialog>) => {
    preflight.reset()
    setNote('')
    setDialog(next)
  }

  const submit = async () => {
    if (!selected || !dialog) return
    if (dialog.kind === 'report' && selected.report) {
      const check = await preflight.run('report_disposition', {
        id: selected.report.id,
        source: selected.report.source ?? 'forum',
        action: dialog.action,
        note: note.trim(),
      })
      if (!check) {
        toast.error(preflight.error || '检查没有完成，可再试一次。')
        return
      }
      if (check.status === 'fail') {
        toast.info(preflightFailureSummary(check))
        return
      }
      reportMut.mutate({ row: selected.report, action: dialog.action, note: note.trim() })
      return
    }
    if (dialog.kind === 'review' && selected.review) {
      reviewMut.mutate({ id: selected.review.id, action: dialog.action, note: note.trim() })
    }
  }

  const oldestWait = cases.reduce((max, item) => Math.max(max, minutesSince(item.createdAt)), 0)
  const pendingCount = cases.length
  const actionPending = reportMut.isPending || reviewMut.isPending || preflight.checking
  const noteRequired = dialog?.kind === 'review' && dialog.action !== 'approve' && note.trim().length < 4

  const tabNav = canSetRules ? (
    <nav aria-label="社区治理分类" className="mb-5 flex flex-wrap gap-1.5" role="tablist">
      {MODERATION_TABS.map((item) => {
        const active = activeTab === item.key
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => switchTab(item.key)}
            className={cn(
              'inline-flex min-h-9 items-center rounded-full border px-3 py-1.5 text-xs transition-colors',
              active
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        )
      })}
    </nav>
  ) : null

  if (activeTab !== 'desk') {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {tabNav}
        {activeTab === 'queue' ? <ForumModerationPage highlightTopicId={search.topic} /> : null}
        {activeTab === 'reports' ? <AdminReportsPage /> : null}
        {activeTab === 'inspection' ? <ForumInspectionPage /> : null}
        {activeTab === 'comments' ? <AdminCommentsPage /> : null}
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="治理台"
        description={DESK_DESCRIPTION}
        actions={
          canSetRules ? (
            <Button variant="outline" size="sm" onClick={() => switchTab('queue')}>
              <SlidersHorizontal className="h-3.5 w-3.5" />
              规则与完整队列
            </Button>
          ) : null
        }
      />
      {tabNav}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: '待处理举报', value: canSetRules ? reportsQ.data?.length ?? '—' : '主编处理', Icon: ShieldAlert },
          { label: '待核验主题帖', value: statsQ.data?.manual_review ?? '—', Icon: AlertTriangle },
          {
            label: '首次响应中位数',
            value:
              insightsQ.data?.first_response_median_minutes != null
                ? waitText(insightsQ.data.first_response_median_minutes)
                : '—',
            Icon: Clock3,
          },
          { label: '30 天误判率', value: insightsQ.data ? `${insightsQ.data.false_positive_rate}%` : '—', Icon: ShieldCheck },
        ].map(({ label, value, Icon }) => (
          <Card key={label}>
            <CardContent className="flex items-center justify-between gap-2 p-3 sm:p-4">
              <div className="min-w-0">
                <p className="truncate text-[11px] text-muted-foreground">{label}</p>
                <p className="mt-1 font-mono text-xl font-semibold leading-none">{value}</p>
              </div>
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <span>当前共 {pendingCount} 件待处理</span>
        {cases.length > 0 ? <span>· 最久等待 {waitText(oldestWait)}</span> : null}
        {insightsQ.data ? (
          <span>
            · 近 {insightsQ.data.days} 天通过 {insightsQ.data.decisions.approve ?? 0} · 要求修改{' '}
            {insightsQ.data.decisions.changes ?? 0} · 不通过 {insightsQ.data.decisions.reject ?? 0}
          </span>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto h-7 px-2 text-[11px]"
          onClick={() => {
            void reportsQ.refetch()
            void queueQ.refetch()
            void statsQ.refetch()
            void insightsQ.refetch()
          }}
        >
          刷新
        </Button>
      </div>

      {reportsQ.isLoading || queueQ.isLoading ? (
        <div className="mt-5">
          <Loading />
        </div>
      ) : reportsQ.isError || queueQ.isError ? (
        <div className="mt-5">
          <ErrorState
            message="治理队列加载失败，可重试。"
            onRetry={() => {
              void reportsQ.refetch()
              void queueQ.refetch()
            }}
          />
        </div>
      ) : cases.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            title="队列已经清空"
            description="新的举报和待核验主题帖会进入这里；规则可在右上角调整。"
          />
        </div>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">待处理</h2>
                <p className="mt-1 text-[11px] text-muted-foreground">按等待时间从长到短；先处理积压最久的。</p>
              </div>
              <div className="flex items-center gap-1 rounded-lg border p-0.5">
                {([
                  ['all', `全部 ${cases.length}`],
                  ['report', `举报 ${reportsQ.data?.length ?? 0}`],
                  ['review', `核验 ${queueQ.data?.data.length ?? 0}`],
                ] as const).map(([key, label]) => (
                  <Button
                    key={key}
                    size="sm"
                    variant={filter === key ? 'secondary' : 'ghost'}
                    className="h-7 px-2 text-[11px]"
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="divide-y">
              {filteredCases.map((item) => {
                const waitMinutes = minutesSince(item.createdAt)
                const isSelected = selected?.key === item.key
                const risk = item.review?.risk_score
                return (
                  <button
                    type="button"
                    key={item.key}
                    onClick={() => setSelectedKey(item.key)}
                    className={cn(
                      'flex w-full items-start gap-3 px-2 py-4 text-left transition-colors hover:bg-muted/30',
                      isSelected && 'bg-primary/5',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 inline-flex h-5 shrink-0 items-center rounded-full px-1.5 text-[10px] font-medium',
                        item.kind === 'report'
                          ? 'bg-destructive/10 text-destructive'
                          : 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
                      )}
                    >
                      {item.kind === 'report' ? '举报' : '核验'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{item.title}</span>
                        {risk != null ? <span className="shrink-0 font-mono text-[10px] text-muted-foreground">风险 {risk}</span> : null}
                      </span>
                      <span className="mt-1 line-clamp-2 block text-[11px] leading-5 text-muted-foreground">
                        {item.preview}
                      </span>
                      <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                        <span>{item.author?.display_name || item.author?.username || '已注销'}</span>
                        <span>{item.kind === 'report' ? targetTypeLabel(item.report!) : item.review?.board_name || '未分区'}</span>
                        <span className={waitMinutes > 24 * 60 ? 'font-medium text-destructive' : undefined}>
                          等待 {waitText(waitMinutes)}
                        </span>
                      </span>
                    </span>
                    <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </button>
                )
              })}
            </div>
          </section>

          <aside className="lg:sticky lg:top-20 lg:self-start">
            <Card>
              <CardContent className="p-4">
                {selected ? (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={selected.kind === 'report' ? 'destructive' : 'secondary'} className="h-5 px-1.5 text-[10px]">
                        {selected.kind === 'report' ? '举报' : '核验'}
                      </Badge>
                      {selected.review ? statusBadge(selected.review.moderation_status) : null}
                      {selected.review?.risk_score != null ? (
                        <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                          风险 {selected.review.risk_score}
                        </Badge>
                      ) : null}
                    </div>

                    <h3 className="mt-2 text-[15px] font-semibold leading-snug">{selected.title}</h3>

                    {selected.review?.id ? (
                      <Link
                        to="/forum/$topicId"
                        params={{ topicId: String(selected.review.id) }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary"
                      >
                        打开原帖 <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    ) : selected.report?.topic_id ? (
                      <Link
                        to="/forum/$topicId"
                        params={{ topicId: String(selected.report.topic_id) }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary"
                      >
                        打开被举报主题帖 <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    ) : null}

                    <div className="mt-3 space-y-1.5 text-[11px] text-muted-foreground">
                      <p>作者：{selected.author?.display_name || selected.author?.username || '已注销'}</p>
                      {selected.report ? (
                        <>
                          <p>举报人：{selected.report.reporter?.display_name || selected.report.reporter?.username || '已注销'}</p>
                          <p>类型：{targetTypeLabel(selected.report)}</p>
                        </>
                      ) : null}
                      {selected.review ? (
                        <>
                          <p>分区：{selected.review.board_path || selected.review.board_name || '未分区'}</p>
                          <p>{selected.review.review_eta_at ? `预计时限：${fmtTime(selected.review.review_eta_at)}` : '未设处理时限'}</p>
                        </>
                      ) : null}
                      <p>提交：{fmtTime(selected.createdAt)} · 等待 {waitText(minutesSince(selected.createdAt))}</p>
                    </div>

                    {selected.report ? (
                      <div className="mt-3 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-[12px] leading-6">
                        <p className="font-medium text-destructive">举报理由</p>
                        <p className="mt-0.5 text-muted-foreground">{selected.report.reason || '未填写'}</p>
                        <p className="mt-2 font-medium text-destructive">被举报内容</p>
                        <p className="mt-0.5 text-muted-foreground">{selected.report.target_excerpt || '内容已不可读'}</p>
                      </div>
                    ) : null}

                    {selected.review ? (
                      <div className="mt-3 space-y-2">
                        {selected.review.manual_review_reason ? (
                          <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[12px] leading-6 text-muted-foreground">
                            {selected.review.manual_review_reason}
                          </p>
                        ) : null}
                        {selected.review.moderation_signals.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {selected.review.moderation_signals.slice(0, 5).map((signal) => (
                              <Badge key={signal.code} variant="outline" className="h-5 px-1.5 text-[10px]">
                                {signal.label} +{signal.weight}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                        {selected.review.body ? (
                          <p className="line-clamp-6 rounded-lg border bg-muted/25 px-3 py-2 text-[12px] leading-6 text-muted-foreground">
                            {plainTextPreview(selected.review.body, 320)}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {selected.review ? (
                      <div className="mt-3 border-t pt-3">
                        <p className="flex items-center gap-1 text-[12px] font-semibold">
                          <History className="h-3.5 w-3.5" /> 处理记录
                        </p>
                        {historyQ.isLoading ? (
                          <p className="mt-1 text-[11px] text-muted-foreground">读取中…</p>
                        ) : historyQ.data?.length ? (
                          <ul className="mt-1.5 space-y-1 text-[10px] text-muted-foreground">
                            {historyQ.data.slice(0, 4).map((event) => (
                              <li key={event.id} className="flex items-center justify-between gap-2">
                                <span className="truncate">
                                  {EVENT_LABEL[event.action] ?? event.action}
                                  {event.note ? ` · ${event.note}` : ''}
                                </span>
                                <span className="shrink-0">{fmtTime(event.created_at)}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-[11px] text-muted-foreground">还没有人工处置记录。</p>
                        )}
                      </div>
                    ) : null}

                    <div className="mt-4 grid gap-1.5">
                      {selected.kind === 'review' ? (
                        <>
                          <Button size="sm" onClick={() => openDialog({ kind: 'review', action: 'approve' })}>
                            <Check className="h-3.5 w-3.5" /> 通过核验
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => openDialog({ kind: 'review', action: 'changes' })}>
                            <Gavel className="h-3.5 w-3.5" /> 要求修改
                          </Button>
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => openDialog({ kind: 'review', action: 'reject' })}>
                            不通过
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button size="sm" variant="outline" onClick={() => openDialog({ kind: 'report', action: 'dismiss' })}>
                            <Check className="h-3.5 w-3.5" /> 驳回举报
                          </Button>
                          <Button size="sm" onClick={() => openDialog({ kind: 'report', action: 'remove_content' })}>
                            <Trash2 className="h-3.5 w-3.5" /> 移除内容
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => openDialog({ kind: 'report', action: 'suspend_author' })}>
                            <Ban className="h-3.5 w-3.5" /> 停用作者
                          </Button>
                        </>
                      )}
                    </div>
                    <p className="mt-3 text-[10px] leading-5 text-muted-foreground">
                      每个动作都会写审计日志；举报处置会向举报人通知结果。
                      {!canSetRules ? ' 更细的规则设置由主编处理。' : ''}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">从左边选一件开始。</p>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.kind === 'report' ? REPORT_ACTION_COPY[dialog.action].title : dialog ? REVIEW_ACTION_COPY[dialog.action].title : ''}</DialogTitle>
            <DialogDescription>
              {dialog?.kind === 'report' ? REPORT_ACTION_COPY[dialog.action].description : dialog ? REVIEW_ACTION_COPY[dialog.action].hint : ''}
            </DialogDescription>
          </DialogHeader>
          {dialog ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(dialog.kind === 'report' ? REPORT_PRESETS : REVIEW_PRESETS[dialog.action]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="rounded-full border px-2 py-1 text-left text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    onClick={() => setNote(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div>
                <Label htmlFor="moderation-note">
                  处理说明{dialog.kind === 'report' ? '（可选）' : dialog.action === 'approve' ? '（可选）' : '（至少 4 个字）'}
                </Label>
                <Textarea
                  id="moderation-note"
                  rows={4}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="写清楚原因或需要作者调整的地方；作者或举报人会在通知里看到。"
                  className="mt-1.5"
                />
              </div>
              {dialog.kind === 'report' ? (
                <>
                  {preflight.error ? <p className="text-sm text-destructive">{preflight.error}</p> : null}
                  <PreflightResults result={preflight.result} />
                </>
              ) : null}
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)}>取消</Button>
                <Button
                  variant={dialog.kind === 'report' && dialog.action === 'suspend_author' ? 'destructive' : 'default'}
                  disabled={actionPending || noteRequired}
                  onClick={() => void submit()}
                >
                  {actionPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  确认
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
