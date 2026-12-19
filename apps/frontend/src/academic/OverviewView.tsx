import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Circle,
  Library,
  NotebookPen,
  Plus,
} from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import { createActivity, fetchAcademicOverview, fetchProjects, updateTaskStatus } from './api'
import { ActivityForm } from './ActivityForm'
import {
  currentMonthString,
  formatDateShort,
  formatDueLabel,
  formatMinutes,
  formatMonthLabel,
  formatMonthShort,
  formatNumber,
  formatRefs,
  formatWords,
  priorityLabel,
  projectStageTone,
} from './format'
import type { AcademicTask } from './types'

interface OverviewViewProps {
  onGoLog: () => void
  onGoProjects: () => void
  onGoTasks: () => void
  onGoLibrary: () => void
}

export function OverviewView({
  onGoLog,
  onGoProjects,
  onGoTasks,
  onGoLibrary,
}: OverviewViewProps) {
  const qc = useQueryClient()
  const localMonth = currentMonthString()
  const overview = useQuery({
    queryKey: ['academic', 'overview', localMonth],
    queryFn: () => fetchAcademicOverview(localMonth),
    staleTime: 15_000,
  })
  const projects = useQuery({
    queryKey: ['academic', 'projects'],
    queryFn: fetchProjects,
    staleTime: 30_000,
  })

  const createMut = useMutation({
    mutationFn: createActivity,
    onSuccess: () => {
      toast.success('记下了，今天的研究又往前挪了一点')
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const taskMut = useMutation({
    mutationFn: (task: AcademicTask) =>
      updateTaskStatus(task, task.status === 'done' ? 'todo' : 'done'),
    onSuccess: (task) => {
      toast.success(task.status === 'done' ? '这件事做完了' : '已放回待办')
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
    onError: () => toast.error('状态没改成，稍后再试一次'),
  })

  if (overview.isLoading) {
    return (
      <div className="academic-card p-5">
        <LoadingSkeleton rows={5} />
      </div>
    )
  }
  if (overview.isError || !overview.data) {
    return (
      <ErrorState message="学术总览没加载出来" onRetry={() => void overview.refetch()} />
    )
  }

  const data = overview.data
  const { monthly, totals, trend, kinds, projects: activeProjects, tasks, recent, library, task_stats, rhythm } = data
  const hasTrend = trend.some((point) => point.count > 0)
  const maxTrend = Math.max(1, ...trend.map((point) => point.minutes))
  const currentMonth = data.month
  const openTaskCount = task_stats.todo + task_stats.doing

  return (
    <div className="space-y-5">
      <section className="academic-hero academic-card" aria-labelledby="academic-month-title">
        <div className="academic-hero-main">
          <div className="flex flex-wrap items-center gap-2">
            <span className="academic-kicker">本月研究时长</span>
            <span className="academic-month-chip">{formatMonthLabel(currentMonth)}</span>
          </div>
          <h2 id="academic-month-title" className="academic-hero-number">
            {formatMinutes(monthly.minutes)}
          </h2>
          <p className="academic-hero-note">
            {totals.count === 0
              ? '这里还空着。读完一篇文献、写下几百字或开一次组会，都可以记下第一笔，让研究的节奏慢慢显形。'
              : monthly.count === 0
                ? '这个月还没有新的记录。哪怕只读半小时，也值得给这段时间留个坐标。'
                : `本月留下 ${monthly.count} 条记录，写下 ${formatWords(monthly.words)}，翻阅 ${formatRefs(monthly.refs)}。`}
          </p>
          <div className="academic-hero-actions">
            <Button type="button" onClick={onGoLog}>
              <NotebookPen className="h-4 w-4" aria-hidden="true" />
              打开研究日志
            </Button>
            <span className="academic-hero-total">
              累计投入 <strong>{formatMinutes(totals.minutes)}</strong>
              <small> · 共 {formatNumber(totals.count)} 条</small>
            </span>
          </div>
        </div>
        <div className="academic-hero-stats">
          <div>
            <span className="academic-stat-label">近 7 天投入</span>
            <strong>{formatMinutes(rhythm.week_minutes)}</strong>
          </div>
          <div>
            <span className="academic-stat-label">近 7 天记录</span>
            <strong>{rhythm.week_count} 条</strong>
          </div>
          <div>
            <span className="academic-stat-label">连续记录</span>
            <strong>{rhythm.streak_days} 天</strong>
          </div>
          <div>
            <span className="academic-stat-label">文献库</span>
            <strong>{formatNumber(library.total)} 篇</strong>
          </div>
        </div>
      </section>

      <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-quick-title">
        <div className="academic-section-head">
          <div>
            <span className="academic-kicker">随手记一条</span>
            <h3 id="academic-quick-title" className="academic-section-title">
              不用切页，先把这段研究落到今天
            </h3>
          </div>
          <span className="academic-section-hint">时长、字数、文献篇数填一项就能记</span>
        </div>
        <ActivityForm
          compact
          projects={projects.data?.items ?? activeProjects}
          busy={createMut.isPending}
          onSubmit={(draft) => createMut.mutateAsync(draft)}
        />
      </section>

      <div className="academic-grid-2">
        <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-trend-title">
          <div className="academic-section-head">
            <div>
              <span className="academic-kicker">六个月节奏</span>
              <h3 id="academic-trend-title" className="academic-section-title">
                投入时长
              </h3>
            </div>
            <span className="academic-section-hint">按分钟计，柱越高说明这个月坐得住</span>
          </div>
          {hasTrend ? (
            <div className="academic-trend-chart" role="img" aria-label="近六个月投入时长柱状图">
              {trend.map((point) => {
                const height = point.minutes > 0 ? Math.max(8, Math.round((point.minutes / maxTrend) * 100)) : 0
                const isCurrent = point.month === currentMonth
                return (
                  <div key={point.month} className="academic-trend-col">
                    <div className="academic-trend-bars">
                      <span
                        className={`academic-bar${isCurrent ? ' is-current' : ''}`}
                        style={{ height: `${height}%` }}
                        title={`${formatMonthLabel(point.month)}：${formatMinutes(point.minutes)}`}
                      />
                    </div>
                    <div className="academic-trend-month">{formatMonthShort(point.month)}</div>
                    <div className="academic-trend-values">
                      <span>{formatNumber(point.minutes)} 分</span>
                      <span>{formatNumber(point.words)} 字</span>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="academic-empty-inline">近六个月还没有记录，第一根柱子等你落下。</p>
          )}
        </section>

        <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-kinds-title">
          <div className="academic-section-head">
            <div>
              <span className="academic-kicker">本月构成</span>
              <h3 id="academic-kinds-title" className="academic-section-title">
                时间花在了哪儿
              </h3>
            </div>
            <span className="academic-section-hint">按投入时长占比</span>
          </div>
          {kinds.length > 0 ? (
            <div className="academic-cat-list">
              {kinds.map((slice) => (
                <div key={slice.kind}>
                  <div className="academic-cat-head">
                    <span className="font-medium">{slice.kind}</span>
                    <span className="text-muted-foreground">
                      {formatMinutes(slice.minutes)} · {slice.count} 条
                    </span>
                  </div>
                  <div className="academic-progress" aria-hidden="true">
                    <span style={{ width: `${slice.share > 0 ? Math.max(slice.share, 2) : 0}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                    <span>{formatWords(slice.words)}</span>
                    <span>{slice.share.toFixed(1)}%</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="academic-empty-inline">这个月还没有记录。先说清楚时间去了哪儿，再谈计划。</p>
          )}
        </section>
      </div>

      <div className="academic-grid-2">
        <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-projects-mini-title">
          <div className="academic-section-head">
            <div>
              <span className="academic-kicker">在研项目</span>
              <h3 id="academic-projects-mini-title" className="academic-section-title">
                正在推进的稿子与课题
              </h3>
            </div>
            <button type="button" className="academic-text-link" onClick={onGoProjects}>
              全部项目 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {activeProjects.length > 0 ? (
            <ul className="academic-mini-list">
              {activeProjects.map((project) => {
                const due = formatDueLabel(project.due_date)
                const tone = projectStageTone(project.stage)
                return (
                  <li key={project.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="academic-row-title">{project.title}</p>
                        <p className="academic-meta">
                          {project.field} · {project.kind}
                        </p>
                      </div>
                      <span className={`academic-pill is-${tone}`}>{project.stage}</span>
                    </div>
                    <div className="mt-2 flex items-center gap-3">
                      <div className="academic-progress flex-1" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, Math.max(0, project.progress))}%` }} />
                      </div>
                      <span className="text-xs tabular-nums text-muted-foreground">{project.progress}%</span>
                    </div>
                    {due && (
                      <p className={`mt-1.5 text-[11px] ${due.tone === 'danger' ? 'text-destructive' : 'text-muted-foreground'}`}>
                        <CalendarDays className="mr-1 inline h-3 w-3" aria-hidden="true" />
                        {due.text}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="academic-empty-inline">
              <Plus className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
              还没有在研项目，去项目页立一个题目。
            </p>
          )}
        </section>

        <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-tasks-mini-title">
          <div className="academic-section-head">
            <div>
              <span className="academic-kicker">下一步</span>
              <h3 id="academic-tasks-mini-title" className="academic-section-title">
                最近要交的活
              </h3>
            </div>
            <button type="button" className="academic-text-link" onClick={onGoTasks}>
              全部待办{openTaskCount > 0 ? `（${openTaskCount}）` : ''}{' '}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {tasks.length > 0 ? (
            <ul className="academic-mini-list">
              {tasks.map((task) => {
                const due = formatDueLabel(task.due_date)
                return (
                  <li key={task.id} className="flex items-start gap-2.5">
                    <button
                      type="button"
                      className="academic-check-button"
                      aria-label={`把「${task.title}」标记为完成`}
                      disabled={taskMut.isPending}
                      onClick={() => taskMut.mutate(task)}
                    >
                      <Circle className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="academic-row-title">{task.title}</p>
                      <p className="academic-meta">
                        {task.kind} · {priorityLabel(task.priority)}
                        {due ? ` · ${due.text}` : ' · 未设截止日'}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="academic-empty-inline">
              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
              没有赶着的截止日。可以松口气，也可以安排下一篇。
            </p>
          )}
        </section>
      </div>

      <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-recent-title">
        <div className="academic-section-head">
          <div>
            <span className="academic-kicker">最近记录</span>
            <h3 id="academic-recent-title" className="academic-section-title">
              研究留下的脚印
            </h3>
          </div>
          <button type="button" className="academic-text-link" onClick={onGoLog}>
            查看全部 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        {recent.length > 0 ? (
          <ul className="academic-list">
            {recent.map((item) => (
              <li key={item.id} className="academic-row">
                <div className="academic-row-main">
                  <span className="academic-row-icon" aria-hidden="true">
                    <NotebookPen className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="academic-row-title">{item.title}</p>
                    <p className="academic-meta">
                      {formatDateShort(item.date)} · {item.kind}
                      {item.minutes > 0 ? ` · ${formatMinutes(item.minutes)}` : ''}
                      {item.words > 0 ? ` · ${formatWords(item.words)}` : ''}
                      {item.refs > 0 ? ` · ${formatRefs(item.refs)}` : ''}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="academic-empty-inline">还没有记录。从上面随手记一条开始。</p>
        )}
      </section>

      <section className="academic-card academic-library-strip" aria-labelledby="academic-library-mini-title">
        <div className="flex items-center gap-3">
          <span className="academic-row-icon" aria-hidden="true">
            <Library className="h-4 w-4" />
          </span>
          <div>
            <h3 id="academic-library-mini-title" className="academic-section-title">
              文献库
            </h3>
            <p className="academic-meta">
              待读 {library.to_read} · 在读 {library.reading} · 已读 {library.read} · 已引用 {library.cited}
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onGoLibrary}>
          整理文献库 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </section>
    </div>
  )
}
