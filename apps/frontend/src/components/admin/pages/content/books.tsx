import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpDown, BookOpen, Pencil, Plus, Power, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import {
  BOOK_ACCENT_OPTIONS,
  bookAccentLabel,
  type OnlineBook,
} from '@/lib/books'
import { extractError } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, Loading } from '@/components/common/state'
import { BookCover } from '@/components/books/book-cover'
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
import { Textarea } from '@/components/ui/textarea'

interface AdminBook extends OnlineBook {
  is_active: boolean
}

interface BookForm {
  id?: number
  slug: string
  title: string
  subtitle: string
  author: string
  category: string
  summary: string
  description: string
  meta: string
  highlights: string
  accent: string
  reader_url: string
  source_url: string
  is_featured: boolean
  sort_order: string
  is_active: boolean
}

const EMPTY_FORM: BookForm = {
  slug: '',
  title: '',
  subtitle: '',
  author: 'Rubbish 书库',
  category: '文学',
  summary: '',
  description: '',
  meta: '',
  highlights: '',
  accent: 'jade',
  reader_url: '/book-reader/',
  source_url: '',
  is_featured: false,
  sort_order: '0',
  is_active: true,
}

function toForm(item: AdminBook): BookForm {
  return {
    id: item.id,
    slug: item.slug,
    title: item.title,
    subtitle: item.subtitle ?? '',
    author: item.author,
    category: item.category,
    summary: item.summary,
    description: item.description,
    meta: item.meta ?? '',
    highlights: item.highlights ?? '',
    accent: item.accent,
    reader_url: item.reader_url,
    source_url: item.source_url ?? '',
    is_featured: item.is_featured,
    sort_order: String(item.sort_order),
    is_active: item.is_active,
  }
}

