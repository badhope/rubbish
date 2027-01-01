import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  PenLine,
} from 'lucide-react'
import type { MeWorkStats } from '@/hooks/api/use-modules'
import type { ContributionCounts } from '@/lib/contributions'
import {
  useMySubmissions,
  useReadingHistory,
} from '@/hooks/api/use-modules'
import { Button } from '@/components/ui/button'
import { shortDate } from './format'
import { MeAppeals } from './me-appeals'
import { ForumCreditCard } from './forum-credit-card'
import { CreatorCenter } from './creator-center'
import { CountUp } from '@/components/motion/count-up'
import { Reveal } from '@/components/motion/reveal'
import { ContributionRow } from '@/components/profile/contribution-row'
import { CreationTrail } from './creation-trail'
import { InlineLoading } from '@/components/common/state'

function SectionHeading({
  title,
  action,
}: {
  title: string
  action?: ReactNode
}) {
  return (
    // A heading breaks between words, and the action drops below it when both do not fit: the site-wide
    // overflow-wrap: anywhere on h2 let the row squeeze "Community credit" into "Communit / y credit" at 320 px.
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
      <div>
        <h2 className="mt-1 text-xl tracking-tight [overflow-wrap:normal] [word-break:normal]">{title}</h2>
      </div>
      {action}
    </div>
  )
}

const STATUS_LABEL: Record<string, string> = {
  pending: '待回应',
  under_review: '互评中',
  major_revision: '待大改',
  minor_revision: '待小改',
  rework_requested: '待修改',
  resubmitted: '已重交',
  accepted: '已公开',
  rejected: '未通过',
  withdrawn: '已撤回',
}

const REVISION_STATUSES = new Set(['major_revision', 'minor_revision', 'rework_requested'])

function WorkCount({ value }: { value?: number }) {
  return value === undefined ? <>—</> : <CountUp value={value} />
}

function progressText(percent: number | null | undefined, completed: boolean) {
  if (completed) return '已读完'
  if (percent == null || percent <= 0) return '刚开始'
  return `读到 ${Math.round(percent)}%`
}

