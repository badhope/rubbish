import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, ShieldAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { extractError } from '@/lib/utils'
import { preflightFailureSummary, useAdminPreflight } from '@/hooks/use-admin-preflight'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, Loading } from '@/components/common/state'
import { PreflightResults } from '@/components/admin/preflight-results'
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
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'



type ReportStatus = 'open' | 'resolved' | 'rejected'
type ReportAction = 'dismiss' | 'remove_content' | 'suspend_author'

interface ForumReportRow {
  id: number
  source?: 'forum' | 'content'
  target_id?: number | null
  topic_id: number | null
  reply_id: number | null
  reason: string
  status: ReportStatus
  created_at: string
  resolved_at: string | null
  target_type: 'topic' | 'reply' | 'comment' | 'submission' | null
  target_excerpt: string | null
  target_author: { id: number; username: string; display_name?: string | null } | null
  reporter: { id: number; username: string; display_name?: string | null } | null
}

const TABS: { value: ReportStatus; label: string }[] = [
  { value: 'open', label: '待处理' },
  { value: 'resolved', label: '已处理' },
  { value: 'rejected', label: '已驳回' },
]

const ACTION_LABEL: Record<ReportAction, string> = {
  dismiss: '驳回举报',
  remove_content: '移除内容',
  suspend_author: '移除内容并停用作者',
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false })
}

