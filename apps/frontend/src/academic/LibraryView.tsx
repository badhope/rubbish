import { useDeferredValue, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Download, ExternalLink, Pencil, Plus, Quote, Search, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  createReference,
  deleteReference,
  fetchProjects,
  fetchReferences,
  updateReference,
} from './api'
import { REFERENCE_STATUSES } from './constants'
import { formatNumber, referenceStatusLabel, todayString } from './format'
import { parseReferences, toBibTeX, toRIS } from './reference-io'
import { ReferenceForm } from './ReferenceForm'
import type {
  AcademicReference,
  AcademicReferenceDraft,
  ReferenceStatus,
} from './types'

type ReferenceFilter = 'all' | ReferenceStatus

interface LibraryViewProps {
  onCite: (reference: AcademicReference) => void
}

function toDraft(reference: AcademicReference, status = reference.status): AcademicReferenceDraft {
  return {
    title: reference.title,
    authors: reference.authors,
    venue: reference.venue,
    year: reference.year,
    doi: reference.doi,
    url: reference.url,
    status,
    project_id: reference.project_id,
    rating: reference.rating,
    notes: reference.notes,
    tags: reference.tags,
  }
}

export function LibraryView({ onCite }: LibraryViewProps) {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<ReferenceFilter>('all')
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query.trim())
  const [showCreate, setShowCreate] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [importing, setImporting] = useState(false)
  const importFileRef = useRef<HTMLInputElement | null>(null)

  const projects = useQuery({
    queryKey: ['academic', 'projects'],
    queryFn: fetchProjects,
    staleTime: 30_000,
  })
  const references = useQuery({
    queryKey: ['academic', 'references', filter, deferredQuery],
    queryFn: () =>
      fetchReferences({
        status: filter,
        q: deferredQuery || undefined,
      }),
    staleTime: 10_000,
  })

  const createMut = useMutation({
    mutationFn: createReference,
    onSuccess: () => {
      toast.success('收进文献库了')
      setShowCreate(false)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const updateMut = useMutation({
    mutationFn: ({ id, draft }: { id: number; draft: AcademicReferenceDraft }) =>
      updateReference(id, draft),
    onSuccess: () => {
      toast.success('改好了')
      setEditingId(null)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
  })
  const statusMut = useMutation({
    mutationFn: ({ reference, status }: { reference: AcademicReference; status: ReferenceStatus }) =>
      updateReference(reference.id, toDraft(reference, status)),
    onSuccess: (updated) => {
      toast.success(`标为「${referenceStatusLabel(updated.status)}」`)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
    onError: () => toast.error('状态没改成，稍后再试一次'),
  })
  const deleteMut = useMutation({
    mutationFn: deleteReference,
    onSuccess: () => {
      toast.success('删掉了')
      setConfirmDeleteId(null)
      void qc.invalidateQueries({ queryKey: ['academic'] })
    },
    onError: () => toast.error('没删掉，稍后再试一次'),
  })

  const importFile = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      toast.error('文件超过 2 MB，请拆分后再导入')
      return
    }
    setImporting(true)
    try {
      const parsed = parseReferences(await file.text())
      if (!parsed.length) {
        toast.error('没识别到 BibTeX 或 RIS 条目，请检查文件格式')
        return
      }
      const existing = references.data?.items ?? []
      const knownDois = new Set(existing.map((item) => item.doi?.toLowerCase()).filter(Boolean))
      const knownTitles = new Set(existing.map((item) => item.title.trim().toLowerCase()))
      const fresh = parsed.filter((item) => {
        if (item.doi && knownDois.has(item.doi.toLowerCase())) return false
        return !knownTitles.has(item.title.trim().toLowerCase())
      })
      const skipped = parsed.length - fresh.length
      let ok = 0
      let failed = 0
      for (const item of fresh) {
        try {
          await createReference({
            ...item,
            status: item.status ?? 'to_read',
            project_id: null,
            rating: null,
          })
          ok += 1
        } catch {
          failed += 1
        }
      }
      if (ok) {
        toast.success(
          `已导入 ${ok} 条文献${skipped ? `，跳过重复 ${skipped} 条` : ''}${failed ? `，失败 ${failed} 条` : ''}`,
        )
        void qc.invalidateQueries({ queryKey: ['academic'] })
      } else if (skipped) {
        toast.info(`没有新文献，跳过重复 ${skipped} 条`)
      } else {
        toast.error('导入失败，请稍后再试')
      }
    } catch {
      toast.error('文件读取失败，请确认是文本格式的 .bib 或 .ris 文件')
    } finally {
      setImporting(false)
    }
  }

  const exportReferences = (format: 'bib' | 'ris') => {
    if (!items.length) return
    const content = format === 'bib' ? toBibTeX(items) : toRIS(items)
    const blob = new Blob([content], {
      type: format === 'bib' ? 'application/x-bibtex;charset=utf-8' : 'application/x-research-info-systems;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `SI6-文献库-${todayString()}.${format}`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    toast.success(`已导出当前列表 ${items.length} 条文献`)
  }

  const projectList = projects.data?.items ?? []
  const projectName = (id: number | null) =>
    id ? projectList.find((project) => project.id === id)?.title ?? '未命名项目' : null
  const items = references.data?.items ?? []
  const stats = references.data?.stats

  const filterOptions: { value: ReferenceFilter; label: string; count?: number }[] = [
    { value: 'all', label: '全部', count: stats?.total },
    { value: 'to_read', label: '待读', count: stats?.to_read },
    { value: 'reading', label: '在读', count: stats?.reading },
    { value: 'read', label: '已读', count: stats?.read },
    { value: 'cited', label: '已引用', count: stats?.cited },
  ]

  return (
    <div className="space-y-5">
      {showCreate && (
        <section className="academic-card p-4 sm:p-5" aria-labelledby="academic-ref-new-title">
          <div className="academic-section-head">
            <div>
              <span className="academic-kicker">收一条文献</span>
              <h3 id="academic-ref-new-title" className="academic-section-title">
                把要读、在读或已经引用的文献记下来
              </h3>
            </div>
            <span className="academic-section-hint">题名必填，其余信息可以以后再补</span>
          </div>
          <ReferenceForm
            projects={projectList}
            onSubmit={async (draft) => {
              await createMut.mutateAsync(draft)
            }}
            onCancel={() => setShowCreate(false)}
          />
        </section>
      )}

      <section className="academic-card overflow-hidden" aria-labelledby="academic-ref-list-title">
        <div className="academic-toolbar">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="academic-ref-list-title" className="sr-only">
              文献库列表
            </h3>
            <div className="academic-kind-switch" role="tablist" aria-label="文献状态筛选">
              {filterOptions.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === item.value}
                  className={filter === item.value ? 'is-active' : undefined}
                  onClick={() => setFilter(item.value)}
                >
                  {item.label}
                  {typeof item.count === 'number' && (
                    <span className="ml-1 text-[11px] opacity-70">{formatNumber(item.count)}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <label className="sr-only" htmlFor="academic-ref-search">
                搜索文献
              </label>
              <Input
                id="academic-ref-search"
                value={query}
                maxLength={80}
                placeholder="搜标题、作者、期刊或标签"
                className="h-9 w-[14rem] pl-8"
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={importFileRef}
              type="file"
              accept=".bib,.ris,.txt,text/plain"
              className="sr-only"
              aria-label="选择 BibTeX 或 RIS 文件导入"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void importFile(file)
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={importing}
              title="支持 .bib / .ris，也可以粘贴文本"
              onClick={() => importFileRef.current?.click()}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {importing ? '导入中…' : '导入 BibTeX/RIS'}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="sm" variant="outline" disabled={!items.length}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  导出
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => exportReferences('bib')}>
                  导出 BibTeX (.bib)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportReferences('ris')}>
                  导出 RIS (.ris)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button type="button" size="sm" variant={showCreate ? 'ghost' : 'default'} onClick={() => setShowCreate((v) => !v)}>
              {showCreate ? '收起表单' : <><Plus className="h-4 w-4" aria-hidden="true" />添加文献</>}
            </Button>
          </div>
        </div>

        {references.isLoading ? (
          <div className="p-5">
            <LoadingSkeleton rows={4} />
          </div>
        ) : references.isError ? (
          <div className="p-5">
            <ErrorState message="文献库没加载出来" onRetry={() => void references.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <div className="academic-empty-block">
            <BookOpen className="h-6 w-6" aria-hidden="true" />
            <p>
              {deferredQuery
                ? `没有找到和「${deferredQuery}」相关的文献。`
                : filter !== 'all'
                  ? `「${referenceStatusLabel(filter)}」里还是空的。`
                  : '文献库还空着。先把最想读的那一篇记下来。'}
            </p>
            {!deferredQuery && filter === 'all' && !showCreate && (
              <Button type="button" size="sm" onClick={() => setShowCreate(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                添加第一篇文献
              </Button>
            )}
          </div>
        ) : (
          <ul className="academic-list">
            {items.map((reference) => (
              <li key={reference.id}>
                {editingId === reference.id ? (
                  <div className="academic-edit-row">
                    <div className="academic-section-head">
                      <div>
                        <span className="academic-kicker">修改文献</span>
                        <h4 className="academic-section-title">{reference.title}</h4>
                      </div>
                    </div>
                    <ReferenceForm
                      initial={reference}
                      projects={projectList}
                      onSubmit={(draft) => updateMut.mutateAsync({ id: reference.id, draft })}
                      onCancel={() => setEditingId(null)}
                    />
                  </div>
                ) : (
                  <article className="academic-row academic-ref-row">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="academic-row-title text-[0.98rem]">{reference.title}</h4>
                        {reference.rating ? (
                          <span className="text-xs text-amber-600 dark:text-amber-400" aria-label={`${reference.rating} 星`}>
                            {'★'.repeat(reference.rating)}
                          </span>
                        ) : null}
                      </div>
                      <p className="academic-meta mt-1">
                        {reference.authors || '作者未填'}
                        {reference.venue ? ` · ${reference.venue}` : ''}
                        {reference.year ? ` · ${reference.year}` : ''}
                        {projectName(reference.project_id) ? ` · ${projectName(reference.project_id)}` : ''}
                      </p>
                      {reference.tags && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {reference.tags
                            .split(/[,，]/)
                            .map((tag) => tag.trim())
                            .filter(Boolean)
                            .map((tag) => (
                              <span key={tag} className="academic-tag">
                                {tag}
                              </span>
                            ))}
                        </div>
                      )}
                      {reference.notes && <p className="academic-row-note">{reference.notes}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                        {reference.doi && (
                          <a
                            href={`https://doi.org/${reference.doi.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="academic-inline-link"
                          >
                            DOI <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                        {reference.url && (
                          <a
                            href={reference.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="academic-inline-link"
                          >
                            原文链接 <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="academic-row-side">
                      <label className="sr-only" htmlFor={`ref-status-${reference.id}`}>
                        修改「{reference.title}」阅读状态
                      </label>
                      <select
                        id={`ref-status-${reference.id}`}
                        className="academic-select h-8 w-auto text-xs"
                        value={reference.status}
                        disabled={statusMut.isPending}
                        onChange={(e) =>
                          statusMut.mutate({
                            reference,
                            status: e.target.value as ReferenceStatus,
                          })
                        }
                      >
                        {REFERENCE_STATUSES.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => onCite(reference)}
                      >
                        <Quote className="h-3 w-3" aria-hidden="true" />
                        生成引用
                      </Button>
                    </div>
                    {confirmDeleteId === reference.id ? (
                      <div className="academic-row-actions">
                        <span className="text-xs text-destructive">确认删除？</span>
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          disabled={deleteMut.isPending}
                          onClick={() => deleteMut.mutate(reference.id)}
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
                          aria-label={`编辑文献「${reference.title}」`}
                          onClick={() => {
                            setEditingId(reference.id)
                            setConfirmDeleteId(null)
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`删除文献「${reference.title}」`}
                          onClick={() => setConfirmDeleteId(reference.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </article>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
