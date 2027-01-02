import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { extractError, formatDateTime } from '@/lib/utils'
import { dateTimeLocalToIso, isoToDateTimeLocal } from '@/lib/datetime-local'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, Loading } from '@/components/common/state'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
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
import { Textarea } from '@/components/ui/textarea'
import { PreflightResults } from '@/components/admin/preflight-results'
import type { AdminPreflightResponse } from '@/lib/types'



interface Announcement {
  id: number
  slug: string
  title: string
  body: string
  level: string
  is_active: boolean
  starts_at: string
  ends_at: string | null
}

interface AnnouncementForm {
  slug: string
  title: string
  body: string
  level: string
  is_active: boolean
  ends_at: string
}

const EMPTY: AnnouncementForm = {
  slug: '',
  title: '',
  body: '',
  level: 'info',
  is_active: true,
  ends_at: '',
}

const LEVEL_LABELS: Record<string, string> = {
  info: '常规',
  success: '喜讯',
  warning: '提醒',
  critical: '重要',
}

/**
 * 公告管理（管理员）。
 *
 * 此前公告只能改数据库——内容整理想发一条「本组合已公开」的提示都得找人
 * 改 SQL。公告是内容整理对外的第一句话，必须由内容整理自己掌握。
 */
export default function AnnouncementsAdminPage() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<Announcement | null>(null)
  const [form, setForm] = useState<AnnouncementForm>(EMPTY)
  const [open, setOpen] = useState(false)
  const [checks, setChecks] = useState<AdminPreflightResponse | null>(null)
  const [checking, setChecking] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null)

  const listQ = useQuery<Announcement[]>({
    queryKey: ['admin', 'announcements'],
    queryFn: async () => (await api.get<Announcement[]>('/announcements')).data,
  })

  const saveMut = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      if (editing) {
        return (await api.patch(`/announcements/${editing.id}`, payload)).data
      }
      return (await api.post('/announcements', payload)).data
    },
    onSuccess: () => {
      toast.success(editing ? '公告已更新' : '公告已发布')
      void qc.invalidateQueries({ queryKey: ['admin', 'announcements'] })
      void qc.invalidateQueries({ queryKey: ['announcements'] })
      setOpen(false)
      setEditing(null)
      setForm(EMPTY)
    },
    onError: (err) => toast.error(extractError(err, '保存失败')),
  })

  const deleteMut = useMutation({
    mutationFn: async (id: number) => (await api.delete(`/announcements/${id}`)).data,
    onSuccess: () => {
      toast.success('公告已删除')
      void qc.invalidateQueries({ queryKey: ['admin', 'announcements'] })
      setDeleteTarget(null)
    },
    onError: (err) => toast.error(extractError(err, '删除失败')),
  })

  const openCreate = () => {
    setEditing(null)
    setForm(EMPTY)
    setChecks(null)
    setOpen(true)
  }

  const openEdit = (a: Announcement) => {
    setEditing(a)
    setForm({
      slug: a.slug,
      title: a.title,
      body: a.body,
      level: a.level,
      is_active: a.is_active,
      ends_at: isoToDateTimeLocal(a.ends_at),
    })
    setChecks(null)
    setOpen(true)
  }

  const buildPayload = (): Record<string, unknown> => ({
    announcement_id: editing?.id ?? null,
    slug: form.slug.trim(),
    title: form.title.trim(),
    body: form.body.trim(),
    level: form.level,
    is_active: form.is_active,
    ends_at: dateTimeLocalToIso(form.ends_at),
  })

  const runPreflight = async (payload: Record<string, unknown>) => {
    setChecking(true)
    try {
      const response = await api.post<AdminPreflightResponse>('/announcements/preflight', payload)
      setChecks(response.data)
      return response.data
    } catch (err) {
      toast.error(extractError(err, '保存前检查没有跑起来'))
      return null
    } finally {
      setChecking(false)
    }
  }

  const onSubmit = async () => {
    const result = await runPreflight(buildPayload())
    if (!result || result.status === 'fail') {
      return
    }
    const { announcement_id, ...payload } = buildPayload()
    void announcement_id
    saveMut.mutate(payload)
  }

  const announcements = listQ.data
    ? [...listQ.data].sort(
        (a, b) => Number(b.is_active) - Number(a.is_active) || b.id - a.id,
      )
    : []

  return (
    <div className="space-y-4">
      <PageHeader
        title="公告管理"
        description="想让大家第一眼看到的事，写在这里。登录用户首次进入弹一次，到点自动下线。"
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            新建公告
          </Button>
        }
      />

      {listQ.isLoading ? (
        <Loading />
      ) : listQ.isError ? (
        <ErrorState message="公告加载失败，可重试。" onRetry={() => listQ.refetch()} />
      ) : !announcements.length ? (
        <EmptyState
          title="还没有公告"
          description="写一条放在门楣上。登录用户第一次进来，会看到它。"
          action={
            <Button onClick={openCreate} size="sm">
              新建公告
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {announcements.map((a) => (
            <Card key={a.id}>
              <CardContent className="flex items-start gap-3 py-4">
                <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{a.title}</p>
                    <Badge variant={a.is_active ? 'default' : 'secondary'}>
                      {a.is_active ? '启用' : '停用'}
                    </Badge>
                    <Badge variant="outline">{LEVEL_LABELS[a.level] ?? a.level}</Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{a.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatDateTime(a.starts_at)}
                    {a.ends_at ? ` → ${formatDateTime(a.ends_at)}` : '（长期）'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`编辑公告：${a.title}`}
                    title="编辑公告"
                    onClick={() => openEdit(a)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setDeleteTarget(a)}
                    className="text-destructive"
                    aria-label={`删除公告：${a.title}`}
                    title="删除公告"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setChecks(null) }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑公告' : '新建公告'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="slug">标识（小写字母/数字/横线）</Label>
                <Input
                  id="slug"
                  value={form.slug}
                  onChange={(e) => setForm((p) => ({ ...p, slug: e.target.value }))}
                  placeholder="issue-4-live"
                  disabled={!!editing}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="level">级别</Label>
                <Select
                  value={form.level}
                  onValueChange={(v) => setForm((p) => ({ ...p, level: v }))}
                >
                  <SelectTrigger id="level">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(LEVEL_LABELS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="title">标题</Label>
              <Input
                id="title"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                maxLength={200}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="body">正文</Label>
              <Textarea
                id="body"
                value={form.body}
                onChange={(e) => setForm((p) => ({ ...p, body: e.target.value }))}
                rows={7}
                maxLength={20000}
                placeholder="支持换行。读者首次访问时会在弹窗中看到全文。"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ends">结束时间（留空 = 长期）</Label>
                <Input
                  id="ends"
                  type="datetime-local"
                  value={form.ends_at}
                  onChange={(e) => setForm((p) => ({ ...p, ends_at: e.target.value }))}
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                    className="h-4 w-4"
                  />
                  立即启用
                </label>
              </div>
            </div>
          </div>
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium">保存前检查</p>
                <p className="mt-0.5 text-xs text-muted-foreground">只检查，不写库。硬冲突会拦住保存。</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void runPreflight(buildPayload())}
                disabled={checking}
              >
                {checking ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                先检查
              </Button>
            </div>
            <PreflightResults result={checks} />
            {!checks ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                还没有跑过。点保存时也会先检查；有问题会在这里说明。
              </p>
            ) : null}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              onClick={() => void onSubmit()}
              disabled={saveMut.isPending || checking || !form.slug.trim() || !form.title.trim() || !form.body.trim()}
            >
              {saveMut.isPending ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        title="删除公告"
        description={`确定删除「${deleteTarget?.title ?? ''}」？此操作不可撤销。`}
        confirmText="删除"
        destructive
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      />
    </div>
  )
}
