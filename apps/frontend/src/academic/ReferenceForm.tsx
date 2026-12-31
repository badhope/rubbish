import { useState, type FormEvent } from 'react'
import { Loader2, Sparkles } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { REFERENCE_STATUSES } from './constants'
import { academicErrorMessage } from './errors'
import { lookupReference } from './agentApi'
import type {
  AcademicProject,
  AcademicReference,
  AcademicReferenceDraft,
  ReferenceStatus,
} from './types'

interface ReferenceFormProps {
  initial?: AcademicReference
  projects?: AcademicProject[]
  onSubmit: (draft: AcademicReferenceDraft) => Promise<unknown> | unknown
  onCancel?: () => void
}

export function ReferenceForm({ initial, projects = [], onSubmit, onCancel }: ReferenceFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [authors, setAuthors] = useState(initial?.authors ?? '')
  const [venue, setVenue] = useState(initial?.venue ?? '')
  const [year, setYear] = useState(initial?.year ? String(initial.year) : '')
  const [doi, setDoi] = useState(initial?.doi ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const [status, setStatus] = useState<ReferenceStatus>(initial?.status ?? 'to_read')
  const [projectId, setProjectId] = useState(initial?.project_id ? String(initial.project_id) : '')
  const [rating, setRating] = useState(initial?.rating ? String(initial.rating) : '')
  const [tags, setTags] = useState(initial?.tags ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [lookupNote, setLookupNote] = useState<string | null>(null)

  const handleLookup = async () => {
    if (!doi.trim() && title.trim().length < 3) {
      setLookupNote('先填写 DOI 或至少 3 个字符的标题，再自动补全')
      return
    }
    setLookingUp(true)
    setLookupNote(null)
    try {
      const res = await lookupReference({ doi: doi.trim(), title: title.trim() })
      if (!res.found || !res.reference) {
        setLookupNote(res.reason ?? '没有查到对应文献，可以手动填写')
        return
      }
      const r = res.reference
      if (r.title) setTitle(r.title)
      if (r.authors) setAuthors(r.authors)
      if (r.venue) setVenue(r.venue)
      if (r.year) setYear(String(r.year))
      if (r.doi) setDoi(r.doi)
      if (r.url) setUrl(r.url)
      setLookupNote(`已从 ${res.source === 'openalex' ? 'OpenAlex' : 'Crossref'} 回填，可继续手动修改`)
    } catch {
      setLookupNote('元数据服务暂时不可用，不影响手动保存')
    } finally {
      setLookingUp(false)
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('文献标题不能为空')
      return
    }
    let parsedYear: number | null = null
    if (year.trim()) {
      parsedYear = Number(year)
      if (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > 2100) {
        setError('年份需要在 1000 到 2100 之间')
        return
      }
    }
    const cleanUrl = url.trim()
    if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
      setError('链接需要以 http:// 或 https:// 开头')
      return
    }
    const draft: AcademicReferenceDraft = {
      title: cleanTitle,
      authors: authors.trim(),
      venue: venue.trim(),
      year: parsedYear,
      doi: doi.trim() || null,
      url: cleanUrl || null,
      status,
      project_id: projectId ? Number(projectId) : null,
      rating: rating ? Number(rating) : null,
      notes: notes.trim() || null,
      tags: tags.trim() || null,
    }
    setSubmitting(true)
    try {
      await onSubmit(draft)
      if (!initial) {
        setTitle('')
        setAuthors('')
        setVenue('')
        setYear('')
        setDoi('')
        setUrl('')
        setStatus('to_read')
        setProjectId('')
        setRating('')
        setTags('')
        setNotes('')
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
        <span className="academic-label">文献标题</span>
        <Input
          value={title}
          maxLength={240}
          placeholder="必填：论文、书章或报告题名"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-title">
        <span className="academic-label">作者</span>
        <Input
          value={authors}
          maxLength={240}
          placeholder="多位作者用分号分隔"
          onChange={(e) => setAuthors(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-project">
        <span className="academic-label">期刊 / 会议 / 出版社</span>
        <Input
          value={venue}
          maxLength={160}
          placeholder="例如：图书情报工作"
          onChange={(e) => setVenue(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-metric">
        <span className="academic-label">年份</span>
        <Input
          type="number"
          inputMode="numeric"
          min={1000}
          max={2100}
          placeholder="2026"
          value={year}
          onChange={(e) => setYear(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-project">
        <span className="academic-label">DOI</span>
        <Input
          value={doi}
          maxLength={120}
          placeholder="10.xxxx/xxxx"
          onChange={(e) => setDoi(e.target.value)}
        />
        <Button type="button" variant="outline" size="sm" className="mt-1.5 w-fit" disabled={lookingUp} onClick={() => void handleLookup()}>
          {lookingUp ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
          按 DOI / 标题自动补全
        </Button>
        {lookupNote && <span className="mt-1 block text-xs text-muted-foreground">{lookupNote}</span>}
      </label>
      <label className="academic-field academic-field-project">
        <span className="academic-label">链接</span>
        <Input
          type="url"
          value={url}
          maxLength={500}
          placeholder="https://..."
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-kind">
        <span className="academic-label">阅读状态</span>
        <select
          className="academic-select"
          value={status}
          onChange={(e) => setStatus(e.target.value as ReferenceStatus)}
        >
          {REFERENCE_STATUSES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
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
      <label className="academic-field academic-field-kind">
        <span className="academic-label">评分</span>
        <select
          className="academic-select"
          value={rating}
          onChange={(e) => setRating(e.target.value)}
        >
          <option value="">不评分</option>
          {[5, 4, 3, 2, 1].map((score) => (
            <option key={score} value={score}>
              {'★'.repeat(score)} {score} 星
            </option>
          ))}
        </select>
      </label>
      <label className="academic-field academic-field-note">
        <span className="academic-label">标签</span>
        <Input
          value={tags}
          maxLength={160}
          placeholder="逗号分隔，例如：引文,综述"
          onChange={(e) => setTags(e.target.value)}
        />
      </label>
      <label className="academic-field academic-field-title">
        <span className="academic-label">阅读笔记</span>
        <Input
          value={notes}
          maxLength={500}
          placeholder="可选：记下核心结论或可引用的段落"
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <div className="academic-form-actions">
        <Button type="submit" disabled={submitting}>
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {initial ? '保存修改' : '收进文献库'}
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
