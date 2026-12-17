import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpDown, ExternalLink, Pencil, Plus, Power, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { TOOLBOX_CATEGORY_LABELS } from '@/lib/toolbox-category'
import { extractError } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, Loading } from '@/components/common/state'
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

interface AdminItem {
  id: number
  slug: string
  name: string
  url: string
  category: string
  summary: string
  caveat: string
  tags: string | null
  sort_order: number
  is_active: boolean
  used_count?: number
}

interface ItemForm {
  id?: number
  slug: string
  name: string
  url: string
  category: string
  summary: string
  caveat: string
  tags: string
  sort_order: string
  is_active: boolean
}

const CATEGORIES = Object.entries(TOOLBOX_CATEGORY_LABELS).map(([key, label]) => ({
  key,
  label,
}))

const EMPTY_FORM: ItemForm = {
  slug: '',
  name: '',
  url: 'https://',
  category: 'tool',
  summary: '',
  caveat: '',
  tags: '',
  sort_order: '0',
  is_active: true,
}

export default function AdminToolboxPage() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<ItemForm | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AdminItem | null>(null)

  const listQ = useQuery({
    queryKey: ['toolbox', 'admin', 'items'],
    queryFn: async () => (await api.get('/toolbox/admin/items')).data.data as AdminItem[],
  })

  const rows = useMemo(() => listQ.data ?? [], [listQ.data])

  const saveMut = useMutation({
    mutationFn: async (form: ItemForm) => {
      const payload = {
        slug: form.slug.trim(),
        name: form.name.trim(),
        url: form.url.trim(),
        category: form.category,
        summary: form.summary.trim(),
        caveat: form.caveat.trim(),
        tags: form.tags.trim() || null,
        sort_order: Number(form.sort_order) || 0,
        is_active: form.is_active,
      }
      if (form.id) return (await api.patch(`/toolbox/admin/items/${form.id}`, payload)).data
      return (await api.post('/toolbox/admin/items', payload)).data
    },
    onSuccess: () => {
      toast.success('条目已保存')
      setEditing(null)
      void qc.invalidateQueries({ queryKey: ['toolbox'] })
    },
    onError: (err) => toast.error(extractError(err, '保存失败')),
  })

  const toggleMut = useMutation({
    mutationFn: async (item: AdminItem) =>
      (await api.patch(`/toolbox/admin/items/${item.id}`, { is_active: !item.is_active })).data,
    onSuccess: () => {
      toast.success('状态已切换')
      void qc.invalidateQueries({ queryKey: ['toolbox'] })
    },
    onError: (err) => toast.error(extractError(err, '没能切换状态，可再试一次')),
  })

  const deleteMut = useMutation({
    mutationFn: async (item: AdminItem) => api.delete(`/toolbox/admin/items/${item.id}`),
    onSuccess: () => {
      toast.success('条目已删除')
      setDeleteTarget(null)
      void qc.invalidateQueries({ queryKey: ['toolbox'] })
    },
    onError: (err) => toast.error(extractError(err, '删除失败')),
  })

  return (
    <div>
      <PageHeader
        title="工具库"
        description="站点自己认账的推荐清单，读者在 /toolbox 页看到的就是这里。代价必填——引流条目先在这里写清它替谁省了什么、哪里会卡住。改完即时生效，不用发版。"
        actions={
          <Button onClick={() => setEditing({ ...EMPTY_FORM })}>
            <Plus className="h-4 w-4" />
            新增条目
          </Button>
        }
      />

      {listQ.isLoading ? (
        <Loading />
      ) : listQ.isError ? (
        <ErrorState message="条目加载失败，可重试。" onRetry={() => listQ.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="还没有条目" description="先加一条试水的，代价那一栏别空着。" />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="hidden grid-cols-[1fr_110px_80px_100px] gap-2 border-b px-4 py-2 text-xs font-medium text-muted-foreground sm:grid">
              <span>条目</span>
              <span>分类</span>
              <span>排序</span>
              <span className="text-right">操作</span>
            </div>
            <div className="divide-y">
              {rows.map((item) => (
                <div
                  key={item.id}
                  className="grid gap-2 px-4 py-3 sm:grid-cols-[1fr_110px_80px_100px] sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium hover:underline"
                      >
                        {item.name}
                        <ExternalLink className="h-3 w-3 text-muted-foreground" />
                      </a>
                      {item.is_active ? (
                        <Badge variant="outline">上架</Badge>
                      ) : (
                        <Badge variant="secondary">已下架</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{item.summary}</p>
                    <p className="mt-0.5 line-clamp-1 text-xs text-amber-900/70">代价 {item.caveat}</p>
                    {item.used_count ? (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {item.used_count} 人记下用过
                      </p>
                    ) : null}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {CATEGORIES.find((c) => c.key === item.category)?.label ?? item.category}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
                    <ArrowUpDown className="h-3 w-3" />
                    {item.sort_order}
                  </span>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={item.is_active ? '下架条目' : '上架条目'}
                      onClick={() => toggleMut.mutate(item)}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="编辑条目"
                      onClick={() =>
                        setEditing({
                          id: item.id,
                          slug: item.slug,
                          name: item.name,
                          url: item.url,
                          category: item.category,
                          summary: item.summary,
                          caveat: item.caveat,
                          tags: item.tags ?? '',
                          sort_order: String(item.sort_order),
                          is_active: item.is_active,
                        })
                      }
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="删除条目"
                      onClick={() => setDeleteTarget(item)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing?.id ? '编辑条目' : '新增条目'}</DialogTitle>
            <DialogDescription>
              slug 只用于内部定位，改它等于换一条新条目。分类决定它落在哪一组。
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tb-slug">slug</Label>
                  <Input
                    id="tb-slug"
                    value={editing.slug}
                    placeholder="semantic-scholar"
                    onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tb-sort">排序</Label>
                  <Input
                    id="tb-sort"
                    type="number"
                    value={editing.sort_order}
                    onChange={(e) => setEditing({ ...editing, sort_order: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tb-name">名称</Label>
                <Input
                  id="tb-name"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tb-url">链接</Label>
                <Input
                  id="tb-url"
                  value={editing.url}
                  onChange={(e) => setEditing({ ...editing, url: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>分类</Label>
                <Select
                  value={editing.category}
                  onValueChange={(value) => setEditing({ ...editing, category: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.key} value={c.key}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tb-summary">一句用途</Label>
                <Input
                  id="tb-summary"
                  value={editing.summary}
                  placeholder="它替你省了哪一步"
                  onChange={(e) => setEditing({ ...editing, summary: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tb-caveat">代价（必填）</Label>
                <Input
                  id="tb-caveat"
                  value={editing.caveat}
                  placeholder="哪里会卡住、要花什么"
                  onChange={(e) => setEditing({ ...editing, caveat: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tb-tags">标签</Label>
                  <Input
                    id="tb-tags"
                    value={editing.tags}
                    placeholder="逗号分隔"
                    onChange={(e) => setEditing({ ...editing, tags: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>状态</Label>
                  <Select
                    value={editing.is_active ? 'on' : 'off'}
                    onValueChange={(value) => setEditing({ ...editing, is_active: value === 'on' })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="on">上架</SelectItem>
                      <SelectItem value="off">先存着，不上架</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button
              disabled={saveMut.isPending}
              onClick={() => editing && saveMut.mutate(editing)}
            >
              {saveMut.isPending ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>删掉「{deleteTarget?.name}」？</DialogTitle>
            <DialogDescription>
              删了就没了。如果只是想先不展示，用下架，条目还在库里。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              留着
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMut.isPending}
              onClick={() => deleteTarget && deleteMut.mutate(deleteTarget)}
            >
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