export default function AdminReportsPage() {
  const qc = useQueryClient()
  const preflight = useAdminPreflight()
  const quickPreflight = useAdminPreflight()
  const [tab, setTab] = useState<ReportStatus>('open')
  const [target, setTarget] = useState<{ row: ForumReportRow; action: ReportAction } | null>(null)
  const [note, setNote] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [batchOpen, setBatchOpen] = useState(false)

  const listQ = useQuery({
    queryKey: ['forum', 'reports', tab],
    queryFn: async () =>
      (
        await api.get('/forum/reports', {
          params: { status_filter: tab },
        })
      ).data as ForumReportRow[],
  })

  const handleMut = useMutation({
    mutationFn: async ({ id, source, ...decision }: {
      id: number
      source?: 'forum' | 'content'
      action: ReportAction
      note?: string
    }) =>
      (
        await api.patch(
          source === 'content' ? `/forum/content-reports/${id}` : `/forum/reports/${id}`,
          decision,
        )
      ).data,
    onSuccess: () => {
      toast.success('举报已处理')
      setTarget(null)
      setNote('')
      void qc.invalidateQueries({ queryKey: ['forum'] })
    },
    onError: (err) => toast.error(extractError(err, '处理失败')),
  })

  const rows = listQ.data ?? []
  const rowKey = (row: ForumReportRow) => `${row.source ?? 'forum'}-${row.id}`
  const selectableRows = rows.filter((row) => row.status === 'open')
  const allSelected =
    selectableRows.length > 0 && selectableRows.every((row) => selected.includes(rowKey(row)))
  const toggleSelected = (key: string, checked: boolean) => {
    setSelected((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key),
    )
  }
  const batchMut = useMutation({
    mutationFn: async () => {
      const forumIds: number[] = []
      const contentIds: number[] = []
      for (const key of selected) {
        const [source, id] = key.split('-')
        const numericId = Number(id)
        if (source === 'content') contentIds.push(numericId)
        else forumIds.push(numericId)
      }
      return (
        await api.post('/forum/reports/batch-dismiss', {
          forum_ids: forumIds,
          content_ids: contentIds,
          note: '批量驳回：重复或经复核不成立',
        })
      ).data as {
        dismissed: number
        skipped: number[]
        content_dismissed: number
        content_skipped: number[]
      }
    },
    onSuccess: (result) => {
      toast.success(`已驳回 ${result.dismissed + result.content_dismissed} 条举报`)
      setSelected([])
      setBatchOpen(false)
      void qc.invalidateQueries({ queryKey: ['forum'] })
    },
    onError: (err) => toast.error(extractError(err, '批量处理失败')),
  })

  return (
    <div>
      <PageHeader
        title="举报处置"
        description="统一查看主题帖、楼层互动、评论与作品举报；移除内容走软删除或下架，停用作者会立即让登录态失效。所有动作写入审计日志。"
      />

      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as ReportStatus)
          setSelected([])
        }}
        className="mb-4"
      >
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {tab === 'open' && selectableRows.length > 1 ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border bg-muted/25 px-3 py-2 text-xs">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--primary)]"
              checked={allSelected}
              onChange={(e) => setSelected(e.target.checked ? selectableRows.map(rowKey) : [])}
            />
            全选本页举报
          </label>
          <span className="text-muted-foreground">已选 {selected.length} 条</span>
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            disabled={selected.length === 0 || batchMut.isPending}
            onClick={() => setBatchOpen(true)}
          >
            批量驳回
          </Button>
        </div>
      ) : null}

      {listQ.isLoading ? (
        <Loading />
      ) : listQ.isError ? (
        <ErrorState message="举报加载失败，可重试。" onRetry={() => listQ.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={tab === 'open' ? '没有待处理举报' : '这一栏还是空的'}
          description={tab === 'open' ? '社区安静是好事；有举报时会出现在这里。' : '处理过的举报会归档到这里。'}
        />
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <Card key={`${row.source ?? 'forum'}-${row.id}`}>
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {row.status === 'open' ? (
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[var(--primary)]"
                        checked={selected.includes(rowKey(row))}
                        onChange={(e) => toggleSelected(rowKey(row), e.target.checked)}
                      />
                      选择
                    </label>
                  ) : null}
                  <Badge variant={row.status === 'open' ? 'destructive' : 'outline'}>
                    {TABS.find((t) => t.value === row.status)?.label ?? row.status}
                  </Badge>
                  <Badge variant="secondary">
                    {row.target_type === 'reply'
                      ? '楼层互动'
                      : row.target_type === 'comment'
                        ? '评论'
                        : row.target_type === 'submission'
                          ? '其他内容'
                          : '主题帖'}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    举报人：{row.reporter?.display_name || row.reporter?.username || '已注销'}
                  </span>
                  <span className="text-xs text-muted-foreground">{fmtTime(row.created_at)}</span>
                </div>
                <p className="text-sm">
                  <span className="text-muted-foreground">原因：</span>
                  {row.reason || '未填写'}
                </p>
                <blockquote className="rounded-lg border-l-2 border-primary/30 bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  {row.target_excerpt || '目标内容已不可读'}
                </blockquote>
                <p className="text-xs text-muted-foreground">
                  内容作者：{row.target_author?.display_name || row.target_author?.username || '未知'}
                  {row.resolved_at ? ` · 处理于 ${fmtTime(row.resolved_at)}` : ''}
                </p>
                {row.status === 'open' ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const check = await quickPreflight.run('report_disposition', {
                          id: row.id,
                          source: row.source ?? 'forum',
                          action: 'dismiss',
                          note: '',
                        })
                        if (!check) {
                          toast.error(quickPreflight.error || '检查没有完成，可再试一次。')
                          return
                        }
                        if (check.status === 'fail') {
                          toast.info(preflightFailureSummary(check))
                          return
                        }
                        handleMut.mutate({ id: row.id, source: row.source, action: 'dismiss' })
                      }}
                      disabled={handleMut.isPending}
                    >
                      <Check className="h-3.5 w-3.5" />
                      驳回
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        preflight.reset()
                        setTarget({ row, action: 'remove_content' })
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      移除内容
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        preflight.reset()
                        setTarget({ row, action: 'suspend_author' })
                      }}
                    >
                      <Ban className="h-3.5 w-3.5" />
                      停用作者
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={Boolean(target)} onOpenChange={(v) => !v && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4" />
              {target ? ACTION_LABEL[target.action] : ''}
            </DialogTitle>
            <DialogDescription>
              {target?.action === 'suspend_author'
                ? '会下架被举报内容，并停用作者账号（现有登录态立即失效）。请确认举报属实。'
                : '会下架被举报内容；主题帖与楼层互动软删，评论转为拒绝。'}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="处理备注（写入审计日志，可选）"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
          />
          {preflight.error ? <p className="text-sm text-destructive">{preflight.error}</p> : null}
          <PreflightResults result={preflight.result} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>
              取消
            </Button>
            <Button
              variant={target?.action === 'suspend_author' ? 'destructive' : 'default'}
              onClick={async () => {
                if (!target) return
                const check = await preflight.run('report_disposition', {
                  id: target.row.id,
                  source: target.row.source ?? 'forum',
                  action: target.action,
                  note: note.trim(),
                })
                if (!check || check.status === 'fail') return
                handleMut.mutate({
                  id: target.row.id,
                  source: target.row.source,
                  action: target.action,
                  note: note.trim() || undefined,
                })
              }}
              disabled={handleMut.isPending}
            >
              {handleMut.isPending ? '处理中…' : '确认'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={batchOpen} onOpenChange={setBatchOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>批量驳回 {selected.length} 条举报</DialogTitle>
            <DialogDescription>
              只把举报标记为「不成立」，不会删除帖子、楼层、评论或作品，也不会停用作者。每条仍会单独写审计日志，并给举报人发结果通知。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchOpen(false)}>
              取消
            </Button>
            <Button disabled={batchMut.isPending} onClick={() => batchMut.mutate()}>
              {batchMut.isPending ? '处理中…' : `确认驳回 ${selected.length} 条`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
