import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, CheckCircle2, Circle, ClipboardCheck, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import {
  createTask,
  deleteTask,
  fetchProjects,
  fetchTasks,
  updateTask,
  updateTaskStatus,
} from './api'
import { TASK_STATUSES } from './constants'
import { formatDueLabel, priorityLabel } from './format'
import { TaskForm } from './TaskForm'
import type { AcademicTaskDraft, TaskStatus } from './types'

type TaskFilter = 'open' | 'all' | 'done'

const FILTERS: { value: TaskFilter; label: string }[] = [
  { value: 'open', label: '未完成' },
  { value: 'all', label: '全部' },
  { value: 'done', label: '已完成' },
]

export function TasksView() {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<TaskFilter>('open')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const projects = useQuery({
    queryKey: ['academic', 'projects'],
    queryFn: fetchProjects,
    staleTime: 30_000,
  })
  const tasks = useQuery({
    queryKey: ['academic', 'tasks', filter],
    queryFn: () => fetchTasks({ status: filter }),
    staleTime: 10_000,
  })

  const createMut = useMutation({
    mutationFn: createTask,
    onSuccess: (created) => {
      if (filter === 'done' && created.status !== 'done') setFilter('open')
      toast.success('待办加好了')
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const updateMut = useMutation({
    mutationFn: ({ id, draft }: { id: number; draft: AcademicTaskDraft }) => updateTask(id, draft),
    onSuccess: () => {
      toast.success('改好了')
      setEditingId(null)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const statusMut = useMutation({
    mutationFn: ({ task, status }: { task: Parameters<typeof updateTaskStatus>[0]; status: TaskStatus }) =>
      updateTaskStatus(task, status),
    onSuccess: (updated) => {
      toast.success(updated.status === 'done' ? '这件事做完了' : `状态改为「${TASK_STATUSES.find((item) => item.value === updated.status)?.label ?? updated.status}」`)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
    onError: () => toast.error('状态没改成，稍后再试一次'),
  })
  const deleteMut = useMutation({
    mutationFn: deleteTask,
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
  const items = tasks.data?.items ?? []
  const stats = tasks.data?.stats

  return (
    <div className="space-y-5">
      <div className="academic-stat-grid">
        <div className="academic-card academic-stat-card">
          <span className="academic-stat-label">待开始</span>
          <strong>{stats?.todo ?? 0}</strong>
        </div>
        <div className="academic-card academic-stat-card">
          <span className="academic-stat-label">进行中</span>
          <strong>{stats?.doing ?? 0}</strong>
        </div>
        <div className="academic-card academic-stat-card">
          <span className="academic-stat-label">已完成</span>
          <strong>{stats?.done ?? 0}</strong>
        </div>
        <div className="academic-card academic-stat-card">
          <span className="academic-stat-label">已超期</span>
          <strong className={stats && stats.overdue > 0 ? 'text-destructive' : undefined}>
            {stats?.overdue ?? 0}
          </strong>
        </div>
      </div>

      <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-task-new-title">
        <div className="academic-section-head">
          <div>
            <span className="academic-kicker">加一条</span>
            <h3 id="academic-task-new-title" className="academic-section-title">
              把下一步写成能勾掉的事
            </h3>
          </div>
          <span className="academic-section-hint">投稿、修回、阅读、审稿，都可以排进来</span>
        </div>
        <TaskForm
          projects={projectList}
          onSubmit={(draft) => {
            const run = createMut.mutateAsync(draft)
            return run
          }}
        />
      </section>

      <section className="academic-card overflow-hidden" aria-labelledby="academic-task-list-title">
        <div className="academic-toolbar">
          <div className="academic-kind-switch" role="tablist" aria-label="待办筛选">
            {FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={filter === item.value}
                className={filter === item.value ? 'is-active' : undefined}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <span id="academic-task-list-title" className="text-xs text-muted-foreground">
            当前显示 {items.length} 条
          </span>
        </div>

        {tasks.isLoading ? (
          <div className="p-5">
            <LoadingSkeleton rows={4} />
          </div>
        ) : tasks.isError ? (
          <div className="p-5">
            <ErrorState message="待办列表没加载出来" onRetry={() => void tasks.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <p className="academic-empty-block">
            <ClipboardCheck className="h-6 w-6" aria-hidden="true" />
            {filter === 'done'
              ? '还没有做完的事项。'
              : filter === 'open'
                ? '没有未完成的待办。可以松口气，也可以安排下一篇。'
                : '还没有待办，从上面加一条开始。'}
          </p>
        ) : (
          <ul className="academic-list">
            {items.map((task) => {
              const due = formatDueLabel(task.due_date)
              const done = task.status === 'done'
              return (
                <li key={task.id}>
                  {editingId === task.id ? (
                    <div className="academic-edit-row">
                      <div className="academic-section-head">
                        <div>
                          <span className="academic-kicker">修改待办</span>
                          <h4 className="academic-section-title">{task.title}</h4>
                        </div>
                      </div>
                      <TaskForm
                        initial={task}
                        projects={projectList}
                        onSubmit={(draft) => updateMut.mutateAsync({ id: task.id, draft })}
                        onCancel={() => setEditingId(null)}
                      />
                    </div>
                  ) : (
                    <div className="academic-row">
                      <div className="academic-row-main">
                        <button
                          type="button"
                          className={`academic-check-button${done ? ' is-done' : ''}`}
                          aria-label={done ? `把「${task.title}」放回待办` : `把「${task.title}」标记为完成`}
                          aria-pressed={done}
                          disabled={statusMut.isPending}
                          onClick={() => statusMut.mutate({ task, status: done ? 'todo' : 'done' })}
                        >
                          {done ? (
                            <CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />
                          ) : (
                            <Circle className="h-4.5 w-4.5" aria-hidden="true" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className={`academic-row-title${done ? ' line-through opacity-65' : ''}`}>
                            {task.title}
                          </p>
                          <p className="academic-meta">
                            {task.kind} · {priorityLabel(task.priority)}
                            {projectName(task.project_id) ? ` · ${projectName(task.project_id)}` : ''}
                          </p>
                          {task.note && <p className="academic-row-note">{task.note}</p>}
                        </div>
                      </div>
                      <div className="academic-row-side">
                        {due && !done && (
                          <span
                            className={`academic-pill ${due.tone === 'danger' ? 'is-danger' : due.tone === 'warn' ? 'is-warn' : 'is-muted'}`}
                          >
                            <CalendarDays className="h-3 w-3" aria-hidden="true" />
                            {due.text}
                          </span>
                        )}
                        <label className="sr-only" htmlFor={`task-status-${task.id}`}>
                          修改「{task.title}」状态
                        </label>
                        <select
                          id={`task-status-${task.id}`}
                          className="academic-select h-8 w-auto text-xs"
                          value={task.status}
                          disabled={statusMut.isPending}
                          onChange={(e) =>
                            statusMut.mutate({ task, status: e.target.value as TaskStatus })
                          }
                        >
                          {TASK_STATUSES.map((item) => (
                            <option key={item.value} value={item.value}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      {confirmDeleteId === task.id ? (
                        <div className="academic-row-actions">
                          <span className="text-xs text-destructive">确认删除？</span>
                          <Button
                            type="button"
                            variant="destructive"
                            size="xs"
                            disabled={deleteMut.isPending}
                            onClick={() => deleteMut.mutate(task.id)}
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
                            aria-label={`编辑待办「${task.title}」`}
                            onClick={() => {
                              setEditingId(task.id)
                              setConfirmDeleteId(null)
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`删除待办「${task.title}」`}
                            onClick={() => setConfirmDeleteId(task.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
