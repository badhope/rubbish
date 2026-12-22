import { useEffect, useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileWarning,
  PenLine,
  RefreshCw,
  Rocket,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { requireEditorGuard } from '@/lib/route-guards'
import { useAuth } from '@/hooks/use-auth'
import {
  useApproveRelease,
  useCheckRelease,
  usePublishRelease,
  useRollbackRelease,
  useReleaseIssues,
  useReleaseManifests,
} from '@/hooks/api/use-modules'
import type { ReleaseCheck, ReleaseManifest } from '@/lib/types'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, Loading } from '@/components/common/state'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ReasonDialog } from '@/components/common/reason-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

interface IssuePlanSearch {
  volume?: string
  issue?: string
}

export const Route = createFileRoute('/editor/issue-plan')({
  validateSearch: (search: Record<string, unknown>): IssuePlanSearch => ({
    volume:
      typeof search.volume === 'string' && search.volume.length <= 50
        ? search.volume
        : undefined,
    issue:
      typeof search.issue === 'string' && search.issue.length <= 50 ? search.issue : undefined,
  }),
  beforeLoad: () => {
    requireEditorGuard()
  },
  component: IssuePlanPage,
})

const STATE_LABEL: Record<string, string> = {
  draft: '有草稿',
  live: '已上线',
  scheduled: '已排期',
  empty: '空合集',
}

const CHECK_LABEL: Record<string, string> = {
  issue_empty: '合集为空',
  resource_not_published: '资源未发布',
  metadata_title: '缺标题',
  metadata_abstract: '缺摘要',
  metadata_abstract_short: '摘要过短',
  metadata_authors: '缺作者',
  metadata_discipline: '缺话题',
  metadata_category: '缺内容类别',
  duplicate_title: '标题重复',
  duplicate_slug: 'slug 重复',
  file_pdf_too_small: 'PDF 过小',
  file_pdf_not_found: 'PDF 缺失',
  file_pdf_fallback_markdown: 'PDF 已清理，用 Markdown',
  file_source_missing: '没有正文源',
  file_markdown_source: '使用 Markdown 正文',
  file_markdown_missing: '无 Markdown 源',
  cover_missing: '默认封面',
  publish_scheduled: '资源已排期',
}

// datetime-local 要的是「本地墙钟时间」，直接 toISOString 会差 8 小时。
function localInputValue(target: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`
}

function quickTime(kind: 'tonight' | 'tomorrow'): string {
  const now = new Date()
  const target = new Date(now)
  if (kind === 'tonight') {
    target.setHours(20, 0, 0, 0)
    if (target <= now) target.setDate(target.getDate() + 1)
  } else {
    target.setDate(target.getDate() + 1)
    target.setHours(8, 0, 0, 0)
  }
  return localInputValue(target)
}

const LEVEL_STYLE: Record<ReleaseCheck['level'], string> = {
  error: 'border-destructive/30 bg-destructive/5 text-destructive',
  warning: 'border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-300',
  info: 'border-border bg-muted/40 text-muted-foreground',
}

function detailMessage(error: unknown): string {
  const response = (error as { response?: { data?: { detail?: unknown } } })?.response
  const detail = response?.data?.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object') {
    const value = detail as { message?: string; code?: string; errors?: number }
    return [value.message, value.code ? `(${value.code})` : '', value.errors ? `错误 ${value.errors} 项` : '']
      .filter(Boolean)
      .join(' ')
  }
  return '请求失败，请查看网络或后端日志。'
}

function StatusPill({ manifest }: { manifest: ReleaseManifest }) {
  const config = {
    ready: ['可通过', 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'],
    blocked: ['已阻塞', 'bg-destructive/10 text-destructive border-destructive/30'],
    scheduled: ['已排期', 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'],
    published: ['已发布', 'bg-emerald-600 text-white border-emerald-600'],
    superseded: ['已失效', 'bg-muted text-muted-foreground border-border'],
  } as const
  const [label, cls] = config[manifest.status]
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${cls}`}>{label}</span>
}

