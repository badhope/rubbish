import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, FolderKanban, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import { createProject, deleteProject, fetchProjects, updateProject } from './api'
import { ProjectForm } from './ProjectForm'
import { formatDueLabel, projectStageTone } from './format'
import type { AcademicProjectDraft } from './types'

export function ProjectsView() {
  const qc = useQueryClient()
  const [editingId, setEditingId] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const projects = useQuery({
    queryKey: ['academic', 'projects'],
    queryFn: fetchProjects,
    staleTime: 20_000,
  })

  const createMut = useMutation({
    mutationFn: createProject,
    onSuccess: () => {
      toast.success('项目立起来了')
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const updateMut = useMutation({
    mutationFn: ({ id, draft }: { id: number; draft: AcademicProjectDraft }) =>
      updateProject(id, draft),
    onSuccess: () => {
      toast.success('项目进度已更新')
      setEditingId(null)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const deleteMut = useMutation({
    mutationFn: deleteProject,
    onSuccess: () => {
      toast.success('项目删掉了，关联的日志、待办和文献都还留着')
      setConfirmDeleteId(null)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
    onError: () => toast.error('没删掉，稍后再试一次'),
  })

  const items = projects.data?.items ?? []

  return (
    <div className="space-y-5">
      <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-project-new-title">
        <div className="academic-section-head">
          <div>
            <span className="academic-kicker">立一个项目</span>
            <h3 id="academic-project-new-title" className="academic-section-title">
              给正在写的稿子或课题一个位置
            </h3>
          </div>
          <span className="academic-section-hint">阶段与进度随时可改，截止日留空也行</span>
        </div>
        <ProjectForm
          onSubmit={async (draft) => {
            await createMut.mutateAsync(draft)
          }}
        />
      </section>

      <section aria-labelledby="academic-project-list-title">
        <div className="academic-section-head">
          <div>
            <span className="academic-kicker">项目清单</span>
            <h3 id="academic-project-list-title" className="academic-section-title">
              共 {items.length} 个项目
            </h3>
          </div>
          <span className="academic-section-hint">删除项目不会删除已经记下的日志、待办和文献</span>
        </div>

        {projects.isLoading ? (
          <div className="academic-card p-5">
            <LoadingSkeleton rows={4} />
          </div>
        ) : projects.isError ? (
          <ErrorState message="项目列表没加载出来" onRetry={() => void projects.refetch()} />
        ) : items.length === 0 ? (
          <div className="academic-card academic-empty-block">
            <FolderKanban className="h-6 w-6" aria-hidden="true" />
            还没有项目。先在上面写下一个题目，哪怕只是一个暂定名。
          </div>
        ) : (
          <div className="academic-project-grid">
            {items.map((project) => {
              const due = formatDueLabel(project.due_date)
              const tone = projectStageTone(project.stage)
              const isEditing = editingId === project.id
              return (
                <article key={project.id} className="academic-card academic-project-card">
                  {isEditing ? (
                    <div>
                      <div className="academic-section-head">
                        <div>
                          <span className="academic-kicker">修改项目</span>
                          <h4 className="academic-section-title">{project.title}</h4>
                        </div>
                      </div>
                      <ProjectForm
                        initial={project}
                        onSubmit={(draft) => updateMut.mutateAsync({ id: project.id, draft })}
                        onCancel={() => setEditingId(null)}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="academic-meta mb-1">
                            {project.field} · {project.kind}
                          </p>
                          <h4 className="academic-row-title text-[1.02rem]">{project.title}</h4>
                        </div>
                        <span className={`academic-pill is-${tone}`}>{project.stage}</span>
                      </div>

                      <div className="mt-4">
                        <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                          <span>完成进度</span>
                          <strong className="tabular-nums text-foreground">{project.progress}%</strong>
                        </div>
                        <div
                          className="academic-progress"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={project.progress}
                          aria-label={`${project.title} 完成进度`}
                        >
                          <span style={{ width: `${Math.min(100, Math.max(0, project.progress))}%` }} />
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        {due ? (
                          <span
                            className={`text-xs ${due.tone === 'danger' ? 'font-medium text-destructive' : due.tone === 'warn' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
                          >
                            <CalendarDays className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                            {due.text}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">未设截止日</span>
                        )}
                        {confirmDeleteId === project.id ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-destructive">确认删除？</span>
                            <Button
                              type="button"
                              size="xs"
                              variant="destructive"
                              disabled={deleteMut.isPending}
                              onClick={() => deleteMut.mutate(project.id)}
                            >
                              确认
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              取消
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`编辑项目「${project.title}」`}
                              onClick={() => {
                                setEditingId(project.id)
                                setConfirmDeleteId(null)
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`删除项目「${project.title}」`}
                              onClick={() => setConfirmDeleteId(project.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
