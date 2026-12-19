import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Check, ClipboardCheck, Copy, Loader2, Quote, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatCitation } from './api'
import { CITATION_STYLES, SUBMISSION_CHECKLIST } from './constants'
import { academicErrorMessage } from './errors'
import type { AcademicReference, CitationResult, CitationStyle } from './types'

const CHECKLIST_KEY = 'rubbish.academic.checklist.v1'

function loadChecklist(): boolean[] {
  try {
    const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(CHECKLIST_KEY)
    if (!raw) return SUBMISSION_CHECKLIST.map(() => false)
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return SUBMISSION_CHECKLIST.map(() => false)
    return SUBMISSION_CHECKLIST.map((_, index) => parsed[index] === true)
  } catch {
    return SUBMISSION_CHECKLIST.map(() => false)
  }
}

function saveChecklist(checked: boolean[]): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(CHECKLIST_KEY, JSON.stringify(checked))
    }
  } catch {
    // 本地存储被禁用时清单只在本次会话里保留，不影响引用工具。
  }
}

export function ToolsView({ seed }: { seed?: AcademicReference | null }) {
  const [style, setStyle] = useState<CitationStyle>('gbt7714')
  const [title, setTitle] = useState(seed?.title ?? '')
  const [authors, setAuthors] = useState(seed?.authors ?? '')
  const [venue, setVenue] = useState(seed?.venue ?? '')
  const [year, setYear] = useState(seed?.year ? String(seed.year) : '')
  const [doi, setDoi] = useState(seed?.doi ?? '')
  const [url, setUrl] = useState(seed?.url ?? '')
  const [result, setResult] = useState<CitationResult | null>(null)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [checked, setChecked] = useState<boolean[]>(loadChecklist)

  const citeMut = useMutation({
    mutationFn: formatCitation,
    onSuccess: (data) => {
      setResult(data)
      setDirty(false)
      setError(null)
    },
    onError: (err) => {
      setError(academicErrorMessage(err, '引用没有生成成功，请检查填写内容'))
      setResult(null)
    },
  })

  const touch = () => setDirty(true)

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('题名不能为空')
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
    citeMut.mutate({
      style,
      title: cleanTitle,
      authors: authors.trim(),
      venue: venue.trim(),
      year: parsedYear,
      doi: doi.trim(),
      url: cleanUrl,
    })
  }

  const copyCitation = async () => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.citation)
      toast.success('引用已复制')
    } catch {
      toast.error('浏览器没有允许自动复制，请手动选中文本复制')
    }
  }

  const toggleChecklist = (index: number) => {
    setChecked((prev) => {
      const next = prev.map((value, i) => (i === index ? !value : value))
      saveChecklist(next)
      return next
    })
  }

  const resetChecklist = () => {
    const next = SUBMISSION_CHECKLIST.map(() => false)
    setChecked(next)
    saveChecklist(next)
  }

  const doneCount = checked.filter(Boolean).length

  return (
    <div className="academic-tools-grid">
      <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-citation-title">
        <div className="academic-section-head">
          <div>
            <span className="academic-kicker">引用格式工坊</span>
            <h3 id="academic-citation-title" className="academic-section-title">
              按你填写的元数据排一条规范引用
            </h3>
          </div>
          <span className="academic-section-hint">本地固定规则生成，不编造作者与期刊</span>
        </div>

        <div className="academic-kind-switch mb-4" role="tablist" aria-label="引用格式">
          {CITATION_STYLES.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={style === item.value}
              className={style === item.value ? 'is-active' : undefined}
              onClick={() => {
                setStyle(item.value)
                touch()
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <form className="academic-form" onSubmit={handleSubmit} noValidate>
          <label className="academic-field academic-field-title">
            <span className="academic-label">题名</span>
            <Input
              value={title}
              maxLength={240}
              placeholder="文献或书的完整题名"
              onChange={(e) => {
                setTitle(e.target.value)
                touch()
              }}
            />
          </label>
          <label className="academic-field academic-field-title">
            <span className="academic-label">作者</span>
            <Input
              value={authors}
              maxLength={240}
              placeholder="多位作者用分号分隔"
              onChange={(e) => {
                setAuthors(e.target.value)
                touch()
              }}
            />
          </label>
          <label className="academic-field academic-field-project">
            <span className="academic-label">期刊 / 会议 / 出版社</span>
            <Input
              value={venue}
              maxLength={160}
              placeholder="例如：图书情报工作"
              onChange={(e) => {
                setVenue(e.target.value)
                touch()
              }}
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
              onChange={(e) => {
                setYear(e.target.value)
                touch()
              }}
            />
          </label>
          <label className="academic-field academic-field-project">
            <span className="academic-label">DOI</span>
            <Input
              value={doi}
              maxLength={120}
              placeholder="10.xxxx/xxxx"
              onChange={(e) => {
                setDoi(e.target.value)
                touch()
              }}
            />
          </label>
          <label className="academic-field academic-field-project">
            <span className="academic-label">链接</span>
            <Input
              type="url"
              value={url}
              maxLength={500}
              placeholder="https://..."
              onChange={(e) => {
                setUrl(e.target.value)
                touch()
              }}
            />
          </label>
          <div className="academic-form-actions">
            <Button type="submit" disabled={citeMut.isPending}>
              {citeMut.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Quote className="h-4 w-4" aria-hidden="true" />
              )}
              生成引用
            </Button>
          </div>
          {error && (
            <p className="academic-form-error" role="alert">
              {error}
            </p>
          )}
        </form>

        <div className="academic-citation-box" aria-live="polite">
          {result ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="academic-pill is-primary">{result.style_label}</span>
                <Button type="button" variant="outline" size="xs" onClick={() => void copyCitation()}>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  复制引用
                </Button>
              </div>
              <p className="academic-citation-output">{result.citation}</p>
              {dirty && (
                <p className="text-xs text-muted-foreground">上面的信息有改动，重新生成后才是最新结果。</p>
              )}
            </>
          ) : (
            <p className="academic-empty-inline !py-2">
              填好题名与作者等信息后点「生成引用」，结果会出现在这里。
            </p>
          )}
        </div>
        <p className="academic-section-hint mt-3">
          工具只按你填写的元数据排版，不联网补全作者或 DOI；定稿前请回到原文逐条核对。
        </p>
      </section>

      <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-checklist-title">
        <div className="academic-section-head">
          <div>
            <span className="academic-kicker">投稿前自查</span>
            <h3 id="academic-checklist-title" className="academic-section-title">
              交出去之前，再对一遍
            </h3>
          </div>
          <span className="academic-section-hint">
            {doneCount}/{SUBMISSION_CHECKLIST.length} 已确认
          </span>
        </div>
        <div className="academic-progress mb-4" aria-hidden="true">
          <span style={{ width: `${(doneCount / SUBMISSION_CHECKLIST.length) * 100}%` }} />
        </div>
        <ul className="academic-checklist">
          {SUBMISSION_CHECKLIST.map((label, index) => {
            const inputId = `academic-checklist-${index}`
            return (
              <li key={label}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked[index]}
                  id={inputId}
                  className={`academic-checklist-item${checked[index] ? ' is-checked' : ''}`}
                  onClick={() => toggleChecklist(index)}
                >
                  <span className="academic-checklist-box" aria-hidden="true">
                    {checked[index] && <Check className="h-3.5 w-3.5" />}
                  </span>
                  <span>{label}</span>
                </button>
              </li>
            )
          })}
        </ul>
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            <ClipboardCheck className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
            清单只保存在当前浏览器
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={resetChecklist} disabled={doneCount === 0}>
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            重置
          </Button>
        </div>
      </section>
    </div>
  )
}
