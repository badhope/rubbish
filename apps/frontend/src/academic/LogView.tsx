import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { NotebookPen, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  createActivity,
  deleteActivity,
  fetchActivities,
  fetchProjects,
  updateActivity,
} from './api'
import { ActivityForm } from './ActivityForm'
import { ACTIVITY_KINDS } from './constants'
import {
  currentMonthString,
  formatDateCN,
  formatMinutes,
  formatMonthLabel,
  formatNumber,
  formatRefs,
  formatWords,
} from './format'
import type { AcademicActivityDraft } from './types'

export function LogView() {
  const qc = useQueryClient()
  const [month, setMonth] = useState(currentMonthString())
  const [kind, setKind] = useState('all')
  const [projectFilter, setProjectFilter] = useState('all')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const projects = useQuery({
    queryKey: ['academic', 'projects'],
    queryFn: fetchProjects,
    staleTime: 30_000,
  })
  const activities = useQuery({
    queryKey: ['academic', 'activities', month, kind, projectFilter],
    queryFn: () =>
      fetchActivities({
        month: month || undefined,
        kind: kind === 'all' ? undefined : kind,
        project_id: projectFilter === 'all' ? undefined : Number(projectFilter),
      }),
    staleTime: 10_000,
  })

  const createMut = useMutation({
    mutationFn: createActivity,
    onSuccess: (created) => {
      const createdMonth = created.date.slice(0, 7)
      if (month && createdMonth !== month) {
        toast.success(`记下了；这条在 ${formatMonthLabel(createdMonth)}，切到那个月可以看到`)
      } else {
        toast.success('记下了')
      }
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const updateMut = useMutation({
    mutationFn: ({ id, draft }: { id: number; draft: AcademicActivityDraft }) =>
      updateActivity(id, draft),
    onSuccess: () => {
      toast.success('改好了')
      setEditingId(null)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const deleteMut = useMutation({
    mutationFn: deleteActivity,
    onSuccess: () => {
      toast.success('删掉了')
      setConfirmDeleteId(null)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
    onError: () => toast.error('没删掉，稍后再试一次'),
  })

  const projectList = projects.data?.items ?? []
  const projectName = (id: number | null) =>
    id ? projectList.find((project) => project.id === id)?.title ?? '未命名项目' : null
  const items = activities.data?.items ?? []
  const summary = activities.data?.summary
  const hasFilter = Boolean(month) || kind !== 'all' || projectFilter !== 'all'

  return (
    <div className="space-y-5">
      <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-log-new-title">
        <div className="academic-section-head">
          <div>
            <span className="academic-kicker">记一条</span>
            <h3 id="academic-log-new-title" className="academic-section-title">
              这一段研究花在了哪里
            </h3>
          </div>
          <span className="academic-section-hint">时长、字数、文献篇数至少填一项</span>
        </div>
        <ActivityForm
          projects={projectList}
          busy={createMut.isPending}
          onSubmit={async (draft) => {
            await createMut.mutateAsync(draft)
            const createdMonth = draft.date.slice(0, 7)
            if (month && createdMonth !== month) setMonth(createdMonth)
          }}
        />
      </section>

      <section className="academic-card overflow-hidden" aria-labelledby="academic-log-list-title">
        <div className="academic-toolbar">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="academic-log-list-title" className="sr-only">
              研究日志列表
            </h3>
            <label className="sr-only" htmlFor="academic-log-month">
              选择月份
            </label>
            <Input
              id="academic-log-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="h-9 w-[9.5rem]"
            />
            {month ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setMonth('')}>
                看全部月份
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setMonth(currentMonthString())}
              >
                回到本月
              </Button>
            )}
            <label className="sr-only" htmlFor="academic-log-kind">
              按类型筛选
            </label>
            <select
              id="academic-log-kind"
              className="academic-select h-9 w-auto"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="all">全部类型</option>
              {ACTIVITY_KINDS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor="academic-log-project">
              按项目筛选
            </label>
            <select
              id="academic-log-project"
              className="academic-select h-9 w-auto max-w-[12rem]"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
            >
              <option value="all">全部项目</option>
              {projectList.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
            </select>
            {hasFilter && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMonth(currentMonthString())
                  setKind('all')
                  setProjectFilter('all')
                }}
              >
                清空筛选
              </Button>
            )}
          </div>
          {summary && (
            <div className="academic-toolbar-summary">
              <span>
                <strong>{formatNumber(summary.count)}</strong> 条
              </span>
              <span>
                时长 <strong>{formatMinutes(summary.minutes)}</strong>
              </span>
              <span>
                字数 <strong>{formatWords(summary.words)}</strong>
              </span>
              <span>
                文献 <strong>{formatRefs(summary.refs)}</strong>
              </span>
            </div>
          )}
        </div>

        {activities.isLoading ? (
          <div className="p-5">
            <LoadingSkeleton rows={4} />
          </div>
        ) : activities.isError ? (
          <div className="p-5">
            <ErrorState message="研究日志没加载出来" onRetry={() => void activities.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <p className="academic-empty-block">
            <NotebookPen className="h-6 w-6" aria-hidden="true" />
            {hasFilter ? '这个筛选条件下还没有记录。' : '还没有研究记录。从上面记下第一条开始。'}
          </p>
        ) : (
          <ul className="academic-list">
            {items.map((item) => (
              <li key={item.id}>
                {editingId === item.id ? (
                  <div className="academic-edit-row">
                    <div className="academic-section-head">
                      <div>
                        <span className="academic-kicker">修改记录</span>
                        <h4 className="academic-section-title">{item.title}</h4>
                      </div>
                    </div>
                    <ActivityForm
                      initial={item}
                      projects={projectList}
                      busy={updateMut.isPending}
                      onSubmit={(draft) => updateMut.mutateAsync({ id: item.id, draft })}
                      onCancel={() => setEditingId(null)}
                    />
                  </div>
                ) : (
                  <div className="academic-row">
                    <div className="academic-row-main">
                      <span className="academic-row-icon" aria-hidden="true">
                        <NotebookPen className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="academic-row-title">{item.title}</p>
                        <p className="academic-meta">
                          {formatDateCN(item.date)} · {item.kind}
                          {projectName(item.project_id) ? ` · ${projectName(item.project_id)}` : ''}
                        </p>
                        {item.note && <p className="academic-row-note">{item.note}</p>}
                      </div>
                    </div>
                    <div className="academic-row-side">
                      <span className="academic-metric-chip">
                        <strong>{item.minutes > 0 ? formatMinutes(item.minutes) : '未记时长'}</strong>
                      </span>
                      {item.words > 0 && (
                        <span className="academic-metric-chip">{formatWords(item.words)}</span>
                      )}
                      {item.refs > 0 && (
                        <span className="academic-metric-chip">{formatRefs(item.refs)}</span>
                      )}
                    </div>
                    {confirmDeleteId === item.id ? (
                      <div className="academic-row-actions">
                        <span className="text-xs text-destructive">确认删除？</span>
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          disabled={deleteMut.isPending}
                          onClick={() => deleteMut.mutate(item.id)}
                        >
                          确认
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <div className="academic-row-actions">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`编辑「${item.title}」`}
                          onClick={() => {
                            setEditingId(item.id)
                            setConfirmDeleteId(null)
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`删除「${item.title}」`}
                          onClick={() => setConfirmDeleteId(item.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
