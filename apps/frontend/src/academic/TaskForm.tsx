import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TASK_KINDS, TASK_PRIORITIES, TASK_STATUSES } from './constants'
import { academicErrorMessage } from './errors'
import type {
  AcademicProject,
  AcademicTask,
  AcademicTaskDraft,
  TaskKind,
  TaskPriority,
  TaskStatus,
} from './types'

interface TaskFormProps {
  initial?: AcademicTask
  projects?: AcademicProject[]
  onSubmit: (draft: AcademicTaskDraft) => Promise<unknown> | unknown
  onCancel?: () => void
}

export function TaskForm({ initial, projects = [], onSubmit, onCancel }: TaskFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [kind, setKind] = useState<TaskKind>(initial?.kind ?? '写作')
  const [projectId, setProjectId] = useState(initial?.project_id ? String(initial.project_id) : '')
  const [dueDate, setDueDate] = useState(initial?.due_date ?? '')
  const [priority, setPriority] = useState<TaskPriority>(initial?.priority ?? 'medium')
  const [status, setStatus] = useState<TaskStatus>(initial?.status ?? 'todo')
  const [note, setNote] = useState(initial?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('待办标题不能为空')
      return
    }
    const draft: AcademicTaskDraft = {
      title: cleanTitle,
      kind,
      project_id: projectId ? Number(projectId) : null,
      due_date: dueDate || null,
      priority,
      status,
      note: note.trim() || null,
    }
    setSubmitting(true)
    try {
      await onSubmit(draft)
      if (!initial) {
        setTitle('')
        setNote('')
        setDueDate('')
        setKind('写作')
        setPriority('medium')
        setStatus('todo')
      }
    } catch (err) {
      setError(academicErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="academic-form" onSubmit={handleSubmit} noValidate>
      <label className="academic-field academic-field-title">
        <span className="academic-label">待办事项</span>
        <Input
          value={title}
          maxLength={160}
          placeholder="例如：周五前交出摘要修订稿"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-kind">
        <span className="academic-label">类型</span>
        <select
          className="academic-select"
          value={kind}
          onChange={(e) => setKind(e.target.value as TaskKind)}
        >
          {TASK_KINDS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-project">
        <span className="academic-label">关联项目</span>
        <select
          className="academic-select"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          <option value="">不关联项目</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.title}
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-date">
        <span className="academic-label">截止日</span>
        <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      </label>
      <label className="academic-field academic-field-kind">
        <span className="academic-label">优先级</span>
        <select
          className="academic-select"
          value={priority}
          onChange={(e) => setPriority(e.target.value as TaskPriority)}
        >
          {TASK_PRIORITIES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-kind">
        <span className="academic-label">状态</span>
        <select
          className="academic-select"
          value={status}
          onChange={(e) => setStatus(e.target.value as TaskStatus)}
        >
          {TASK_STATUSES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-note">
        <span className="academic-label">备注</span>
        <Input
          value={note}
          maxLength={300}
          placeholder="可选：补充要求或链接"
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="academic-form-actions">
        <Button type="submit" disabled={submitting}>
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {initial ? '保存修改' : '添加待办'}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={submitting}>
            取消
          </Button>
        )}
      </div>
      {error && (
        <p className="academic-form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
