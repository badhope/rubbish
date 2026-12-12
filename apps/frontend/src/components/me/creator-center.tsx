import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  Eye,
  FileText,
  MessageSquare,
  PenLine,
  Sparkles,
  Star,
  Users,
} from 'lucide-react'
import { useCreatorOverview } from '@/hooks/api/use-creator'
import { useAuthorWorkbench } from '@/hooks/api/use-submissions'
import { useReadingLists } from '@/hooks/api/use-modules'
import { Button } from '@/components/ui/button'
import { TrafficSources } from './traffic-sources'
import { cn } from '@/lib/utils'

function compact(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

function Trend({ daily }: { daily: Array<{ date: string; views: number }> }) {
  const max = Math.max(1, ...daily.map((day) => day.views))
  return (
    <div
      className="mt-3 flex h-20 items-end gap-[2px]"
      aria-label="近 30 天页面访问趋势"
    >
      {daily.map((day) => (
        <span
          key={day.date}
          className={cn(
            'min-w-0 flex-1 rounded-t-[2px]',
            day.views > 0 ? 'bg-primary/65' : 'bg-border',
          )}
          style={{
            height:
              day.views > 0
                ? `${Math.max(6, (day.views / max) * 100)}%`
                : '2px',
          }}
          title={`${day.date}：${day.views} 次`}
        />
      ))}
    </div>
  )
}

export function CreatorCenter() {
  const overview = useCreatorOverview()
  const workbench = useAuthorWorkbench()
  const lists = useReadingLists(1, 20)
  const data = overview.data
  const publicLists = (lists.data?.data ?? []).filter(
    (list) => list.visibility === 'public',
  )

  if (overview.isLoading) {
    return (
      <section className="mt-6 rounded-xl border bg-card p-5">
        <p className="text-sm text-muted-foreground" role="status">
          正在整理创作数据…
        </p>
      </section>
    )
  }

  if (overview.isError || !data) {
    return (
      <section className="mt-6 rounded-xl border bg-card p-5">
        <p className="text-sm">创作数据暂时无法加载。</p>
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={() => void overview.refetch()}
        >
          重试
        </Button>
      </section>
    )
  }

  const metrics = [
    { label: '阅读', value: data.totals.reads, icon: Eye, note: '已公开作品' },
    {
      label: '收藏',
      value: data.totals.saves,
      icon: Star,
      note: '被读者收进列表',
    },
    {
      label: '回应',
      value: data.totals.comments,
      icon: MessageSquare,
      note: '作品下的讨论',
    },
    {
      label: '关注者',
      value: data.followers,
      icon: Users,
      note: '等你的下一篇',
    },
  ]

  if (data.published === 0) {
    return (
      <section className="mt-6 rounded-xl border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Creator / 创作台
            </p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">
              从第一篇开始
            </h2>
            <p className="mt-1 text-[12px] text-muted-foreground">
              发表后，这里会出现阅读、收藏、回应与关注者的真实数字。
            </p>
          </div>
          <Button size="sm" asChild>
            <Link to="/submissions/new">
              <PenLine className="h-3.5 w-3.5" />
              写第一篇
            </Link>
          </Button>
        </div>
      </section>
    )
  }

  const todoCount =
    (workbench.data?.needs_action_count ?? 0) +
    (workbench.data?.unanswered_comment_count ?? 0)

  return (
    <section className="mt-6 overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b px-5 py-4 sm:px-6">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            Creator / 创作台
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight">
            创作数据
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">
            {data.published} 篇已公开 · 近 30 天{' '}
            {compact(data.page_views.total)} 次打开
          </span>
          <Button size="sm" asChild>
            <Link to="/submissions/new">
              <PenLine className="h-3.5 w-3.5" />
              写新作品
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)]">
        <div className="p-5 lg:border-r lg:p-6">
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
            {metrics.map(({ label, value, icon: Icon, note }) => (
              <div key={label} className="bg-background p-3">
                <span className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <Icon className="h-3 w-3" />
                  {label}
                </span>
                <p className="mt-2 font-mono text-[1.65rem] leading-none tabular-nums">
                  {compact(value)}
                </p>
                <p className="mt-1 hidden text-[9px] text-muted-foreground sm:block">
                  {note}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-5 border-t pt-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h3 className="text-[13px] font-semibold">近 30 天页面访问</h3>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  匿名访客也计入，不记录身份。
                </p>
              </div>
              <span className="font-mono text-[1.25rem] tabular-nums">
                {compact(data.page_views.total)}
              </span>
            </div>
            <Trend daily={data.page_views.daily} />
            <TrafficSources
              sources={data.page_views.sources ?? []}
              total={data.page_views.total}
              completion={data.completion}
            />
          </div>
        </div>

        <div className="divide-y border-t sm:border-t-0">
          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold">今天要做的</h3>
              <Link
                to="/submissions"
                className="text-[10px] text-muted-foreground hover:text-primary"
              >
                全部 <ArrowRight className="inline h-3 w-3" />
              </Link>
            </div>
            <div className="mt-3 space-y-2">
              {(workbench.data?.needs_action_count ?? 0) > 0 ? (
                <Link
                  to="/submissions"
                  search={{ status: 'needs_revision' }}
                  className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-[11px] hover:border-primary/40"
                >
                  <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="flex-1">
                    有 {workbench.data?.needs_action_count} 篇需要修改
                  </span>
                  <ArrowRight className="h-3 w-3 text-muted-foreground" />
                </Link>
              ) : null}
              {(workbench.data?.unanswered_comment_count ?? 0) > 0 ? (
                workbench.data?.unanswered_comments[0] ? (
                  <Link
                    to="/catalog/$resourceId"
                    params={{
                      resourceId: String(
                        workbench.data.unanswered_comments[0].resource_id,
                      ),
                    }}
                    hash="comments"
                    className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-[11px] hover:border-primary/40"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="line-clamp-1 flex-1">
                      有 {workbench.data.unanswered_comment_count} 条回应待回 ·{' '}
                      {workbench.data.unanswered_comments[0].resource_title}
                    </span>
                    <ArrowRight className="h-3 w-3 text-muted-foreground" />
                  </Link>
                ) : null
              ) : null}
              {todoCount === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-3 text-[11px] text-muted-foreground">
                  没有待办。可以接着写，或去论坛看看别人在讨论什么。
                </p>
              ) : null}
            </div>
          </div>

          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold">我的系列</h3>
              <Link
                to="/me"
                search={{ tab: 'library' }}
                className="text-[10px] text-muted-foreground hover:text-primary"
              >
                管理 <ArrowRight className="inline h-3 w-3" />
              </Link>
            </div>
            {publicLists.length ? (
              <div className="mt-2 divide-y">
                {publicLists.slice(0, 3).map((list) => (
                  <Link
                    key={list.id}
                    to="/series/$listId"
                    params={{ listId: String(list.id) }}
                    className="group flex items-center gap-2 py-2 text-[11px]"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium group-hover:text-primary">
                        {list.name}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {list.item_count} 篇 · {list.subscriber_count ?? 0}{' '}
                        人订阅
                      </span>
                    </span>
                    <ArrowRight className="h-3 w-3 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            ) : (
              <div className="mt-3 rounded-md border border-dashed px-3 py-3 text-[11px] leading-5 text-muted-foreground">
                把几篇作品编成一个系列，读者就能顺着读。
                <Link
                  to="/me"
                  search={{ tab: 'library' }}
                  className="mt-1 block text-primary hover:underline"
                >
                  建第一个系列 →
                </Link>
              </div>
            )}
          </div>

          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold">作品表现</h3>
              <Link
                to="/me"
                search={{ tab: 'creator' }}
                className="text-[10px] text-muted-foreground hover:text-primary"
              >
                完整数据 <ArrowRight className="inline h-3 w-3" />
              </Link>
            </div>
            <div className="mt-2 divide-y">
              {data.works.slice(0, 3).map((work) => (
                <Link
                  key={work.id}
                  to="/catalog/$resourceId"
                  params={{ resourceId: String(work.id) }}
                  className="group flex items-center gap-2 py-2 text-[11px]"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="line-clamp-1 min-w-0 flex-1 group-hover:text-primary">
                    {work.title}
                  </span>
                  <span className="shrink-0 font-mono text-[9px] tabular-nums text-muted-foreground">
                    {compact(work.reads)} 阅读
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
