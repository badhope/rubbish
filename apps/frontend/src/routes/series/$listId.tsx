import { useEffect, useState } from 'react'
import { createFileRoute, Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BellPlus,
  BellRing,
  BookOpen,
  CalendarDays,
  Globe2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Trash2,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { getAuthState } from '@/lib/auth'
import {
  useAddReadingListItem,
  useReadingList,
  useRemoveReadingListItem,
  useSubscribeSeries,
  useUnsubscribeSeries,
  useUpdateReadingList,
} from '@/hooks/api/use-modules'
import type { ReadingListUpdate } from '@/lib/types'
import { typeLabel } from '@/lib/resource-labels'
import { extractError } from '@/lib/utils'
import { AddResourceDialogBody } from '@/components/library/add-resource-dialog-body'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import { VisibilityChoice } from '@/components/common/visibility-choice'
import { Masthead } from '@/components/layout/masthead'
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { seriesTheme } from '@/lib/cover-theme'

export const Route = createFileRoute('/series/$listId')({
  validateSearch: (search: Record<string, unknown>): { manage?: 1 } => ({
    manage: search.manage === 1 || search.manage === '1' ? 1 : undefined,
  }),
  component: SeriesPage,
})

function SeriesPage() {
  const { listId } = Route.useParams()
  const id = Number(listId)
  const navigate = useNavigate()
  const location = useLocation()
  const search = useSearch({ from: '/series/$listId' })
  const auth = getAuthState()
  const subscribe = useSubscribeSeries()
  const unsubscribe = useUnsubscribeSeries()
  const updateMut = useUpdateReadingList()
  const removeMut = useRemoveReadingListItem()
  const addMut = useAddReadingListItem()
  const { data, isLoading, isError, error, refetch } = useReadingList(id)

  const [editOpen, setEditOpen] = useState(false)
  const [form, setForm] = useState<{
    name: string
    description: string
    visibility: 'public' | 'private'
  }>({ name: '', description: '', visibility: 'private' })
  const [addOpen, setAddOpen] = useState(false)
  const [removeResourceId, setRemoveResourceId] = useState<number | null>(null)

  const status = (error as { response?: { status?: number } } | null)?.response?.status
  const isPrivate = Boolean(data && data.is_owner === false && data.visibility !== 'public')
  const isOwner = data?.is_owner === true
  const manageView = isOwner && search.manage === 1
  // Masthead 通过 portal 渲染到页面顶部，变量挂在组件根 div 上读不到；
  // 所以挂 documentElement，离开时清掉，和后端一页一主题的做法一致。
  const theme = seriesTheme(data?.name ?? '')
  useEffect(() => {
    const root = document.documentElement
    root.classList.add('series-theme')
    root.style.setProperty('--theme-soft', theme.soft)
    root.style.setProperty('--theme-base', theme.base)
    root.style.setProperty('--theme-ink', theme.ink)
    root.style.setProperty('--theme-on-board', theme.onBoard)
    return () => {
      root.classList.remove('series-theme')
      root.style.removeProperty('--theme-soft')
      root.style.removeProperty('--theme-base')
      root.style.removeProperty('--theme-ink')
      root.style.removeProperty('--theme-on-board')
    }
  }, [theme.soft, theme.base, theme.ink, theme.onBoard])

  useEffect(() => {
    if (isPrivate) {
      void navigate({ to: '/login', search: { redirect: location.href } })
    }
  }, [isPrivate, navigate, location.href])

  useEffect(() => {
    if (isError && !auth.isAuthenticated && (status === 401 || status === 403)) {
      void navigate({ to: '/login', search: { redirect: location.href } })
    }
  }, [isError, auth.isAuthenticated, status, navigate, location.href])

  if (isLoading) {
    return <div className="mx-auto max-w-5xl px-4 py-8"><LoadingSkeleton rows={6} /></div>
  }
  if (isError || !data) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <ErrorState message="这个系列暂时打不开" onRetry={() => void refetch()} />
      </div>
    )
  }

  const ownerName = data.owner_display_name || data.owner_username || '作者'
  const firstItem = data.items[0]
  const isSubscribed = data.is_subscribed === true
  const subscriberCount = data.subscriber_count ?? 0
  const subscriptionPending = subscribe.isPending || unsubscribe.isPending

  const toggleSubscription = async () => {
    try {
      if (isSubscribed) {
        await unsubscribe.mutateAsync(data.id)
        toast.success('已取消订阅，这个系列更新时不再通知你')
      } else {
        await subscribe.mutateAsync(data.id)
        toast.success('已订阅，这个系列有新作品时会通知你')
      }
    } catch (err) {
      toast.error(extractError(err, '订阅操作失败，可稍后重试'))
    }
  }

  const openEdit = () => {
    setForm({
      name: data.name,
      description: data.description ?? '',
      visibility: data.visibility === 'public' ? 'public' : 'private',
    })
    setEditOpen(true)
  }

  const onEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    const body: ReadingListUpdate = {
      name: form.name,
      description: form.description || null,
      visibility: form.visibility,
    }
    try {
      await updateMut.mutateAsync({ id, body })
      toast.success('已更新')
      setEditOpen(false)
    } catch (err) {
      toast.error(extractError(err, '更新失败'))
    }
  }

  const onConfirmRemove = async () => {
    if (removeResourceId === null) return
    const resourceId = removeResourceId
    setRemoveResourceId(null)
    try {
      await removeMut.mutateAsync({ listId: id, resourceId })
      toast.success('已移除')
    } catch (err) {
      toast.error(extractError(err, '移除失败'))
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-6 sm:px-6 sm:pb-8">
      <Masthead
        title={data.name}
        note={
          data.description ||
          (manageView
            ? '把相关的作品编成一组；公开后读者可以顺着读，订阅后会收到更新通知。'
            : '作者把相关的作品编在一起，按顺序读会看到一条更完整的线索。')
        }
        back={
          manageView ? (
            <Link
              to="/series/$listId"
              params={{ listId: String(data.id) }}
              className="masthead-back"
            >
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              回到读者页
            </Link>
          ) : data.owner_username ? (
            <Link
              to="/u/$username"
              params={{ username: data.owner_username }}
              className="masthead-back"
            >
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              回到 {ownerName}
            </Link>
          ) : (
            <Link to="/catalog" className="masthead-back">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              回到作品
            </Link>
          )
        }
        actions={
          manageView ? (
            <>
              <Button
                variant="outline"
                className="w-full border-primary/25 bg-transparent text-primary hover:bg-primary/10 sm:w-auto"
                onClick={openEdit}
              >
                <Pencil className="h-3.5 w-3.5" />
                编辑信息与可见性
              </Button>
              <Button
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                添加作品
              </Button>
            </>
          ) : (
            <>
              {firstItem ? (
                <Button
                  asChild
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto"
                >
                  <Link to="/catalog/$resourceId" params={{ resourceId: String(firstItem.resource_id) }}>
                    从第一篇开始
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : null}
              {!isOwner ? (
                auth.isAuthenticated ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={subscriptionPending}
                    title={isSubscribed ? '点击取消订阅' : '有新作品时通知我'}
                    className="w-full border-primary/25 bg-transparent text-primary hover:bg-primary/10 sm:w-auto"
                    onClick={() => void toggleSubscription()}
                  >
                    {subscriptionPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isSubscribed ? (
                      <BellRing className="h-3.5 w-3.5" />
                    ) : (
                      <BellPlus className="h-3.5 w-3.5" />
                    )}
                    {isSubscribed ? '已订阅 · 取消' : '订阅更新'}
                  </Button>
                ) : (
                  <Button
                    asChild
                    variant="outline"
                    className="w-full border-primary/25 bg-transparent text-primary hover:bg-primary/10 sm:w-auto"
                  >
                    <Link to="/login" search={{ redirect: location.href }}>
                      <BellPlus className="h-3.5 w-3.5" />
                      登录后订阅
                    </Link>
                  </Button>
                )
              ) : null}
              {isOwner ? (
                <Button
                  asChild
                  variant="outline"
                  className="w-full border-primary/25 bg-transparent text-primary hover:bg-primary/10 sm:w-auto"
                >
                  <Link to="/series/$listId" params={{ listId: String(data.id) }} search={{ manage: 1 }}>
                    <Pencil className="h-3.5 w-3.5" />
                    管理这个系列
                  </Link>
                </Button>
              ) : null}
            </>
          )
        }
      >
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-muted-foreground">
          {data.owner_username ? (
            <Link
              to="/u/$username"
              params={{ username: data.owner_username }}
              className="inline-flex items-center gap-1.5 hover:text-foreground"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/15 text-[11px] text-primary">
                {ownerName.slice(0, 1)}
              </span>
              {ownerName}
            </Link>
          ) : null}
          <span className="inline-flex items-center gap-1">
            <Badge variant="outline" className={data.visibility === 'public' ? 'gap-1 border-primary/25 text-primary' : 'gap-1'}>
              {data.visibility === 'public' ? <Globe2 className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
              {data.visibility === 'public' ? '公开系列' : '私有系列'}
            </Badge>
          </span>
          <span className="inline-flex items-center gap-1">
            <BookOpen className="h-3.5 w-3.5" />
            {data.items.length} 篇
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="h-3.5 w-3.5" />
            更新于 {new Date(data.updated_at).toLocaleDateString('zh-CN')}
          </span>
          {data.visibility === 'public' ? (
            <span className="inline-flex items-center gap-1">
              <Bell className="h-3.5 w-3.5" />
              {subscriberCount} 人订阅
            </span>
          ) : null}
        </div>
      </Masthead>

      {manageView ? (
        <section className="mt-8" aria-label="管理系列">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">管理系列</h2>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {data.visibility === 'public'
                  ? '公开系列：读者可以顺着目录读、订阅更新；你可以在这里增删篇目、修改名称与可见性。'
                  : '私有系列：只有你自己能打开；改成公开后，它会出现在公开列表和你的主页。'}
              </p>
            </div>
            <span className="text-[11px] text-muted-foreground">{data.items.length} 篇</span>
          </div>

          {data.items.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="系列里还没有作品"
                description="点上方“添加作品”，从已公开的作品里挑几篇编进来。"
                action={<Button size="sm" onClick={() => setAddOpen(true)}><Plus className="h-3.5 w-3.5" />添加作品</Button>}
              />
            </div>
          ) : (
            <Card className="mt-4">
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">顺序</TableHead>
                      <TableHead>标题</TableHead>
                      <TableHead className="w-20">类型</TableHead>
                      <TableHead>作者</TableHead>
                      <TableHead className="w-16">年份</TableHead>
                      <TableHead className="w-28">添加时间</TableHead>
                      <TableHead className="w-20">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((item, index) => (
                      <TableRow key={item.id}>
                        <TableCell className="tabular-nums text-muted-foreground">{index + 1}</TableCell>
                        <TableCell>
                          <Link
                            to="/catalog/$resourceId"
                            params={{ resourceId: String(item.resource_id) }}
                            className="break-words font-medium hover:text-primary"
                          >
                            {item.resource.title}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{typeLabel(item.resource.type)}</Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {item.resource.authors.join('、') || '佚名'}
                        </TableCell>
                        <TableCell>{item.resource.year}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {new Date(item.added_at).toLocaleDateString('zh-CN')}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setRemoveResourceId(item.resource_id)}
                          >
                            <Trash2 className="h-4 w-4" />
                            移除
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </section>
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_240px]">
          <section>
            <div className="flex items-end justify-between gap-3 border-b pb-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">目录</h2>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  按作者编排的顺序阅读；单篇也可以独立打开。
                </p>
              </div>
              <span className="text-[11px] text-muted-foreground">{data.items.length} 篇</span>
            </div>

            {data.items.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={isOwner ? '这个系列还没有作品' : '这个系列还没有公开作品'}
                  description={isOwner ? '切到管理视图，把已经公开的作品加进来，读者就能顺着读。' : '作者还在整理，过几天再来看看。'}
                  action={isOwner ? (
                    <Button size="sm" asChild>
                      <Link to="/series/$listId" params={{ listId: String(data.id) }} search={{ manage: 1 }}>
                        去添加作品
                      </Link>
                    </Button>
                  ) : undefined}
                />
              </div>
            ) : (
              <ol className="divide-y">
                {data.items.map((item, index) => (
                  <li key={item.id}>
                    <Link
                      to="/catalog/$resourceId"
                      params={{ resourceId: String(item.resource_id) }}
                      className="group grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-3 py-4 transition-colors hover:bg-muted/20"
                    >
                      <span className="pt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="min-w-0">
                        <span className="line-clamp-2 text-[15px] font-medium leading-snug group-hover:text-primary sm:text-[16px]">
                          {item.resource.title}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                          <span>{item.resource.authors.join('、') || '佚名'}</span>
                          <span aria-hidden>·</span>
                          <span>{typeLabel(item.resource.type)}</span>
                          <span aria-hidden>·</span>
                          <span>{item.resource.year}</span>
                        </span>
                      </span>
                      <ArrowRight className="mt-0.5 h-4 w-4 text-muted-foreground/50 group-hover:text-primary" />
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <aside className="space-y-6 lg:border-l lg:pl-6">
            <section>
              <h3 className="text-[12px] font-semibold tracking-wide">怎么读这个系列</h3>
              <p className="mt-2 text-[11px] leading-6 text-muted-foreground">
                从第一篇开始，按顺序读；每篇都能单独打开。系列只做编排，不改变作品本身的引用和版本。
              </p>
            </section>
            <section className="border-t pt-4">
              <h3 className="text-[12px] font-semibold tracking-wide">
                {isOwner ? '系列订阅' : '订阅情况'}
              </h3>
              <p className="mt-2 text-[11px] leading-6 text-muted-foreground">
                <b className="font-mono text-[16px] text-foreground">{subscriberCount}</b> 人订阅这个系列。
                {isOwner
                  ? '新增公开作品时会向订阅者发一次站内通知。'
                  : '订阅只收系列更新，不每天打扰，也不发邮件。'}
              </p>
            </section>
            {data.owner_username ? (
              <section className="border-t pt-4">
                <h3 className="text-[12px] font-semibold tracking-wide">关于作者</h3>
                <Link
                  to="/u/$username"
                  params={{ username: data.owner_username }}
                  className="mt-2 flex items-center gap-2 text-[12px] text-muted-foreground hover:text-primary"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <UserRound className="h-4 w-4" />
                  </span>
                  <span>
                    <b className="block font-medium text-foreground">{ownerName}</b>
                    <span className="text-[10px]">看作者的全部作品</span>
                  </span>
                </Link>
              </section>
            ) : null}
          </aside>
        </div>
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>编辑系列</DialogTitle>
          </DialogHeader>
          <form onSubmit={onEdit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="series-edit-name">名称</Label>
              <Input
                id="series-edit-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="series-edit-desc">描述</Label>
              <Textarea
                id="series-edit-desc"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <VisibilityChoice
              idPrefix="series-edit"
              value={form.visibility}
              onChange={(visibility) => setForm({ ...form, visibility })}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={updateMut.isPending}>
                {updateMut.isPending ? '保存中…' : '保存'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>把作品加入系列</DialogTitle>
          </DialogHeader>
          <AddResourceDialogBody
            existingIds={new Set(data.items.map((i) => i.resource_id))}
            addPending={addMut.isPending}
            onAdd={async (resourceId) => {
              try {
                await addMut.mutateAsync({ listId: id, body: { resource_id: resourceId } })
                toast.success('已添加')
              } catch (err) {
                toast.error(extractError(err, '添加失败'))
              }
            }}
            onDone={() => setAddOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removeResourceId !== null}
        title="移除作品"
        description="确定从系列中移除这篇作品吗？"
        confirmText="移除"
        destructive
        onConfirm={onConfirmRemove}
        onOpenChange={(o) => !o && setRemoveResourceId(null)}
      />
    </div>
  )
}