export default function AdminBooksPage() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<BookForm | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AdminBook | null>(null)

  const listQ = useQuery({
    queryKey: ['books', 'admin', 'items'],
    queryFn: async () => (await api.get('/books/admin/items')).data.data as AdminBook[],
  })

  const rows = listQ.data ?? []

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['books'] })
  }

  const saveMut = useMutation({
    mutationFn: async (form: BookForm) => {
      const payload = {
        slug: form.slug.trim(),
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        author: form.author.trim() || 'Rubbish 书库',
        category: form.category.trim() || '文学',
        summary: form.summary.trim(),
        description: form.description.trim(),
        meta: form.meta.trim() || null,
        highlights: form.highlights.trim() || null,
        accent: form.accent,
        reader_url: form.reader_url.trim(),
        source_url: form.source_url.trim() || null,
        is_featured: form.is_featured,
        sort_order: Number(form.sort_order) || 0,
        is_active: form.is_active,
      }
      if (form.id) return (await api.patch(`/books/admin/items/${form.id}`, payload)).data
      return (await api.post('/books/admin/items', payload)).data
    },
    onSuccess: () => {
      toast.success('书目已保存')
      setEditing(null)
      refresh()
    },
    onError: (err) => toast.error(extractError(err, '保存失败')),
  })

  const toggleMut = useMutation({
    mutationFn: async (item: AdminBook) =>
      (await api.patch(`/books/admin/items/${item.id}`, { is_active: !item.is_active })).data,
    onSuccess: () => {
      toast.success('书目状态已切换')
      refresh()
    },
    onError: (err) => toast.error(extractError(err, '没能切换状态，可再试一次')),
  })

  const deleteMut = useMutation({
    mutationFn: async (item: AdminBook) => api.delete(`/books/admin/items/${item.id}`),
    onSuccess: () => {
      toast.success('书目已删除')
      setDeleteTarget(null)
      refresh()
    },
    onError: (err) => toast.error(extractError(err, '删除失败')),
  })

  return (
    <div>
      <PageHeader
        title="书库"
        description="整本在线书的书目，读者在 /books 看到的就是这里。阅读正文放在 /book-reader/<slug>/ 或外部地址；改书目即时生效，不用发版。"
        actions={
          <Button onClick={() => setEditing({ ...EMPTY_FORM })}>
            <Plus className="h-4 w-4" />
            新增书目
          </Button>
        }
      />

      {listQ.isLoading ? (
        <Loading />
      ) : listQ.isError ? (
        <ErrorState message="书目加载失败，可重试。" onRetry={() => listQ.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="书库还没有书目" description="先收一本试水的，书名、简介和阅读地址别空着。" />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="hidden grid-cols-[1fr_120px_90px_90px] gap-2 border-b px-4 py-2 text-xs font-medium text-muted-foreground sm:grid">
              <span>书目</span>
              <span>分类</span>
              <span>排序</span>
              <span className="text-right">操作</span>
            </div>
            <div className="divide-y">
              {rows.map((item) => (
                <div
                  key={item.id}
                  className="grid gap-2 px-4 py-3 sm:grid-cols-[1fr_120px_90px_90px] sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="w-9 shrink-0 pt-0.5">
                      <BookCover book={{ ...item, author: '' }} size="mini" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/books/${item.slug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium hover:underline"
                        >
                          {item.title}
                          {item.subtitle ? (
                            <span className="text-xs font-normal text-muted-foreground">
                              · {item.subtitle}
                            </span>
                          ) : null}
                          <BookOpen className="h-3 w-3 text-muted-foreground" />
                        </a>
                        {item.is_active ? (
                          <Badge variant="outline">上架</Badge>
                        ) : (
                          <Badge variant="secondary">已下架</Badge>
                        )}
                        {item.is_featured ? <Badge>首册</Badge> : null}
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                        {item.slug} · {item.reader_url}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                        {item.summary}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground">{item.category}</span>
                  <span className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
                    <ArrowUpDown className="h-3 w-3" />
                    {item.sort_order}
                  </span>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={item.is_active ? '下架书目' : '上架书目'}
                      onClick={() => toggleMut.mutate(item)}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="编辑书目"
                      onClick={() => setEditing(toForm(item))}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="删除书目"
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
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing?.id ? '编辑书目' : '新增书目'}</DialogTitle>
            <DialogDescription>
              简介会出现在书库首页和分享卡片里；书架正文由阅读地址承载。换书封配色只需要换一个色名。
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_100px_90px]">
                <div className="space-y-1.5">
                  <Label htmlFor="bk-title">书名</Label>
                  <Input
                    id="bk-title"
                    value={editing.title}
                    placeholder="永乐大典"
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-sort">排序</Label>
                  <Input
                    id="bk-sort"
                    type="number"
                    value={editing.sort_order}
                    onChange={(e) => setEditing({ ...editing, sort_order: e.target.value })}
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
                      <SelectItem value="off">先存着</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_160px]">
                <div className="space-y-1.5">
                  <Label htmlFor="bk-subtitle">副书名</Label>
                  <Input
                    id="bk-subtitle"
                    value={editing.subtitle}
                    placeholder="数字重刊"
                    onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-author">作者 / 刊印</Label>
                  <Input
                    id="bk-author"
                    value={editing.author}
                    onChange={(e) => setEditing({ ...editing, author: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-category">分类</Label>
                  <Input
                    id="bk-category"
                    value={editing.category}
                    placeholder="古籍与文学"
                    onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_150px_150px]">
                <div className="space-y-1.5">
                  <Label htmlFor="bk-slug">slug</Label>
                  <Input
                    id="bk-slug"
                    value={editing.slug}
                    placeholder="yongle-dadian"
                    onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>书封配色</Label>
                  <Select
                    value={editing.accent}
                    onValueChange={(value) => setEditing({ ...editing, accent: value })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BOOK_ACCENT_OPTIONS.map((option) => (
                        <SelectItem key={option.key} value={option.key}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>陈列</Label>
                  <Select
                    value={editing.is_featured ? 'featured' : 'shelf'}
                    onValueChange={(value) =>
                      setEditing({ ...editing, is_featured: value === 'featured' })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="featured">首册大位</SelectItem>
                      <SelectItem value="shelf">普通书架</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
                <div className="space-y-1.5">
                  <Label htmlFor="bk-reader">阅读地址</Label>
                  <Input
                    id="bk-reader"
                    value={editing.reader_url}
                    placeholder="/book-reader/yongle-dadian/"
                    onChange={(e) => setEditing({ ...editing, reader_url: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-preview">封面预览</Label>
                  <div className="flex h-9 items-center gap-2">
                    <div className="h-9 w-7 shrink-0">
                      <BookCover
                        book={{
                          title: editing.title || '书',
                          subtitle: '',
                          author: '',
                          accent: editing.accent,
                        }}
                        size="mini"
                      />
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {bookAccentLabel(editing.accent)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bk-summary">简介（必填）</Label>
                <Textarea
                  id="bk-summary"
                  rows={2}
                  value={editing.summary}
                  placeholder="一两句话说明这是一本什么书、从哪里读起。"
                  onChange={(e) => setEditing({ ...editing, summary: e.target.value })}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bk-meta">体量说明</Label>
                  <Input
                    id="bk-meta"
                    value={editing.meta}
                    placeholder="600 条 · 九类 · 60 事年表"
                    onChange={(e) => setEditing({ ...editing, meta: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bk-source">来源仓库（可选）</Label>
                  <Input
                    id="bk-source"
                    value={editing.source_url}
                    placeholder="https://github.com/..."
                    onChange={(e) => setEditing({ ...editing, source_url: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bk-highlights">书里有什么（每行一条）</Label>
                <Textarea
                  id="bk-highlights"
                  rows={3}
                  value={editing.highlights}
                  placeholder={'总目星图\n六百条影印叶\n六十年表'}
                  onChange={(e) => setEditing({ ...editing, highlights: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bk-desc">长简介（空行分段）</Label>
                <Textarea
                  id="bk-desc"
                  rows={5}
                  value={editing.description}
                  placeholder="第一段介绍成书与体例；第二段说明怎么读；第三段写清内容性质或引用提示。"
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button disabled={saveMut.isPending} onClick={() => editing && saveMut.mutate(editing)}>
              {saveMut.isPending ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>删掉「{deleteTarget?.title}」？</DialogTitle>
            <DialogDescription>
              删了书目就从书库和书架里消失，但 /book-reader 下的静态书页还留在服务器上。如果只是先不展示，用下架。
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