import { useEffect, useRef, useState } from 'react'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
  useRouterState,
  useSearch,
} from '@tanstack/react-router'
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  Download,
  ExternalLink,
  FileText,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { getAuthState } from '@/lib/auth'
import { useLang } from '@/lib/i18n'
import {
  downloadSubmissionFile,
  downloadSubmissionVersion,
  useDeleteSubmission,
  useMySubmissions,
  useResubmitSubmission,
  useSubmission,
  useSubmissionReports,
  useSubmissionVersions,
  useSubmissionVersionDiff,
  useResourceAnalytics,
  useSaveAuthorResponse,
  useSaveReworkResponse,
  useUploadSubmissionFile,
  useWithdrawSubmission,
} from '@/hooks/api/use-modules'
import type {
  IngestResource,
  ReviewReportResponse,
  SubmissionResponse,
  SubmissionStatus,
  MySubmissionFilter,
  ReworkRequirement,
} from '@/lib/types'
import { displayTypeLabel } from '@/lib/resource-labels'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useCapabilities } from '@/hooks/use-capabilities'
import { useWallet } from '@/hooks/api/use-currency'
import { cn, extractError, formatDateTime } from '@/lib/utils'
import { normalizeAbstract } from '@/lib/abstract'
import { PageHeader } from '@/components/common/page-header'
import { Pagination } from '@/components/common/pagination'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import WorkflowTimeline from '@/components/WorkflowTimeline'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

// 注册 router state 的 preset 字段：ingest 页通过 navigate state 传预填数据，
// 借助 HistoryState 接口的声明合并让两端都类型安全
declare module '@tanstack/history' {
  interface HistoryState {
    preset?: IngestResource
  }
}

export const Route = createFileRoute('/studio/works')({
  beforeLoad: () => {
    if (!getAuthState().isAuthenticated) throw redirect({ to: '/login', search: { redirect: '/studio/works' } })
  },
  component: SubmissionsPage,
})

interface SubmissionSearch {
  status?: MySubmissionFilter | 'all'
  page?: number
  /** 通知深链：直接打开某条作品，不用先翻列表。 */
  submission?: number
}

// 作者视角只有「要不要我改」两类：评审流转统一为审核中，所有需要改稿的状态
// 统一为待修改。具体是大改、小改还是退回修改，用作品上的状态徽章区分即可。
const STATUS_TABS: { value: MySubmissionFilter | 'all'; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'needs_revision', label: '待修改' },
  { value: 'reviewing', label: '审核中' },
  { value: 'accepted', label: '已公开' },
  { value: 'rejected', label: '已不通过' },
  { value: 'withdrawn', label: '已撤稿' },
]

function normalizeStatusTab(raw: SubmissionSearch['status']): MySubmissionFilter | 'all' {
  switch (raw) {
    case 'major_revision':
    case 'minor_revision':
    case 'rework_requested':
      return 'needs_revision'
    case 'pending':
    case 'under_review':
    case 'resubmitted':
      return 'reviewing'
    default:
      return raw ?? 'all'
  }
}

// 作者可编辑内容的状态（与后端 update_submission 的状态门一致）
const EDITABLE_STATUSES = ['pending', 'major_revision', 'minor_revision', 'rework_requested']

