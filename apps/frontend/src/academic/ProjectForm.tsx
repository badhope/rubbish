import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PROJECT_KINDS, PROJECT_STAGES } from './constants'
import { academicErrorMessage } from './errors'
import type { AcademicProject, AcademicProjectDraft, ProjectKind, ProjectStage } from './types'

interface ProjectFormProps {
  initial?: AcademicProject
  onSubmit: (draft: AcademicProjectDraft) => Promise<unknown> | unknown
  onCancel?: () => void
}

export function ProjectForm({ initial, onSubmit, onCancel }: ProjectFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [field, setField] = useState(initial?.field ?? '')
  const [kind, setKind] = useState<ProjectKind>(initial?.kind ?? '论文')
  const [stage, setStage] = useState<ProjectStage>(initial?.stage ?? '选题')
  const [progress, setProgress] = useState(initial?.progress ?? 0)
  const [dueDate, setDueDate] = useState(initial?.due_date ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('项目名称不能为空')
      return
    }
    const draft: AcademicProjectDraft = {
      title: cleanTitle,
      field: field.trim() || '综合研究',
      kind,
      stage,
      progress: Math.min(100, Math.max(0, Math.round(progress))),
      due_date: dueDate || null,
    }
    setSubmitting(true)
    try {
      await onSubmit(draft)
      if (!initial) {
        setTitle('')
        setField('')
        setKind('论文')
        setStage('选题')
        setProgress(0)
        setDueDate('')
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
        <span className="academic-label">项目名称</span>
        <Input
          value={title}
          maxLength={120}
          placeholder="例如：数字人文引文网络研究"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-project">
        <span className="academic-label">研究方向</span>
        <Input
          value={field}
          maxLength={60}
          placeholder="默认：综合研究"
          onChange={(e) => setField(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-kind">
        <span className="academic-label">类型</span>
        <select
          className="academic-select"
          value={kind}
          onChange={(e) => setKind(e.target.value as ProjectKind)}
        >
          {PROJECT_KINDS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-kind">
        <span className="academic-label">阶段</span>
        <select
          className="academic-select"
          value={stage}
          onChange={(e) => {
            const next = e.target.value as ProjectStage
            setStage(next)
            if (next === '已发表' || next === '结项') setProgress(100)
          }}
        >
          {PROJECT_STAGES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-metric">
        <span className="academic-label">进度（%）</span>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          value={progress}
          onChange={(e) => setProgress(Number(e.target.value) || 0)}
        />
      </label>
      <label className="academic-field academic-field-date">
        <span className="academic-label">截止日</span>
        <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      </label>
      <div className="academic-form-actions">
        <Button type="submit" disabled={submitting}>
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {initial ? '保存修改' : '添加项目'}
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