function IssuePlanPage() {
  const { isAdmin } = useAuth()
  const { volume: volumeParam, issue: issueParam } = Route.useSearch()
  const { data, isLoading, isError, refetch } = useReleaseIssues()
  const [volume, setVolume] = useState(volumeParam ?? '')
  const [issue, setIssue] = useState(issueParam ?? '')
  const [checked, setChecked] = useState<ReleaseManifest | null>(null)
  const [scheduleAt, setScheduleAt] = useState('')
  const [approvalNote, setApprovalNote] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [rollbackTarget, setRollbackTarget] = useState<ReleaseManifest | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)

  useEffect(() => {
    if (!volumeParam) return
    setVolume(volumeParam)
    setIssue(issueParam ?? '')
    setChecked(null)
    setNotice(null)
  }, [volumeParam, issueParam])

  const issues = useMemo(() => data?.items ?? [], [data])
  const volumes = useMemo(
    () => Array.from(new Set(issues.map((item) => item.volume)).values()).sort((a, b) => b.localeCompare(a)),
    [issues],
  )
  const selectedIssues = useMemo(
    () => issues.filter((item) => item.volume === volume),
    [issues, volume],
  )
  const selected = useMemo(
    () => selectedIssues.find((item) => item.issue === issue) ?? null,
    [selectedIssues, issue],
  )

  const history = useReleaseManifests(volume, issue, Boolean(volume && issue))
  const latest = checked ?? history.data?.items[0] ?? null
  const check = useCheckRelease()
  const publish = usePublishRelease()
  const approve = useApproveRelease()
  const rollback = useRollbackRelease()

  const chooseVolume = (next: string) => {
    setVolume(next)
    setIssue('')
    setChecked(null)
    setNotice(null)
  }
  const chooseIssue = (next: string) => {
    setIssue(next)
    setChecked(null)
    setNotice(null)
  }

  const runCheck = async () => {
    setNotice(null)
    try {
      const manifest = await check.mutateAsync({ volume, issue })
      setChecked(manifest)
      setNotice(manifest.status === 'ready' ? '门禁通过，可以发布。' : `门禁未通过：${manifest.error_count} 个错误。`)
    } catch (error) {
      setNotice(detailMessage(error))
    }
  }

  const doApprove = async () => {
    if (!latest) return
    setNotice(null)
    try {
      const manifest = await approve.mutateAsync({
        volume,
        issue,
        manifestId: latest.id,
        note: approvalNote.trim() || null,
      })
      setChecked(manifest)
      setApprovalNote('')
      setNotice('已批准。批准签名绑定本次内容哈希；内容再变，旧 Manifest 与批准一起失效。')
    } catch (error) {
      setNotice(detailMessage(error))
    }
  }

  const doRollback = async (reason: string) => {
    const target = rollbackTarget
    if (!target) return
    setRollbackTarget(null)
    setNotice(null)
    try {
      const manifest = await rollback.mutateAsync({
        volume,
        issue,
        manifestId: target.id,
        reason,
      })
      setChecked(manifest)
      setNotice(`已回滚到 Manifest #${target.id}，恢复 ${manifest.restored ?? 0} 篇的发布时间线。`)
    } catch (error) {
      setNotice(detailMessage(error))
    }
  }

  const doPublish = async () => {
    if (!latest) return
    setPublishOpen(false)
    setNotice(null)
    try {
      const manifest = await publish.mutateAsync({
        volume,
        issue,
        manifestId: latest.id,
        publishAt: scheduleAt ? new Date(scheduleAt).toISOString() : null,
      })
      setChecked(manifest)
      setNotice(manifest.status === 'scheduled' ? `已排期到 ${manifest.publish_at}。` : '已发布，公开页立即生效。')
    } catch (error) {
      setNotice(detailMessage(error))
    }
  }

  if (isLoading) return <Loading />
  if (isError) return <ErrorState message="发布门禁加载失败，可重试。" onRetry={() => void refetch()} />

  const checks = latest?.payload?.checks ?? []
  const resources = latest?.payload?.resources ?? []

  return (
    <div className="w-full max-w-6xl space-y-6">
      <PageHeader
        title="合集编排"
        description="检查本组合内容、文件哈希与草稿混入；内容整理批准后，才能发布或排期。"
        actions={
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            <RefreshCw className="mr-1 h-4 w-4" />
            刷新合集列表
          </Button>
        }
      />

      {!volume ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">选择要发布的合集</CardTitle>
          </CardHeader>
          <CardContent>
            {issues.length === 0 ? (
              <EmptyState title="还没有可发布的合集" description="先到合集管理建立合集并导入作品。" />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {volumes.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => chooseVolume(item)}
                    className="rounded-lg border bg-card p-4 text-left transition-shadow hover:shadow-md"
                  >
                    <p className="text-sm font-medium">Vol. {item}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {issues.filter((i) => i.volume === item).length} 组 ·{' '}
                      {issues.filter((i) => i.volume === item).reduce((sum, i) => sum + i.total, 0)} 篇
                    </p>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end">
              <div className="w-full sm:w-40">
                <label className="mb-1 block text-xs font-medium text-muted-foreground">合集分组</label>
                <select
                  value={volume}
                  onChange={(event) => chooseVolume(event.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  {volumes.map((item) => (
                    <option key={item} value={item}>
                      Vol. {item}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-full sm:w-40">
                <label className="mb-1 block text-xs font-medium text-muted-foreground">合集</label>
                <select
                  value={issue}
                  onChange={(event) => chooseIssue(event.target.value)}
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">选择合集</option>
                  {selectedIssues.map((item) => (
                    <option key={item.issue} value={item.issue}>
                      Issue {item.issue} · {STATE_LABEL[item.state]} · {item.total} 篇
                    </option>
                  ))}
                </select>
              </div>
              {selected ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline">{selected.total} 篇</Badge>
                  <Badge variant="outline">{selected.published} 已上线</Badge>
                  {selected.scheduled > 0 ? <Badge variant="outline">{selected.scheduled} 已排期</Badge> : null}
                  {selected.draft > 0 ? <Badge variant="destructive">{selected.draft} 草稿</Badge> : null}
                </div>
              ) : null}
              <div className="sm:ml-auto">
                <Button onClick={() => void runCheck()} disabled={!issue || check.isPending}>
                  <ShieldCheck className="mr-1.5 h-4 w-4" />
                  {check.isPending ? '检查中…' : '运行发布门禁'}
                </Button>
              </div>
            </CardContent>
          </Card>

          {notice ? (
            <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">{notice}</div>
          ) : null}

          {!issue ? (
            <EmptyState title="选择一个合集" description="先运行门禁，再发布或排期。" />
          ) : !latest ? (
            <EmptyState
              title="这一组还没有 Manifest"
              description="点击「运行发布门禁」生成第一份不可变发布快照。"
              action={
                <Button variant="outline" size="sm" onClick={() => void runCheck()}>
                  <ShieldCheck className="mr-1 h-4 w-4" />
                  立即检查
                </Button>
              }
            />
          ) : (
            <>
              <Card>
                <CardHeader className="flex flex-row items-start justify-between gap-4 pb-2">
                  <div>
                    <CardTitle className="text-base">
                      Vol. {latest.volume} · Issue {latest.issue}
                    </CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Manifest #{latest.id} · {latest.payload.gate_version} · 哈希 {latest.content_hash.slice(0, 12)}… · {latest.resource_count} 篇
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill manifest={latest} />
                    {latest.error_count > 0 ? (
                      <Badge variant="destructive">{latest.error_count} 错误</Badge>
                    ) : (
                      <Badge className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" variant="outline">
                        {latest.warning_count} 警告
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {latest.error_count > 0 ? (
                    <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-medium">门禁未通过，发布按钮已锁。</p>
                        <p className="mt-1 text-destructive/80">先处理下面所有 error 项，再重新运行检查。修改后旧 Manifest 会自动失效。</p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-medium">门禁通过。</p>
                        <p className="mt-1 text-emerald-800/80 dark:text-emerald-300/80">发布前会再次核对内容哈希；如果这期间有人改了标题或文件，发布会拒绝并提示重新检查。</p>
                      </div>
                    </div>
                  )}

                  <div className="rounded-lg border bg-muted/20 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="flex items-center gap-2 text-sm font-medium">
                          <PenLine className="h-4 w-4" /> 内容整理批准
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          门禁通过只是“可交付”，批准才是“我确认这一组可以发”。批准签名绑定 Manifest #{latest.id} 与内容哈希。
                        </p>
                      </div>
                      {latest.approved_at ? (
                        <Badge variant="outline" className="border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                          已批准 · {new Date(latest.approved_at).toLocaleString()}
                        </Badge>
                      ) : (
                        <Badge variant="outline">待批准</Badge>
                      )}
                    </div>
                    {latest.approved_at ? (
                      <div className="mt-3 space-y-1 text-xs text-muted-foreground">
                        <p>批准人：{latest.approved_by_name ?? latest.approved_by ?? '—'}</p>
                        <p>签名：<code>{latest.approval_signature?.slice(0, 20)}…</code></p>
                        {latest.approval_note ? <p>备注：{latest.approval_note}</p> : null}
                      </div>
                    ) : !isAdmin ? (
                      <p className="mt-3 text-xs text-muted-foreground">这份 Manifest 尚未批准；批准由内容整理执行。</p>
                    ) : (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="w-full sm:max-w-md">
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">批准备注（可选）</label>
                          <Input
                            value={approvalNote}
                            onChange={(event) => setApprovalNote(event.target.value)}
                            placeholder="例如：已核对目录与本组合内容"
                            maxLength={500}
                          />
                        </div>
                        <Button
                          onClick={() => void doApprove()}
                          disabled={latest.status !== 'ready' || approve.isPending}
                        >
                          <PenLine className="mr-1.5 h-4 w-4" />
                          {approve.isPending ? '签署中…' : '批准这份 Manifest'}
                        </Button>
                      </div>
                    )}
                  </div>

                  {isAdmin ? (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="w-full sm:w-64">
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">排期时间（留空即立即发布）</label>
                      <Input
                        type="datetime-local"
                        value={scheduleAt}
                        onChange={(event) => setScheduleAt(event.target.value)}
                      />
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <button
                          type="button"
                          className="rounded border px-1.5 py-0.5 hover:bg-muted"
                          onClick={() => setScheduleAt(quickTime('tonight'))}
                        >
                          今晚 20:00
                        </button>
                        <button
                          type="button"
                          className="rounded border px-1.5 py-0.5 hover:bg-muted"
                          onClick={() => setScheduleAt(quickTime('tomorrow'))}
                        >
                          明早 08:00
                        </button>
                        <span>
                          本地时区 {Intl.DateTimeFormat().resolvedOptions().timeZone}
                        </span>
                      </div>
                    </div>
                    <Button
                      onClick={() => setPublishOpen(true)}
                      disabled={latest.status !== 'ready' || !latest.approved_at || publish.isPending}
                    >
                      {scheduleAt ? <Clock3 className="mr-1.5 h-4 w-4" /> : <Rocket className="mr-1.5 h-4 w-4" />}
                      {publish.isPending ? '发布中…' : scheduleAt ? '排期发布' : '立即发布'}
                    </Button>
                    <p className="text-xs text-muted-foreground sm:pb-2">
                      只对 <code>published</code> 资源写入 publish_at，不动草稿。未批准的 Manifest 不能发布。
                    </p>
                  </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">发布与排期由内容整理执行；其他成员可在此核对门禁与 Manifest 历史。</p>
                  )}
                </CardContent>
              </Card>

              <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">检查项</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {checks.length === 0 ? (
                      <p className="text-sm text-muted-foreground">没有检查项。</p>
                    ) : (
                      checks.map((item, index) => {
                        const content = (
                          <>
                            <div className="flex items-center gap-2 font-medium">
                              {item.level === 'error' ? <FileWarning className="h-3.5 w-3.5" /> : null}
                              {item.level === 'warning' ? <AlertTriangle className="h-3.5 w-3.5" /> : null}
                              {item.level === 'info' ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
                              <span>{CHECK_LABEL[item.code] ?? item.code}</span>
                              {item.resource_id ? <span className="opacity-70">#{item.resource_id}</span> : null}
                              {item.resource_id ? (
                                <span className="ml-auto opacity-70">去处理 →</span>
                              ) : null}
                            </div>
                            <p className="mt-1 opacity-90">{item.message}</p>
                          </>
                        )
                        return item.resource_id ? (
                          <a
                            key={`${item.code}-${item.resource_id}-${index}`}
                            href={`/catalog/${item.resource_id}`}
                            className={`block rounded-lg border px-3 py-2 text-xs transition-opacity hover:opacity-80 ${LEVEL_STYLE[item.level]}`}
                          >
                            {content}
                          </a>
                        ) : (
                          <div
                            key={`${item.code}-issue-${index}`}
                            className={`rounded-lg border px-3 py-2 text-xs ${LEVEL_STYLE[item.level]}`}
                          >
                            {content}
                          </div>
                        )
                      })
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">资源与文件</CardTitle>
                  </CardHeader>
                  <CardContent className="max-h-[520px] overflow-auto p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>#</TableHead>
                          <TableHead>标题</TableHead>
                          <TableHead>PDF</TableHead>
                          <TableHead>状态</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {resources.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell className="text-xs text-muted-foreground">{item.id}</TableCell>
                            <TableCell className="max-w-56">
                              <p className="truncate text-xs font-medium">{item.title}</p>
                              <p className="truncate text-[11px] text-muted-foreground">{item.slug ?? '—'}</p>
                            </TableCell>
                            <TableCell>
                              {item.pdf.exists ? (
                                <Badge variant="outline" className="border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                                  {(item.pdf.size / 1024).toFixed(0)}K
                                </Badge>
                              ) : item.markdown.exists ? (
                                <Badge variant="outline" className="border-sky-500/30 text-sky-700 dark:text-sky-300">
                                  MD
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-muted-foreground">
                                  无源
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-xs">{item.publication_status}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>

              {history.data?.items?.length ? (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Manifest 历史</CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>#</TableHead>
                          <TableHead>状态</TableHead>
                          <TableHead>资源</TableHead>
                          <TableHead>错误</TableHead>
                          <TableHead>批准</TableHead>
                          <TableHead>发布 / 排期</TableHead>
                          <TableHead>检查时间</TableHead>
                          <TableHead className="text-right">操作</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {history.data.items.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell className="text-xs">{item.id}</TableCell>
                            <TableCell className="text-xs">{item.status}</TableCell>
                            <TableCell className="text-xs">{item.resource_count}</TableCell>
                            <TableCell className="text-xs">{item.error_count}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {item.approved_at ? new Date(item.approved_at).toLocaleString() : '未批准'}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {item.scheduled_for
                                ? `排期 ${new Date(item.scheduled_for).toLocaleString()}`
                                : item.published_at
                                  ? `发布 ${new Date(item.published_at).toLocaleString()}`
                                  : '—'}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {item.created_at ? new Date(item.created_at).toLocaleString() : '—'}
                            </TableCell>
                            <TableCell className="text-right">
                              {item.status === 'published' && isAdmin ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setRollbackTarget(item)}
                                  disabled={rollback.isPending}
                                >
                                  <RotateCcw className="mr-1 h-3.5 w-3.5" />
                                  回滚到这份
                                </Button>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              ) : null}
            </>
          )}
        </>
      )}

      <ConfirmDialog
        open={publishOpen}
        title={scheduleAt ? '确认排期发布？' : '确认立即发布？'}
        description={
          scheduleAt
            ? `合集 ${volume} / ${issue} 会在 ${new Date(scheduleAt).toLocaleString('zh-CN', { hour12: false })} 自动发布，届时公开页生效。`
            : `合集 ${volume} / ${issue} 会立即发布，公开页马上生效。发布前仍会再次核对内容哈希。`
        }
        confirmText={scheduleAt ? '排期发布' : '立即发布'}
        onConfirm={() => void doPublish()}
        onOpenChange={setPublishOpen}
      />

      <ReasonDialog
        open={rollbackTarget !== null}
        title="回滚发布时间线"
        description={
          rollbackTarget
            ? `将恢复到 Manifest #${rollbackTarget.id} 当时的发布时间线；内容与当前公开页可能不同。`
            : undefined
        }
        label="回滚原因"
        placeholder="例如：发现目录页配置错误，恢复到上一版"
        defaultValue="恢复上一版发布时间线"
        minLength={3}
        confirmText="确认回滚"
        pending={rollback.isPending}
        onConfirm={(reason) => void doRollback(reason)}
        onOpenChange={(open) => !open && setRollbackTarget(null)}
      />
    </div>
  )
}