function statusBadge(status: SubmissionStatus) {
  switch (status) {
    case 'pending':
      return <Badge variant="secondary">待回应</Badge>
    case 'under_review':
      return <Badge className="bg-primary/15 text-primary">互评中</Badge>
    case 'major_revision':
      return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300">待大改</Badge>
    case 'minor_revision':
      return <Badge className="bg-yellow-500/15 text-yellow-700 dark:text-yellow-300">待小改</Badge>
    case 'rework_requested':
      return <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300">退回修改</Badge>
    case 'accepted':
      return <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">已公开</Badge>
    case 'rejected':
      return <Badge variant="destructive">已不通过</Badge>
    case 'withdrawn':
      return <Badge variant="outline">已撤稿</Badge>
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}

// 状态语义提示：第一次发布作品的作者最焦虑的是"这个状态是什么意思、我该做什么"。
// 一句话讲清现状与下一步，展示在详情面板状态徽章下方。
const STATUS_HINTS: Record<string, string> = {
  pending: '内容整理会先做基础检查，通常 3–7 天更新；不用重复提交。',
  under_review: '互评进行中：互评意见提交后会出现在这里。',
  major_revision: '需要大幅修改：按意见改完后，在详情逐条回应，再更新一版。',
  minor_revision: '需要小幅修改：调整后更新一版，系统会自动派给全部合格审稿人，进入下一轮互评。',
  rework_requested: '作品已退回修改：点「修改作品」按意见改完并保存，再点「重新提交修改稿」。重交后自动派给全部合格审稿人，进入下一轮互评。',
  resubmitted: '修改版已提交，等待内容整理复核；有未尽事项可在详情补充。',
  accepted: '已公开。作品进入内容库，登录后可读。',
  rejected: '本次已不通过。可以按反馈修改后重新投稿。',
  withdrawn: '已由作者主动撤回；版本与互评历史仍保留在详情中。',
}

function statusHint(status: string): string {
  return STATUS_HINTS[status] ?? ''
}

function SubmissionsPage() {
  const navigate = useNavigate()
  const en = useLang() === 'en'
  // 上传约束来自服务端（/capabilities），前端不再维护第二份规则。
  const caps = useCapabilities()
  const wallet = useWallet()
  const revisionCost = wallet.data?.published_revision_cost ?? 10
  const uploadMaxMb = Math.round((caps.data?.upload_max_bytes ?? 50 * 1024 * 1024) / 1024 / 1024)
  const maxUploadBytes = caps.data?.upload_max_bytes ?? 50 * 1024 * 1024
  const acceptAttr = (caps.data?.upload_extensions ?? ['.docx', '.doc', '.pdf', '.txt', '.zip']).join(',')
  const search = useSearch({ strict: false }) as SubmissionSearch
  const statusTab = normalizeStatusTab(search.status)
  const tabs = STATUS_TABS
  const page = search.page ?? 1
  const status = statusTab === 'all' ? undefined : statusTab

  const isMobile = useIsMobile()
  const { data, isLoading, isError, refetch } = useMySubmissions(status, page, 20)
  const linkedSubmissionId = Number(search.submission ?? 0)
  const linkedSubmission = useSubmission(linkedSubmissionId)
  const deleteMut = useDeleteSubmission()
  const uploadMut = useUploadSubmissionFile()
  const resubmitMut = useResubmitSubmission()
  const saveResponseMut = useSaveAuthorResponse()
  const saveReworkMut = useSaveReworkResponse()
  const withdrawMut = useWithdrawSubmission()

  const [detail, setDetail] = useState<SubmissionResponse | null>(null)
  const [requirementDraft, setRequirementDraft] = useState<
    Record<string, { status: ReworkRequirement['status']; note: string }>
  >({})
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [withdrawReason, setWithdrawReason] = useState('')
  const [diffVersion, setDiffVersion] = useState<number | null>(null)
  const [authorResponseDraft, setAuthorResponseDraft] = useState('')
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const [resubmitOpen, setResubmitOpen] = useState(false)
  const [resubmitNote, setResubmitNote] = useState('')
  const [revisionFile, setRevisionFile] = useState<File>()
  const revisionFileInput = useRef<HTMLInputElement>(null)
  const [useSavedManuscript, setUseSavedManuscript] = useState(false)
  const [revisionError, setRevisionError] = useState('')
  // 仅在 detail 对话框打开时拉取互评意见 / 版本历史（hook 通过 enabled 守卫）；
  // 必须放在 detail useState 之后，否则 TS2448/2454 报"使用先于声明"。
  const reportsQ = useSubmissionReports(detail?.id ?? 0)
  const versionsQ = useSubmissionVersions(detail?.id ?? 0, detail !== null)
  const latest = versionsQ.data?.[0]
  const missingOriginalVersion = detail && !detail.file_path &&
    latest?.submission_id === detail.id && !latest.file_path &&
    (latest.version === 1
      ? latest.has_saved_body && detail.markdown_path && ['pending', 'under_review'].includes(detail.status)
      : ['under_review', 'resubmitted'].includes(detail.status))
    ? latest.version : undefined
  const diffQ = useSubmissionVersionDiff(
    detail?.id ?? 0,
    diffVersion ?? 0,
    detail !== null && diffVersion !== null,
  )
  const analyticsQ = useResourceAnalytics(
    detail?.resource_id ?? 0,
    detail?.status === 'accepted' && (detail?.resource_id ?? 0) > 0,
  )

  useEffect(() => {
    setAuthorResponseDraft(detail?.author_response ?? '')
  }, [detail?.id, detail?.author_response])

  useEffect(() => {
    const draft: Record<string, { status: ReworkRequirement['status']; note: string }> = {}
    for (const item of detail?.rework_requirements ?? []) {
      draft[item.id] = {
        status: item.status || 'pending',
        note: item.response || '',
      }
    }
    setRequirementDraft(draft)
  }, [detail?.id, detail?.rework_requirements])

  const linkedDetailApplied = useRef(0)
  useEffect(() => {
    if (!linkedSubmissionId || linkedDetailApplied.current === linkedSubmissionId) return
    if (!linkedSubmission.data) return
    linkedDetailApplied.current = linkedSubmissionId
    setDetail(linkedSubmission.data)
  }, [linkedSubmissionId, linkedSubmission.data])

  const onSaveAuthorResponse = async () => {
    if (!detail) return
    try {
      const updated = await saveResponseMut.mutateAsync({
        id: detail.id,
        response: authorResponseDraft,
      })
      setDetail(updated)
      toast.success('已保存逐条回复，内容整理复核时可看到')
    } catch (err) {
      toast.error(extractError(err, '回复保存失败'))
    }
  }

  const onSaveRequirements = async () => {
    if (!detail) return
    const items = (detail.rework_requirements ?? []).map((item) => ({
      requirement_id: item.id,
      status: requirementDraft[item.id]?.status ?? 'pending',
      note: requirementDraft[item.id]?.note ?? '',
    }))
    try {
      const updated = await saveReworkMut.mutateAsync({ id: detail.id, items })
      setDetail(updated)
      toast.success('逐条回应已保存，内容整理复核时可看到')
    } catch (err) {
      toast.error(extractError(err, '逐条回应保存失败'))
    }
  }

  const onWithdraw = async () => {
    if (!detail) return
    try {
      const updated = await withdrawMut.mutateAsync({
        id: detail.id,
        reason: withdrawReason.trim(),
      })
      setDetail(updated)
      setWithdrawOpen(false)
      setWithdrawReason('')
      toast.success('作品已撤回；版本和互评历史仍保留')
    } catch (err) {
      toast.error(extractError(err, '撤稿失败'))
    }
  }

  const onUploadFile = async (file: File) => {
    if (!detail) return
    try {
      const updated = await uploadMut.mutateAsync({ id: detail.id, file, version: missingOriginalVersion })
      setDetail(updated)
      toast.success(missingOriginalVersion
        ? (en ? `Original attached to v${missingOriginalVersion}` : `原件已补传到 v${missingOriginalVersion}`)
        : '文件已上传')
      // 结构报告：作者上传后立刻知道"离《作品规范》还差什么"。
      const report = updated.format_report
      if (report && !report.ok) {
        const missing = report.items.filter((i) => !i.ok).map((i) => i.label).join('、')
        toast.warning(`已上传，但结构检查提示缺少：${missing}`, {
          description: '点击作品详情查看各项修正建议；不影响内容整理通过。',
          duration: 8000,
        })
      } else if (report?.ok) {
        toast.success('结构检查通过：开头、话题、章节与出处说明齐全')
      }
    } catch (err) {
      toast.error(extractError(err, '上传失败'))
    }
  }

  const openRevisionDialog = () => {
    setResubmitNote('')
    setRevisionFile(undefined)
    // 作者刚在创作台保存过在线稿，默认提交已保存稿件，不必再上传原件；
    // 只有既没有在线正文也没有原件的旧稿才需要重新选择文件。
    setUseSavedManuscript(Boolean(detail?.markdown_path || detail?.file_path))
    setRevisionError('')
    setResubmitOpen(true)
  }

  // 待大改/待小改状态下作者发布新版本，触发 submission → resubmitted → under_review。
  // 新版本会把当前作品内容快照存档，note 随版本推送给内容整理。
  const onResubmit = async () => {
    if (!detail || (!revisionFile && !useSavedManuscript) || uploadMut.isPending || resubmitMut.isPending) return
    setRevisionError('')
    try {
      const updated = await resubmitMut.mutateAsync({
        id: detail.id,
        note: resubmitNote.trim() || undefined,
        file: revisionFile,
      })
      setDetail(updated)
      setResubmitOpen(false)
      setResubmitNote('')
      toast.success(
        updated.status === 'resubmitted'
          ? '材料已补齐，等待内容整理复核'
          : detail.status === 'rework_requested'
            ? '修改稿已重新提交，系统已自动派给全部合格审稿人'
            : '已更新版本，系统已自动派给全部合格审稿人',
      )
    } catch (err) {
      setRevisionError(extractError(err, en ? 'Could not submit this version. Please retry.' : '版本提交失败，请重试。'))
    }
  }

  // ingest 页 "提交到目录" 通过 router state 传预填数据：
  // 直接转交给四步向导页（由向导消费 preset 并清空 state）。
  const preset = useRouterState({
    select: (s) => s.location.state?.preset,
  })
  const presetHandled = useRef(false)
  useEffect(() => {
    if (!preset || presetHandled.current) return
    presetHandled.current = true
    void navigate({ to: '/write', state: { preset }, replace: true })
  }, [preset, navigate])

  const updateSearch = (patch: Partial<SubmissionSearch>) => {
    void navigate({
      to: '/studio/works',
      search: { ...search, ...patch },
      replace: true,
    })
  }

  const closeDetail = () => {
    setDetail(null)
    linkedDetailApplied.current = 0
    if (search.submission) updateSearch({ submission: undefined })
  }

  const onConfirmDelete = async () => {
    if (deleteId === null) return
    const target = deleteId
    setDeleteId(null)
    try {
      await deleteMut.mutateAsync(target)
      toast.success('已撤回')
    } catch (err) {
      toast.error(extractError(err, '撤回失败'))
    }
  }

  return (
    <div>
      <PageHeader
        title="我的创作"
        description="投出去的稿、修改要求和公开进度都在这里；创作数据去「我的 → 创作」，选题与待办去工作台。"
        actions={
          <>
            <Button
              onClick={() => {
                void navigate({ to: '/write' })
              }}
            >
              <Plus className="h-4 w-4" />
              写新的一篇
            </Button>
          </>
        }
      />

      <div
        role="tablist"
        aria-label="按作品状态筛选"
        className="mb-5 flex items-center gap-1 overflow-x-auto border-b pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t) => {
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
            </button>
          )
        })}
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : isError ? (
        <ErrorState message="作品列表加载失败，可重试。" onRetry={() => refetch()} />
      ) : !data || data.data.length === 0 ? (
        <EmptyState
          title={statusTab === 'all' ? '还没有作品' : '当前筛选下没有作品'}
          description={
            statusTab === 'needs_revision'
              ? '待修改包含待大改、待小改和退回修改；这里没有需要你修改的稿件，可以看看全部作品。'
              : statusTab === 'reviewing'
                ? '审核中包括待回应、互评中和重新提交待复核；这里暂时没有稿件。'
                : '换个筛选或查看全部作品，草稿会自动保存在本机和账号里。'
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {statusTab !== 'all' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => updateSearch({ status: 'all', page: 1 })}
                >
                  查看全部作品
                </Button>
              )}
              <Button asChild size="sm">
                <Link to="/write">
                  <Plus className="mr-1 h-4 w-4" />
                  写新的一篇
                </Link>
              </Button>
            </div>
          }
        />
      ) : (
        isMobile ? (
          <div className="mt-4 space-y-3">
            {data.data.map((s) => (
              <div
                key={s.id}
                onClick={() => setDetail(s)}
                className="cursor-pointer rounded-lg border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="line-clamp-2 text-sm font-medium">{s.title}</p>
                  {statusBadge(s.status)}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {displayTypeLabel(s.type, undefined, s.content_track, s.track)} · {s.discipline}
                </p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <time className="text-xs text-muted-foreground">
                    {new Date(s.submitted_at).toLocaleDateString()}
                  </time>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    {s.resource_id != null ? (
                      <Button variant="ghost" size="sm" asChild>
                        <Link
                          to="/catalog/$resourceId"
                          params={{ resourceId: String(s.resource_id) }}
                        >
                          <ExternalLink className="h-4 w-4" />
                          查看作品
                        </Link>
                      </Button>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => setDetail(s)}>
                        {EDITABLE_STATUSES.includes(s.status) ? '处理稿件' : '查看详情'}
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
        <Card className="mt-4">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>标题</TableHead>
                  <TableHead className="w-20">类型</TableHead>
                  <TableHead>话题</TableHead>
                  <TableHead className="w-24">状态</TableHead>
                  <TableHead className="w-32">发布时间</TableHead>
                  <TableHead className="w-24">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.data.map((s) => (
                  <TableRow
                    key={s.id}
                    className="cursor-pointer"
                    onClick={() => setDetail(s)}
                  >
                    {/* 同 catalog 表格：长文本列 max-w+truncate，保证状态/时间/操作列在 1280px 内可见 */}
                    <TableCell className="max-w-[320px] truncate font-medium">
                      {s.title}
                    </TableCell>
                    <TableCell>{displayTypeLabel(s.type, undefined, s.content_track, s.track)}</TableCell>
                    <TableCell className="max-w-[200px] truncate text-muted-foreground">
                      {s.discipline}
                    </TableCell>
                    <TableCell>{statusBadge(s.status)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(s.submitted_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      {/* 公开后物化出的目录条目：作者需要一条直达自己已公开作品的路径，
                          否则公开之后整条链路就断在这里了；未公开稿件则给出明确的下一步入口，
                          避免“待修改”一行操作列看起来是空的。 */}
                      {s.resource_id != null ? (
                        <Button variant="ghost" size="sm" asChild>
                          <Link
                            to="/catalog/$resourceId"
                            params={{ resourceId: String(s.resource_id) }}
                          >
                            <ExternalLink className="h-4 w-4" />
                            查看作品
                          </Link>
                        </Button>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => setDetail(s)}>
                          {EDITABLE_STATUSES.includes(s.status) ? '处理' : '查看详情'}
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        )
      )}

      {data && (
        <Pagination
          page={data.meta.page}
          totalPages={data.meta.total_pages}
          onPageChange={(p) => updateSearch({ page: p })}
        />
      )}

      {/* 详情 Dialog */}
      <Dialog open={!!detail} onOpenChange={(o) => !o && closeDetail()}>
        <DialogContent mobileFullscreen className="max-sm:p-4 sm:max-w-2xl">
          <DialogHeader className="pr-8">
            <DialogTitle className="break-words">{detail?.title}</DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="min-w-0 space-y-3 break-words text-sm">
              {/* 常驻操作栏：点进作品第一屏就能直接修改、提交新版本、修订或撤稿，
                  不用滚到长内容最底部找按钮（手机端尤其明显）。 */}
              <div className="sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-background/95 p-2 shadow-sm backdrop-blur">
                {EDITABLE_STATUSES.includes(detail.status) && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigate({
                          to: '/write',
                          search: { edit: detail.id },
                        })
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                      修改作品
                    </Button>
                    {['major_revision', 'minor_revision'].includes(detail.status) && (
                      <Button size="sm" disabled={uploadMut.isPending} onClick={openRevisionDialog}>
                        <RefreshCw className="h-4 w-4" />
                        更新版本
                      </Button>
                    )}
                    {detail.status === 'rework_requested' && (
                      <Button size="sm" disabled={uploadMut.isPending} onClick={openRevisionDialog}>
                        <RefreshCw className="h-4 w-4" />
                        重新提交修改稿
                      </Button>
                    )}
                  </>
                )}
                {detail.status === 'accepted' &&
                  detail.resource_id != null &&
                  detail.resource_publication_status === 'published' &&
                  !(
                    detail.publish_at &&
                    new Date(detail.publish_at).getTime() > Date.now()
                  ) && (
                    <Button size="sm" asChild>
                      <Link to="/submissions/revise" search={{ id: detail.id }}>
                        <Pencil className="h-4 w-4" />
                        修订已发表
                      </Link>
                    </Button>
                  )}
                {detail.resource_id != null && (
                  <Button size="sm" variant="outline" asChild>
                    <Link
                      to="/catalog/$resourceId"
                      params={{ resourceId: String(detail.resource_id) }}
                    >
                      <ExternalLink className="h-4 w-4" />
                      {detail.resource_publication_status === 'published' ? '查看作品' : '预览作品'}
                    </Link>
                  </Button>
                )}
                {['pending', 'under_review', 'major_revision', 'minor_revision', 'rework_requested', 'resubmitted'].includes(
                  detail.status,
                ) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto text-muted-foreground hover:text-destructive"
                    onClick={() => setWithdrawOpen(true)}
                  >
                    <Trash2 className="h-4 w-4" />
                    主动撤稿
                  </Button>
                )}
                {['rejected', 'withdrawn'].includes(detail.status) &&
                  detail.resource_id == null && (
                    <Button size="sm" variant="outline" asChild>
                      <Link to="/write">
                        <Plus className="h-4 w-4" />
                        写新的一篇
                      </Link>
                    </Button>
                  )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{detail.type}</Badge>
                {statusBadge(detail.status)}
                <span className="text-muted-foreground">{detail.discipline}</span>
                <span className="text-muted-foreground">{detail.year}</span>
              </div>
              {statusHint(detail.status) && (
                <p className="rounded-md bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  {statusHint(detail.status)}
                </p>
              )}
              {detail.status === 'rework_requested' ? (
                <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium">作品已退回修改</div>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        先点「修改作品」按意见改完并保存；确认内容已更新后，再点「重新提交修改稿」。
                        只修改不重交，作品不会回到互评。
                      </p>
                      {detail.rework_due_at ? (
                        <p className="mt-1 inline-flex items-center gap-1 text-xs text-sky-800 dark:text-sky-300">
                          <Clock className="h-3.5 w-3.5" />
                          修回截止 {new Date(detail.rework_due_at).toLocaleDateString()}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <Badge variant="outline" className="border-sky-500/40 text-sky-800 dark:text-sky-300">
                        用上方操作栏处理
                      </Badge>
                    </div>
                  </div>
                  {detail.rework_requirements && detail.rework_requirements.length > 0 ? (
                    <div className="mt-3 space-y-2 border-t border-sky-500/20 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-medium text-sky-900 dark:text-sky-200">
                          逐条回应修改要求
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void onSaveRequirements()}
                          disabled={saveReworkMut.isPending}
                        >
                          {saveReworkMut.isPending ? '保存中…' : '保存逐条回应'}
                        </Button>
                      </div>
                      {detail.rework_requirements.map((item, index) => {
                        const draft = requirementDraft[item.id] ?? {
                          status: item.status,
                          note: item.response ?? '',
                        }
                        return (
                          <div key={item.id} className="rounded-md border bg-background/80 p-2">
                            <div className="flex flex-wrap items-start gap-2">
                              <span className="min-w-0 flex-1 text-sm">
                                {index + 1}. {item.text}
                              </span>
                              <div className="flex shrink-0 gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={draft.status === 'addressed' ? 'default' : 'outline'}
                                  className="h-7 px-2 text-xs"
                                  onClick={() =>
                                    setRequirementDraft((prev) => ({
                                      ...prev,
                                      [item.id]: { ...draft, status: 'addressed' },
                                    }))
                                  }
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  已改
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={draft.status === 'disputed' ? 'destructive' : 'outline'}
                                  className="h-7 px-2 text-xs"
                                  onClick={() =>
                                    setRequirementDraft((prev) => ({
                                      ...prev,
                                      [item.id]: { ...draft, status: 'disputed' },
                                    }))
                                  }
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  有异议
                                </Button>
                              </div>
                            </div>
                            <Textarea
                              className="mt-2 min-h-[52px] text-xs"
                              rows={2}
                              value={draft.note}
                              placeholder="说明改在哪个版本/章节，或为什么有异议；编辑复核时会看到"
                              onChange={(e) =>
                                setRequirementDraft((prev) => ({
                                  ...prev,
                                  [item.id]: {
                                    ...draft,
                                    note: e.target.value.slice(0, 2000),
                                  },
                                }))
                              }
                            />
                          </div>
                        )
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {detail.similarity_score != null && detail.similarity_score >= 35 ? (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-relaxed">
                  <div className="mb-1 flex items-center gap-2 font-medium">
                    <span>站内相似度 {detail.similarity_score.toFixed(1)} / 100</span>
                    <Badge variant="outline">
                      {detail.similarity_score >= 70 ? '高度重复' : '建议核对'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    这是与本站已公开内容、已有作品的文本重合度，不是任何外部查重系统的结论。相似不等于抄袭，请核对引用与原创表述。
                  </p>
                  {detail.similarity_matches && detail.similarity_matches.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {detail.similarity_matches.map((m) => (
                        <li key={`${m.kind}-${m.id}`} className="flex flex-wrap items-center gap-1">
                          <span className="text-muted-foreground">
                            {m.kind === 'resource' ? '已公开' : '作品'} #{m.id}
                          </span>
                          <span className="min-w-0 truncate">{m.title}</span>
                          <span className="tabular-nums text-muted-foreground">{m.score.toFixed(1)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              <WorkflowTimeline
                status={detail.status}
                submittedAt={new Date(detail.submitted_at)}
                reviewedAt={detail.reviewed_at ? new Date(detail.reviewed_at) : null}
              />
              <div>
                <span className="text-muted-foreground">署名：</span>
                {detail.authors.join(', ')}
              </div>
              {detail.venue && (
                <div>
                  <span className="text-muted-foreground">来源说明：</span>
                  {detail.venue}
                </div>
              )}
              {detail.subdiscipline && (
                <div>
                  <span className="text-muted-foreground">细分话题：</span>
                  {detail.subdiscipline}
                </div>
              )}
              {detail.keywords && detail.keywords.length > 0 && (
                <div>
                  <span className="text-muted-foreground">话题：</span>
                  {detail.keywords.join(', ')}
                </div>
              )}
              {detail.tags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {detail.tags.map((t) => (
                    <Badge key={t} variant="secondary">
                      {t}
                    </Badge>
                  ))}
                </div>
              )}
              <div>
                <span className="text-muted-foreground">开头</span>
                <p className="mt-1 whitespace-pre-wrap">{normalizeAbstract(detail.abstract)}</p>
              </div>
              <div>
                <span className="text-muted-foreground">预览</span>
                <p className="mt-1 whitespace-pre-wrap">{detail.preview}</p>
              </div>
              {detail.download_url && (
                <div className="break-all">
                  <span className="text-muted-foreground">下载：</span>
                  {detail.download_url}
                </div>
              )}
              {detail.external_url && (
                <div className="break-all">
                  <span className="text-muted-foreground">外部链接：</span>
                  {detail.external_url}
                </div>
              )}
              {detail.admin_note && (
                <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3">
                  <span className="text-muted-foreground">整理备注：</span>
                  {detail.admin_note}
                </div>
              )}
              {detail.editor_note && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                  {detail.status === 'rework_requested' ? (
                    <>
                      <div className="font-medium text-amber-900 dark:text-amber-200">修改要求与整理备注</div>
                      <div className="mt-1 whitespace-pre-wrap text-xs leading-relaxed">
                        {detail.editor_note}
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="text-muted-foreground">整理备注：</span>
                      {detail.editor_note}
                    </>
                  )}
                </div>
              )}
              {/* 公开后物化出的目录条目：已公开对访客可见；暂存草稿则
                  处于发布前阶段，仅内容整理与作者本人可预览（对外 404） */}
              {detail.resource_id != null &&
                (detail.resource_publication_status === 'published' ? (
                  <div
                    className={`rounded-md border p-3 ${
                      detail.publish_at &&
                      new Date(detail.publish_at).getTime() > Date.now()
                        ? 'border-sky-500/30 bg-sky-500/5'
                        : 'border-emerald-500/30 bg-emerald-500/5'
                    }`}
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <ExternalLink className="h-4 w-4" />
                      <span className="font-medium">
                        {detail.publish_at &&
                        new Date(detail.publish_at).getTime() > Date.now()
                          ? '已排期'
                          : '已公开'}
                      </span>
                    </div>
                    {detail.publish_at &&
                    new Date(detail.publish_at).getTime() > Date.now() ? (
                      <p className="mb-2 text-xs text-muted-foreground">
                        通过审稿后已排期，将于 {formatDateTime(detail.publish_at)} 自动公开。
                        到点前目录页对访客不可见。
                      </p>
                    ) : (
                      <>
                        <p className="mb-2 text-xs text-muted-foreground">
                          这篇作品已经公开，登录后可读。
                        </p>
                        <Button size="sm" variant="outline" asChild>
                          <Link
                            to="/catalog/$resourceId"
                            params={{ resourceId: String(detail.resource_id) }}
                          >
                            查看作品页面
                          </Link>
                        </Button>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <ExternalLink className="h-4 w-4" />
                      <span className="font-medium">发布前预览</span>
                    </div>
                    <p className="mb-2 text-xs text-muted-foreground">
                      暂存为草稿，尚未公开：发布前只有内容整理和作者能看，公开后所有人可读。
                    </p>
                    <Button size="sm" variant="outline" asChild>
                      <Link
                        to="/catalog/$resourceId"
                        params={{ resourceId: String(detail.resource_id) }}
                      >
                        预览公开页面
                      </Link>
                    </Button>
                  </div>
                ))}
              {detail.status === 'accepted' &&
                detail.resource_id != null &&
                detail.resource_publication_status === 'published' &&
                !(
                  detail.publish_at &&
                  new Date(detail.publish_at).getTime() > Date.now()
                ) && (
                  <div className="rounded-md border border-primary/25 bg-primary/[0.04] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-medium">
                          <Coins className="h-4 w-4 text-primary" />
                          修订已发表
                        </div>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                          改标题、作者、摘要、标签或正文；保存后公开页立即更新，每次扣除{' '}
                          {revisionCost} 积分。
                        </p>
                      </div>
                      <Button size="sm" asChild>
                        <Link to="/submissions/revise" search={{ id: detail.id }}>
                          开始修订
                        </Link>
                      </Button>
                    </div>
                  </div>
                )}
              <div className="rounded-md border p-3">
                <div className="mb-2 flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  <span className="font-medium">作品文件</span>
                  {detail.has_original || detail.file_path ? (
                    <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      原件已存档
                    </Badge>
                  ) : (
                    <Badge variant="outline">未上传原件</Badge>
                  )}
                  {detail.has_online_manuscript || detail.markdown_path ? (
                    <Badge variant="secondary">在线稿可解析</Badge>
                  ) : null}
                </div>
                <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {detail.has_online_manuscript || detail.markdown_path ? (
                    <>
                      <button
                        type="button"
                        className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline"
                        onClick={() => void downloadSubmissionFile(detail.id, 'docx')}
                      >
                        <Download className="h-3.5 w-3.5" />
                        下载规范 Word
                      </button>
                      <button
                        type="button"
                        className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline"
                        onClick={() => void downloadSubmissionFile(detail.id, 'pdf')}
                      >
                        <Download className="h-3.5 w-3.5" />
                        下载排版 PDF
                      </button>
                    </>
                  ) : null}
                  {detail.has_original || detail.file_path ? (
                    <button
                      type="button"
                      className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline"
                      onClick={() => void downloadSubmissionFile(detail.id, 'original')}
                    >
                      <Download className="h-3.5 w-3.5" />
                      下载原件{detail.original_format ? `（.${detail.original_format}）` : ''}
                    </button>
                  ) : null}
                </div>
                <p className="mb-2 text-xs leading-5 text-muted-foreground">
                  {detail.has_online_manuscript || detail.markdown_path
                    ? '规范 Word 是核心底稿：在线阅读、Word 与 PDF 都从同一份文字生成；你上传的原件单独存档，不会被转换覆盖。'
                    : detail.has_original || detail.file_path
                      ? '这篇只保留了上传原件，暂时没有可解析的在线正文；可以先下载原件，或替换成可解析的 Word / Markdown。'
                      : '还没有上传作品文件。上传 Word 后会自动生成规范 Word、在线阅读与排版 PDF。'}
                </p>
                {missingOriginalVersion !== undefined && missingOriginalVersion > 1 && (
                  <p className="mb-2 text-sm text-muted-foreground">
                    {en ? `Attach the missing original to v${missingOriginalVersion}. Its submitted text and reviews will stay in place.`
                      : `v${missingOriginalVersion} 缺少原件。可在这里补传，已提交的正文和评审记录会保留。`}
                  </p>
                )}
                {(missingOriginalVersion || ['pending', 'major_revision', 'minor_revision', 'rework_requested'].includes(
                  detail.status,
                )) && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-primary hover:underline focus-within:ring-2">
                    <Upload className="h-4 w-4" />
                    {uploadMut.isPending ? (en ? 'Uploading…' : '上传中…')
                      : missingOriginalVersion === 1 ? (en ? 'Attach original (optional)' : '补传原文件（可选）')
                      : missingOriginalVersion ? (en ? 'Attach missing original' : '补传本版原件')
                      : detail.file_path ? '替换文件' : '上传作品'}
                    <input
                      type="file"
                      className="sr-only"
                      accept={acceptAttr}
                      disabled={uploadMut.isPending || resubmitMut.isPending}
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) {
                          if (f.size > maxUploadBytes) {
                            toast.error(
                              `文件 ${(f.size / 1024 / 1024).toFixed(1)} MB 超过 ${uploadMaxMb} MB 上限，请改用网盘或仓库链接`,
                            )
                          } else {
                            void onUploadFile(f)
                          }
                        }
                        e.target.value = ''
                      }}
                    />
                  </label>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  单文件 ≤ {uploadMaxMb} MB · 每日最多{' '}
                  {caps.data?.upload_daily_file_limit ?? 20} 次 /{' '}
                  {Math.round((caps.data?.upload_daily_bytes_limit ?? 250 * 1024 * 1024) / 1024 / 1024)} MB；
                  大文件请贴网盘或仓库链接。
                </p>
              </div>
              {analyticsQ.data ? (
                <div className="rounded-md border p-3">
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <span className="font-medium">阅读趋势</span>
                    <span className="text-xs text-muted-foreground">近 {analyticsQ.data.days} 天 · 聚合数据，不记录访客身份</span>
                    <span className="ml-auto text-sm">
                      阅读 <strong>{analyticsQ.data.total_views}</strong> · 下载{' '}
                      <strong>{analyticsQ.data.downloads}</strong>
                    </span>
                  </div>
                  <div className="mt-2 flex h-10 items-end gap-0.5">
                    {analyticsQ.data.daily.map((day) => {
                      const max = Math.max(1, ...analyticsQ.data!.daily.map((d) => d.views))
                      return (
                        <div
                          key={day.date}
                          className="min-w-0 flex-1 rounded-t bg-primary/50"
                          style={{ height: `${Math.max(2, (day.views / max) * 100)}%` }}
                          title={`${day.date}：${day.views} 次阅读`}
                        />
                      )
                    })}
                  </div>
                  {analyticsQ.data.sources.length > 0 ? (
                    <p className="mt-2 truncate text-xs text-muted-foreground">
                      来源：{analyticsQ.data.sources.slice(0, 4).map((r) => `${r.label} ${r.percent}%`).join(' · ')}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {analyticsQ.data.completion.rate != null
                      ? `完读率 ${analyticsQ.data.completion.rate}% · ${analyticsQ.data.completion.completed_reads}/${analyticsQ.data.completion.tracked_reads} 个阅读会话读到文末`
                      : '完读率暂无数据：还没有会话读到文末'}
                  </p>
                </div>
              ) : null}
              {/* 互评意见：作者可见 comments_to_author；刊出前不显示审稿人姓名，署名只在刊出后公开 */}
              {reportsQ.data && reportsQ.data.length > 0 && (
                <div className="rounded-md border p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <FileText className="h-4 w-4" />
                    <span className="font-medium">互评意见</span>
                    <span className="text-xs text-muted-foreground">
                      （默认匿名；主动署名只在文章刊出后公开）
                    </span>
                  </div>
                  <div className="space-y-2">
                    {reportsQ.data.map((r: ReviewReportResponse) => (
                      <div
                        key={r.id}
                        className="rounded bg-muted/50 p-2 text-sm"
                      >
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <Badge variant="outline">{`第 ${r.round ?? 1} 轮`}</Badge>
                          {r.is_anonymous === false ? (
                            <Badge variant="secondary">署名审稿人（刊出后公开）</Badge>
                          ) : (
                            <Badge variant="outline">匿名审稿人</Badge>
                          )}
                          {r.assignment_status === 'cancelled' ? (
                            <Badge variant="secondary">历史</Badge>
                          ) : null}
                          <span className="text-xs text-muted-foreground">
                            {formatDateTime(r.submitted_at)}
                          </span>
                        </div>
                        {r.comments_to_author ? (
                          <p className="whitespace-pre-wrap" data-i18n-skip>
                            {r.comments_to_author}
                          </p>
                        ) : (
                          <p className="text-xs italic text-muted-foreground">
                            互评成员未留下意见
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* 作者逐条回复互评：仅在有已完成意见且处于待修改/再审状态时开放 */}
              {reportsQ.data &&
                reportsQ.data.length > 0 &&
                ['under_review', 'major_revision', 'minor_revision', 'resubmitted', 'rework_requested'].includes(
                  detail.status,
                ) && (
                  <div className="rounded-md border border-primary/20 bg-primary/5 p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <FileText className="h-4 w-4" />
                      <span className="font-medium">回复互评</span>
                      <span className="text-xs text-muted-foreground">
                        逐条回应互评意见；保存后随文章公开，读者会在评审区看到
                      </span>
                    </div>
                    <Textarea
                      rows={6}
                      value={authorResponseDraft}
                      onChange={(e) => setAuthorResponseDraft(e.target.value.slice(0, 20000))}
                      placeholder="例如：
互评 1 意见 1：已在第 3 节补充两组材料（表 4）。
互评 1 意见 2：已把结论范围收窄，见第 4 页。
互评 2 意见 1：该处表述已改写，并补充两条出处。"
                    />
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {detail.author_response_at
                          ? `上次保存 ${formatDateTime(detail.author_response_at)}`
                          : '尚未保存'}
                      </span>
                      <Button
                        size="sm"
                        onClick={() => void onSaveAuthorResponse()}
                        disabled={saveResponseMut.isPending}
                      >
                        {saveResponseMut.isPending ? '保存中…' : '保存回复'}
                      </Button>
                    </div>
                  </div>
                )}
              {/* 版本历史：v1 = 初次提交，之后每次提交新版本一个版本 */}
              {versionsQ.data && versionsQ.data.length > 0 && (
                <div className="rounded-md border p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <History className="h-4 w-4" />
                    <span className="font-medium">版本历史</span>
                  </div>
                  <ol className="space-y-2">
                    {versionsQ.data.map((v) => (
                      <li key={v.id} className="flex gap-2 text-sm">
                        <Badge variant="outline" className="shrink-0">
                          v{v.version}
                        </Badge>
                        <div className="min-w-0">
                          <div className="text-xs text-muted-foreground">
                            {v.version === 1 ? '首次发布' : '更新版本'} ·{' '}
                            {formatDateTime(v.created_at)}
                            {v.file_path ? ' · 含作品文件' : ''}
                          </div>
                          {v.file_path && (
                            <button
                              type="button"
                              className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              onClick={() =>
                                void downloadSubmissionVersion(detail.id, v.version).catch(
                                  (err) => toast.error(extractError(err, '该版本原件不可下载')),
                                )
                              }
                            >
                              <Download className="h-3.5 w-3.5" />
                              下载该版本原件
                            </button>
                          )}
                          {v.version > 1 && (
                            <button
                              type="button"
                              className="ml-2 mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              onClick={() => setDiffVersion(v.version)}
                            >
                              <History className="h-3.5 w-3.5" />
                              对比上一版
                            </button>
                          )}
                          {v.note && (
                            <p className="mt-0.5 whitespace-pre-wrap text-sm">
                              修改说明：{v.note}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              <div className="text-xs text-muted-foreground">
                提交于 {formatDateTime(detail.submitted_at)}
                {detail.reviewed_at && (
                  <>
                    {' · 整理于 '}
                    {formatDateTime(detail.reviewed_at)}
                  </>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>


      {/* 更新版本 Dialog：可附「针对互评意见做了哪些修改」，随版本存档并通知内容整理 */}
      <Dialog
        open={resubmitOpen}
        onOpenChange={(o) => {
          if (!resubmitMut.isPending) setResubmitOpen(o)
        }}
      >
        <DialogContent mobileFullscreen className="max-h-[85dvh] overflow-y-auto max-sm:p-4 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {detail?.status === 'rework_requested' ? '重新提交修改稿' : '更新版本'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="revision-file">{en ? 'Revised manuscript' : '修改后的稿件'}</Label>
              <input
                ref={revisionFileInput} id="revision-file" type="file" accept={acceptAttr} disabled={resubmitMut.isPending}
                className="block w-full text-sm file:mr-3 file:rounded-md file:border file:px-3 file:py-2"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  setUseSavedManuscript(false)
                  if (file && file.size > maxUploadBytes) {
                    setRevisionFile(undefined)
                    setRevisionError(en ? `Choose a file up to ${uploadMaxMb} MB.` : `请选择不超过 ${uploadMaxMb} MB 的文件。`)
                    e.target.value = ''
                  } else {
                    setRevisionError('')
                    setRevisionFile(file)
                  }
                }}
              />
              {revisionFile ? (
                <button type="button" className="text-sm text-primary underline" disabled={resubmitMut.isPending}
                  onClick={() => {
                    if (revisionFileInput.current) revisionFileInput.current.value = ''
                    setRevisionFile(undefined)
                    setRevisionError('')
                  }}>
                  {en ? 'Remove selected file' : '移除所选文件'}
                </button>
              ) : (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={useSavedManuscript}
                    disabled={resubmitMut.isPending} onChange={(e) => {
                      setUseSavedManuscript(e.target.checked)
                      setRevisionError('')
                    }} />
                  {detail?.file_path
                    ? (en ? 'Submit the saved manuscript with the previously uploaded original' : '提交已保存的稿件，沿用已上传的原件')
                    : (en ? 'Submit the saved manuscript without an original attachment' : '提交已保存的稿件，本版不含原件')}
                </label>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="resubmit-note">
                {detail?.status === 'rework_requested' ? '修改说明（建议填写）' : '修改说明（可选）'}
              </Label>
              <Textarea
                id="resubmit-note"
                rows={4}
                maxLength={5000}
                disabled={resubmitMut.isPending}
                value={resubmitNote}
                onChange={(e) => setResubmitNote(e.target.value)}
                placeholder="例如：按互评意见补充了材料，重写了第 3 节。"
              />
            </div>
            {revisionError && <p role="alert" className="text-sm text-destructive">{revisionError}</p>}
            <div className="flex justify-end gap-2 border-t pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={resubmitMut.isPending}
                onClick={() => setResubmitOpen(false)}
              >
                取消
              </Button>
              <Button
                onClick={onResubmit}
                disabled={resubmitMut.isPending || uploadMut.isPending || (!revisionFile && !useSavedManuscript)}
                data-testid="confirm-resubmit"
              >
                {resubmitMut.isPending
                  ? '处理中…'
                  : detail?.status === 'rework_requested'
                    ? '确认重新提交'
                    : '确认更新版本'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={diffVersion !== null} onOpenChange={(o) => !o && setDiffVersion(null)}>
        <DialogContent mobileFullscreen className="max-h-[70dvh] overflow-y-auto max-sm:p-4 sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              版本对比 v{diffQ.data?.from_version ?? Math.max(1, (diffVersion ?? 1) - 1)} → v
              {diffVersion}
            </DialogTitle>
          </DialogHeader>
          {diffQ.isLoading ? (
            <p className="text-sm text-muted-foreground">正在读取两版快照…</p>
          ) : diffQ.isError ? (
            <p className="text-sm text-destructive">版本对比读取失败</p>
          ) : diffQ.data ? (
            <div className="space-y-4 text-sm">
              {diffQ.data.field_changes.length > 0 && (
                <div>
                  <div className="mb-1 font-medium">题录字段变化</div>
                  <div className="space-y-1">
                    {diffQ.data.field_changes.map((change) => (
                      <div key={change.field} className="rounded bg-muted/50 px-2 py-1 text-xs">
                        <span className="font-medium">{change.field}</span>：{' '}
                        <span className="text-muted-foreground line-through">
                          {String(change.before ?? '—').slice(0, 80)}
                        </span>{' '}
                        → {String(change.after ?? '—').slice(0, 80)}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <div className="mb-1 font-medium">正文差异</div>
                {diffQ.data.body_diff.length > 0 ? (
                  <pre className="max-h-[45dvh] overflow-auto rounded-md border bg-muted/40 p-3 text-xs leading-relaxed">
                    {diffQ.data.body_diff.map((line, index) => (
                      <div
                        key={`${index}-${line.slice(0, 12)}`}
                        className={
                          line.startsWith('+')
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : line.startsWith('-')
                              ? 'text-destructive'
                              : 'text-muted-foreground'
                        }
                      >
                        {line || ' '}
                      </div>
                    ))}
                  </pre>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    这一版没有可比对的正文快照（旧版本只保存题录；新版重投会开始保存 Markdown 正文）。
                  </p>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>主动撤稿</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              撤稿不会删除作品、版本或互评历史，只把流程停在「已撤稿」。
              撤回后不能再重新提交；如需重新投稿，请走新的发布流程。
            </p>
            <div className="space-y-2">
              <Label htmlFor="withdraw-reason">撤稿原因</Label>
              <Textarea
                id="withdraw-reason"
                rows={3}
                value={withdrawReason}
                onChange={(e) => setWithdrawReason(e.target.value.slice(0, 2000))}
                placeholder="例如：选题方向调整，准备重写后再投。"
              />
            </div>
            <div className="flex justify-end gap-2 border-t pt-3">
              <Button type="button" variant="outline" onClick={() => setWithdrawOpen(false)}>
                取消
              </Button>
              <Button
                variant="destructive"
                onClick={() => void onWithdraw()}
                disabled={withdrawMut.isPending || withdrawReason.trim().length < 4}
              >
                {withdrawMut.isPending ? '撤回中…' : '确认撤稿'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteId !== null}
        title="撤回作品"
        description="确定撤回这件作品吗？撤回后需要重新投稿。"
        confirmText="撤回"
        destructive
        onConfirm={onConfirmDelete}
        onOpenChange={(o) => !o && setDeleteId(null)}
      />
    </div>
  )
}