export function MeOverview({
  username,
  highlightAppealId,
  workStats,
  contributions,
}: {
  username?: string
  highlightAppealId?: number
  workStats?: MeWorkStats
  contributions?: ContributionCounts
}) {
  const recentWorks = useMySubmissions(undefined, 1, 4)
  const history = useReadingHistory(1, 3)
  const [analyticsOpen, setAnalyticsOpen] = useState(true)

  const works = recentWorks.data?.data ?? []
  const nextWork =
    works.find((work) => REVISION_STATUSES.has(work.status)) ??
    works.find((work) => !['accepted', 'rejected', 'withdrawn'].includes(work.status)) ??
    works[0]
  const draftCount = workStats?.draft
  const nextTitle = nextWork?.title ?? (draftCount ? `你有 ${draftCount} 份草稿` : '还没有开始写')
  const nextHint = nextWork
    ? <><span>{STATUS_LABEL[nextWork.status] ?? nextWork.status}</span>{
        nextWork.latest_version ? ` · v${nextWork.latest_version}` : ''
      }{' · '}{shortDate(nextWork.submitted_at)}</>
    : draftCount
      ? '从上次停下的地方接着写，草稿不会因为换设备消失。'
      : '先写一篇，或者去论坛聊两句，都算开始。'
  const nextAction = nextWork ? '接着处理' : draftCount ? '继续写' : '开始写'

  return (
    <div className="space-y-8">
      {/* Strata · web: the page leads with the work (what to write next, what you were reading); the
          participation counts, mostly small numbers, follow the list of works instead of opening the page. */}
      <section className="grid min-w-0 gap-4 lg:grid-cols-12">
        <Reveal direction="left" className="min-w-0 overflow-hidden rounded-lg border bg-card/70 p-4 lg:col-span-7">
          <SectionHeading
            title="继续写"
            action={
              <Button variant="ghost" size="sm" asChild>
                <Link to="/studio/works">
                  全部作品
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            }
          />
          {(nextWork || (recentWorks.isSuccess && workStats)) && (
            <Link
              to={nextWork ? '/studio/works' : '/write'}
              search={nextWork ? { submission: nextWork.id } : undefined}
              className="group flex min-w-0 items-start gap-3 rounded-lg border bg-background/70 p-4 transition-colors hover:border-primary/40"
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <PenLine className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-lg leading-snug tracking-tight group-hover:text-primary">
                  {nextTitle}
                </span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">{nextHint}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
                {nextAction}
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          )}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>草稿 <WorkCount value={workStats?.draft} /></span>
            <span>待修改 <WorkCount value={workStats?.revision} /></span>
            <span>审核中 <WorkCount value={workStats?.under_review} /></span>
          </div>
        </Reveal>

        <div className="min-w-0 space-y-4 lg:col-span-5">
          <Reveal direction="right" delay={110} className="rounded-lg border bg-card/70 p-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="mt-1 text-lg tracking-tight">最近在读</h2>
              </div>
              <Link
                to="/me"
                search={{ tab: 'library', section: 'history' }}
                className="text-xs text-muted-foreground hover:text-primary"
              >
                全部
              </Link>
            </div>
            {history.isLoading ? (
              <InlineLoading label="正在加载阅读记录…" className="py-4" />
            ) : (history.data?.data.length ?? 0) === 0 ? (
              <p className="py-4 text-xs leading-5 text-muted-foreground">
                还没有阅读记录。打开一篇作品读几段，这里就会出现「继续阅读」。
              </p>
            ) : (
              <div className="mt-2 divide-y">
                {history.data?.data.map((item) => (
                  <Link
                    key={item.resource_id}
                    to="/catalog/$resourceId"
                    params={{ resourceId: String(item.resource_id) }}
                    className="group flex min-w-0 items-start gap-2.5 py-2.5"
                  >
                    <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium group-hover:text-primary">
                        {item.title || `作品 #${item.resource_id}`}
                      </span>
                      <span className="mt-0.5 block text-[12px] text-muted-foreground">
                        <span data-i18n-allow>
                          {progressText(item.progress_percent, item.completed)}
                        </span>
                        {' · '}
                        {shortDate(item.last_read_at || item.viewed_at)}
                      </span>
                    </span>
                    <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground/50 group-hover:text-primary" />
                  </Link>
                ))}
              </div>
            )}
          </Reveal>

        </div>
      </section>

      <section>
        <SectionHeading
          title="创作进度"
        />
        <CreationTrail counts={workStats} username={username} />
      </section>

      <section className="rounded-xl border bg-card/40" aria-label="创作数据">
        <button
          type="button"
          aria-expanded={analyticsOpen}
          onClick={() => setAnalyticsOpen((open) => !open)}
          className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>
            <span className="block text-sm font-medium">创作数据</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              阅读、收藏、回应、关注者与近 30 天页面访问
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            {analyticsOpen ? '收起' : '展开'}
            <ArrowRight className={`h-3.5 w-3.5 transition-transform ${analyticsOpen ? 'rotate-90' : ''}`} />
          </span>
        </button>
        {analyticsOpen && (
          <div className="border-t px-4 py-5 [&>section]:mt-0">
            <CreatorCenter embedded />
          </div>
        )}
      </section>

      <section>
        <SectionHeading
          title="最近作品"
        />
        {recentWorks.isLoading ? (
          <div className="border-y py-5">
            <InlineLoading label="正在加载作品…" />
          </div>
        ) : recentWorks.isError ? (
          <p className="border-y py-5 text-sm text-muted-foreground">
            作品没加载出来。
            <button
              type="button"
              className="ml-2 text-primary underline-offset-2 hover:underline"
              onClick={() => void recentWorks.refetch()}
            >
              重试
            </button>
          </p>
        ) : works.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-y py-5">
            <p className="text-sm text-muted-foreground">
              还没有投过稿。先写一篇，或者
              <Link to="/forum" className="ml-1 text-primary underline underline-offset-2 hover:text-primary/80">
                去讨论问答聊两句
              </Link>
              。
            </p>
          </div>
        ) : (
          <div className="divide-y border-y">
            {works.map((work) => (
              <Link
                key={work.id}
                to="/studio/works"
                search={{ submission: work.id }}
                className="group flex min-w-0 items-center gap-3 py-3.5 transition-colors hover:text-primary"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{work.title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {STATUS_LABEL[work.status] ?? work.status}
                    {work.latest_version ? ` · v${work.latest_version}` : ''}
                    {' · '}
                    {shortDate(work.submitted_at)}
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-primary" />
              </Link>
            ))}
          </div>
        )}
      </section>

      <ContributionRow counts={contributions} />

      <section>
        <SectionHeading
          title="社区信用"
          action={
            <Button variant="ghost" size="sm" asChild>
              <Link to="/guide" search={{ tab: 'policies' }}>
                看边界
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          }
        />
        <ForumCreditCard />
      </section>

      <MeAppeals highlightAppealId={highlightAppealId} />
    </div>
  )
}
