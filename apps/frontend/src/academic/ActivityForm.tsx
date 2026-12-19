import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ACTIVITY_KINDS } from './constants'
import { academicErrorMessage } from './errors'
import { todayString } from './format'
import type { AcademicActivity, AcademicActivityDraft, AcademicProject, ActivityKind } from './types'

interface ActivityFormProps {
  initial?: AcademicActivity
  projects?: AcademicProject[]
  compact?: boolean
  busy?: boolean
  onSubmit: (draft: AcademicActivityDraft) => Promise<unknown> | unknown
  onCancel?: () => void
}

function toNumber(value: string, max: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.min(Math.round(parsed), max)
}

export function ActivityForm({
  initial,
  projects = [],
  compact = false,
  busy = false,
  onSubmit,
  onCancel,
}: ActivityFormProps) {
  const [date, setDate] = useState(initial?.date ?? todayString())
  const [kind, setKind] = useState<ActivityKind>(initial?.kind ?? '阅读')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [projectId, setProjectId] = useState(initial?.project_id ? String(initial.project_id) : '')
  const [minutes, setMinutes] = useState(initial?.minutes ? String(initial.minutes) : '')
  const [words, setWords] = useState(initial?.words ? String(initial.words) : '')
  const [refs, setRefs] = useState(initial?.refs ? String(initial.refs) : '')
  const [note, setNote] = useState(initial?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('先写一句这条记录做了什么')
      return
    }
    const draft: AcademicActivityDraft = {
      date,
      title: cleanTitle,
      kind,
      project_id: projectId ? Number(projectId) : null,
      minutes: toNumber(minutes, 1440),
      words: toNumber(words, 2_000_000),
      refs: toNumber(refs, 10_000),
      note: note.trim() || null,
    }
    if (draft.minutes === 0 && draft.words === 0 && draft.refs === 0) {
      setError('时长、字数、篇数至少填写一项')
      return
    }
    setSubmitting(true)
    try {
      await onSubmit(draft)
      if (!initial) {
        setTitle('')
        setMinutes('')
        setWords('')
        setRefs('')
        setNote('')
      }
    } catch (err) {
      setError(academicErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const pending = busy || submitting

  return (
    <form className={`academic-form${compact ? ' is-compact' : ''}`} onSubmit={handleSubmit} noValidate>
      <label className="academic-field academic-field-date">
        <span className="academic-label">日期</span>
        <Input type="date" value={date} max={todayString()} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="academic-field academic-field-kind">
        <span className="academic-label">类型</span>
        <select
          className="academic-select"
          value={kind}
          onChange={(e) => setKind(e.target.value as ActivityKind)}
        >
          {ACTIVITY_KINDS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-title">
        <span className="academic-label">今天做了什么</span>
        <Input
          value={title}
          maxLength={120}
          placeholder="例如：精读综述、写引言初稿"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-project">
        <span className="academic-label">归入项目</span>
        <select
          className="academic-select"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          <option value="">不归入项目</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.title}
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-metric">
        <span className="academic-label">时长（分钟）</span>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={1440}
          placeholder="0"
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-metric">
        <span className="academic-label">字数</span>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={2_000_000}
          placeholder="0"
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-metric">
        <span className="academic-label">文献（篇）</span>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={10_000}
          placeholder="0"
          value={refs}
          onChange={(e) => setRefs(e.target.value)}
        />
      </label>
      {!compact && (
        <label className="academic-field academic-field-note">
          <span className="academic-label">备注</span>
          <Input
            value={note}
            maxLength={300}
            placeholder="可选：记下卡点或下一步"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      )}
      <div className="academic-form-actions">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {initial ? '保存修改' : '记下这一条'}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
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
