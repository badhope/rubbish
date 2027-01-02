import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  PenLine,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { stripInlineDataImages, uploadMediaImage } from '@/lib/media'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { cn, parseListField, extractError } from '@/lib/utils'
import { refreshGrowth } from '@/hooks/api/refresh-growth'
import {
  useConvertSubmissionPreview,
  useCreateSubmission,
  useDeleteSubmissionDraft,
  useDisciplines,
  useSaveSubmissionDraft,
  useSaveSubmissionMarkdown,
  useSubmission,
  useSubmissionDraft,
  useSubmissionMarkdown,
  useUpdateSubmission,
  useUploadSubmissionFile,
} from '@/hooks/api/use-submissions'
import { useAuth } from '@/hooks/use-auth'
import { isEditorRole } from '@/lib/editor-roles'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { MarkdownEditor } from '@/components/common/markdown-editor'
import { ArticlePreview } from '@/components/common/article-preview'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  DRAFT_KEY,
  EMPTY_FORM,
  bodyForEdit,
  draftPayloadToForm,
  formToDraftPayload,
  submissionToForm,
  type WizardForm,
} from '@/routes/write/-model'
import { extractMarkdownMeta, RE_REFS_HEADING } from '@/routes/write/-markdown-meta'
import {
  WORK_THEMES,
  workThemeId,
  type WorkTheme,
} from '@/lib/work-themes'
import {
  WRITE_TEMPLATES,
  type WriteTemplateId,
} from '@/lib/write-templates'
import type { IngestResource, SubmissionCreate, SubmissionResponse } from '@/lib/types'

const LOCAL_DRAFT_KEY = 'rubbish-write-work-draft-v2'
const ACCEPT_ATTR = '.docx,.doc,.pdf,.md,.markdown,.txt,.odt,.rtf'

function formWithTemplate(prev: WizardForm, templateId: WriteTemplateId): WizardForm {
  const theme = WORK_THEMES.find((item) => item.id === templateId)
  const template = WRITE_TEMPLATES[templateId]
  if (!theme || !template) return prev
  return { ...prev, type: theme.type, paperKind: theme.paperKind, body: template.body }
}

function initialWork(isEdit: boolean, templateId?: WriteTemplateId): WizardForm {
  if (isEdit) return { ...EMPTY_FORM }
  try {
    const raw = localStorage.getItem(LOCAL_DRAFT_KEY)
    if (raw) {
      const local = JSON.parse(raw) as { payload?: Record<string, unknown>; body?: string }
      if (local.payload) {
        // 旧版本机草稿里的 data URI 图片不能直接塞回编辑器：把图片折成提示，
        // 正文照常恢复；云端草稿/作品正文由服务端外置成媒体库短地址。
        const localBody = stripInlineDataImages(local.body ?? '')
        const form = draftPayloadToForm(local.payload, localBody)
        if (templateId && !form.body.trim() && !form.title.trim()) {
          return formWithTemplate(form, templateId)
        }
        return form
      }
    }
  } catch {
    // 本机草稿损坏时仍可恢复云端草稿。
  }
  const base: WizardForm = { ...EMPTY_FORM, type: 'tutorial' }
  return templateId ? formWithTemplate(base, templateId) : base
}

function nowLabel(value: Date) {
  return value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function deriveAbstract(body: string): string {
  const plain = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\|/g, ' ')
    .replace(/[*_>`~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.slice(0, 500)
}

function hasRefs(body: string): boolean {
  return RE_REFS_HEADING.test(body)
}

export interface WorkComposerProps {
  editId?: number
  preset?: IngestResource | null
  fromQuestion?: number
  templateId?: WriteTemplateId
}

/** 单页作品创作台：写正文、调少量必要信息，发布意图明确二选一。 */
export function WorkComposer({ editId, preset, fromQuestion, templateId }: WorkComposerProps) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user, isAdmin } = useAuth()
  const isEdit = editId !== undefined && editId > 0
  const [form, setForm] = useState(() => initialWork(isEdit, templateId))
  const [pendingTemplate, setPendingTemplate] = useState<WorkTheme | null>(null)
  const [ready, setReady] = useState(isEdit ? false : true)
  const [showErrors, setShowErrors] = useState(false)
  const [converting, setConverting] = useState(false)
  const [localSavedAt, setLocalSavedAt] = useState<Date | null>(null)
  const [cloudSavedAt, setCloudSavedAt] = useState<Date | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const dirtyRef = useRef(false)
  const cloudRestored = useRef(false)
  const autoSaveTimerRef = useRef<number | null>(null)
  const publishInFlightRef = useRef(false)
  const [submissionUncertain, setSubmissionUncertain] = useState(false)

  const disciplinesQ = useDisciplines()
  const draftQ = useSubmissionDraft(!isEdit)
  const editQ = useSubmission(editId ?? 0)
  const editMdQ = useSubmissionMarkdown(editId ?? 0, isEdit)
  const convertMut = useConvertSubmissionPreview()
  const createMut = useCreateSubmission()
  const updateMut = useUpdateSubmission()
  const uploadMut = useUploadSubmissionFile()
  const saveBodyMut = useSaveSubmissionMarkdown()
  const saveDraftMut = useSaveSubmissionDraft()
  const deleteDraftMut = useDeleteSubmissionDraft()
  // 编辑部/管理员替作者修改未刊出稿件：保存按钮与去向按内容台处理。
  const staffEditing = Boolean(
    isEdit && editQ.data && editQ.data.submitted_by !== user?.id && isEditorRole(isAdmin, user?.roles),
  )

  const set = <K extends keyof WizardForm>(key: K, value: WizardForm[K]) => {
    dirtyRef.current = true
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  // 标签与关键词合并为一个输入框：两处原本各填一遍，发布时徒增负担。
  const setMergedTags = (value: string) => {
    dirtyRef.current = true
    setForm((prev) => ({ ...prev, tags: value, keywords: value }))
  }

  // 首次进入：新稿恢复本机/云端草稿；改稿回填服务端数据与正文。
  useEffect(() => {
    if (isEdit) {
      if (!editQ.data || !editMdQ.data || editMdQ.isFetching || editMdQ.isError) return
      setForm(submissionToForm(editQ.data, bodyForEdit(editMdQ.data.content ?? '', editQ.data.title), true))
      setReady(true)
      return
    }
    // 只恢复一次。空响应不能把问题模板换回旧的本机快照，保存回执也不能覆盖新输入。
    if (draftQ.data && !cloudRestored.current) {
      cloudRestored.current = true
      const serverDraft = draftQ.data.draft
      if (serverDraft && !dirtyRef.current) {
        setForm(draftPayloadToForm(serverDraft.payload, serverDraft.body))
        return
      }
    }
    if (dirtyRef.current) return
    setForm((prev) => {
      if (prev.authors.trim()) return prev
      const fallback = user?.display_name || user?.username || ''
      return fallback ? { ...prev, authors: fallback } : prev
    })
  }, [isEdit, editQ.data, editQ.isError, editMdQ.data, editMdQ.isFetching, editMdQ.isError, draftQ.data, user?.display_name, user?.username])

  // 从问题转成长文时，带入标题、正文骨架与标签。
  useEffect(() => {
    if (isEdit || !fromQuestion || draftQ.isPending || !draftQ.data) return
    let alive = true
    void api
      .get(`/forum/topics/${fromQuestion}`)
      .then(({ data }) => {
        if (!alive || dirtyRef.current) return
        setForm((prev) => {
          if (prev.title.trim() || prev.body.trim()) return prev
          const questionTitle = data.title ?? ''
          const questionBody = data.body ?? ''
          return {
            ...prev,
            title: questionTitle || prev.title,
            body: [
              `> 来自问题：[${questionTitle}](/forum/${fromQuestion})`,
              '',
              '## 一句话回答',
              '',
              '',
              '',
              '## 展开说明',
              '',
              questionBody,
            ].join('\n').trim(),
            tags: [prev.tags, '小问题'].filter(Boolean).join(', '),
          }
        })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [fromQuestion, isEdit, draftQ.isPending, draftQ.data])

  useEffect(() => {
    if (!preset || isEdit) return
    setForm((prev) => ({
      ...prev,
      title: prev.title || preset.title,
      type: prev.type,
      authors: prev.authors || preset.authors.join(', '),
      year: preset.year ? String(preset.year) : prev.year,
      discipline: prev.discipline || preset.discipline,
      subdiscipline: prev.subdiscipline || preset.subdiscipline || '',
      abstract: prev.abstract || preset.abstract,
      preview: prev.preview || preset.abstract,
      keywords: prev.keywords || preset.tags.join(', '),
      venue: prev.venue || preset.venue || '',
      doi: prev.doi || preset.doi || '',
    }))
  }, [preset, isEdit])

  useEffect(() => {
    if (!ready || isEdit) return
    try {
      localStorage.setItem(
        LOCAL_DRAFT_KEY,
        JSON.stringify({ payload: formToDraftPayload(form), body: form.body }),
      )
      setLocalSavedAt(new Date())
    } catch {
      // 浏览器存储已满或被禁用时继续以云端草稿为准。
    }
  }, [form, ready, isEdit])

  useEffect(() => {
    if (!ready || isEdit || !draftQ.isSuccess || publishInFlightRef.current) return
    if (!form.title.trim() && !form.body.trim() && !form.abstract.trim()) return
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null
      if (publishInFlightRef.current) return
      saveDraftMut.mutate(
        { payload: formToDraftPayload(form), body: form.body },
        {
          onSuccess: () => {
            dirtyRef.current = false
            setCloudSavedAt(new Date())
          },
        },
      )
    }, 1800)
    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
    }
    // 草稿保存只跟随表单内容变化，不因 mutation 状态重排定时器。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, ready, isEdit, draftQ.isSuccess])

  const directEligible = form.type === 'tutorial'
  const selectedThemeId = workThemeId(form.type, form.paperKind)
  const selectedTheme = WORK_THEMES.find((theme) => theme.id === selectedThemeId) ?? WORK_THEMES[0]
  const chooseTheme = (theme: WorkTheme) => {
    dirtyRef.current = true
    setForm((prev) => ({
      ...prev,
      type: theme.type,
      paperKind: theme.paperKind,
    }))
  }
  const applyTemplate = (theme: WorkTheme) => {
    if (!(theme.id in WRITE_TEMPLATES)) return
    dirtyRef.current = true
    setForm((prev) => formWithTemplate(prev, theme.id as WriteTemplateId))
    setPendingTemplate(null)
    toast.success(`已套用「${theme.label}」模板，可直接改正文`)
  }
  const requestTemplate = (theme: WorkTheme) => {
    if (form.body.trim()) {
      setPendingTemplate(theme)
      return
    }
    applyTemplate(theme)
  }
  const missing = useMemo(() => {
    const items: Array<{ key: keyof WizardForm | 'confirm'; label: string }> = []
    if (!form.title.trim()) items.push({ key: 'title', label: '标题' })
    if (!form.body.trim() && (!form.file || form.type === 'tutorial')) {
      items.push({ key: 'body', label: '正文' })
    }
    if (!parseListField(form.authors).length) items.push({ key: 'authors', label: '署名' })
    if (!isEdit && !(form.declOriginal && form.declConfidential && form.declCopyright && form.declRules)) {
      items.push({ key: 'declOriginal', label: '原创与规范确认' })
    }
    return items
  }, [form, isEdit])

  const fieldError = (key: string) => showErrors && missing.some((m) => m.key === key)

  const onPickFile = async (file: File) => {
    setConverting(true)
    try {
      const result = await convertMut.mutateAsync(file)
      const markdown = result.markdown || ''
      if (markdown.trim() && form.body.trim()) {
        const replace = window.confirm('导入文件会用识别出的正文替换当前已写的正文，确定继续吗？')
        if (!replace) return
      }
      if (markdown.trim()) {
        dirtyRef.current = true
        setForm((prev) => {
          const meta = extractMarkdownMeta(markdown)
          return {
            ...prev,
            file,
            body: markdown,
            title: prev.title.trim() || meta.title || '',
            abstract: prev.abstract.trim() || meta.abstract || '',
            keywords: prev.keywords.trim() || meta.keywords || '',
            authors: prev.authors.trim() || meta.authors || prev.authors,
            doi: prev.doi.trim() || meta.doi || '',
            affiliations: prev.affiliations.trim() || meta.affiliations || '',
          }
        })
        toast.success(`已识别并填入正文，共 ${markdown.length} 字，可继续修改`)
      } else {
        validationError('没有从这个文件里识别到正文，可以换一个文件，或直接在编辑器里写')
      }
      if (result.warnings?.length) toast.warning(result.warnings.join('；'))
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status
      const message = extractError(err, '文件识别失败，仍可在编辑器里直接写')
      if (status && status >= 400 && status < 500) validationError(message)
      else toast.error(message)
    } finally {
      setConverting(false)
    }
  }

  const validateOrWarn = (): boolean => {
    if (missing.length === 0) return true
    setShowErrors(true)
    validationError(`还差 ${missing.length} 项：${missing.map((m) => m.label).join('、')}`)
    return false
  }

  const onSave = async (publishNow: boolean) => {
    if (publishInFlightRef.current) return
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }
    if (publishNow) {
      publishInFlightRef.current = true
      setSubmissionUncertain(false)
    }
    if (!isEdit && !publishNow) {
      if (!form.title.trim() && !form.body.trim() && !form.file) {
        validationError('先写点内容再存草稿')
        return
      }
      try {
        const saved = await saveDraftMut.mutateAsync({
          payload: formToDraftPayload(form),
          body: form.body,
        })
        void saved
        try {
          localStorage.setItem(
            LOCAL_DRAFT_KEY,
            JSON.stringify({ payload: formToDraftPayload(form), body: form.body }),
          )
        } catch {
          // 本机存储不可用时仍有云端草稿。
        }
        setCloudSavedAt(new Date())
        toast.success('草稿已保存')
      } catch (err) {
        toast.error(extractError(err, '草稿保存失败'))
      }
      return
    }
    if (!validateOrWarn()) {
      publishInFlightRef.current = false
      return
    }

    const abstract = form.abstract.trim() || deriveAbstract(form.body) || form.title.trim()
    // 主话题改为选填：没有选择时归入「综合」，不再拦住发布。
    const discipline = form.discipline.trim() || '综合'
    const mergedTags = parseListField(form.tags || form.keywords)

    // externalUrl / downloadUrl 不在当前创作台露出，旧本地草稿里可能残留
    // 缺协议的旧值；原样提交会被后端 AnyHttpUrl 校验打成 422 且用户无从修改。
    const optionalHttpUrl = (raw: string): string | undefined => {
      const value = raw.trim()
      return /^https?:\/\//i.test(value) ? value : undefined
    }
    const payload: SubmissionCreate = {
      title: form.title.trim().slice(0, 1000),
      type: form.type,
      publish_intent: directEligible && publishNow ? 'direct' : 'review',
      body_markdown: form.body.trim() || null,
      track: form.type === 'paper' ? form.paperKind : undefined,
      authors: parseListField(form.authors),
      author_affiliations: parseListField(form.affiliations),
      year: Number(form.year) || new Date().getFullYear(),
      discipline: discipline || '综合',
      subdiscipline: form.subdiscipline.trim() || undefined,
      article_section: form.articleSection.trim().slice(0, 40) || undefined,
      issue_part: form.issuePart.trim().slice(0, 40) || undefined,
      abstract,
      preview: form.preview.trim() || abstract.slice(0, 500),
      tags: mergedTags.length ? mergedTags : [discipline, form.subdiscipline.trim()].filter(Boolean),
      keywords: mergedTags,
      clc_code: form.clc.trim().slice(0, 20).toUpperCase() || null,
      corresponding_author_email: form.correspondingAuthorEmail.trim() || undefined,
      venue: form.venue.trim() || undefined,
      doi: form.doi.trim().slice(0, 200) || undefined,
      download_url: optionalHttpUrl(form.downloadUrl),
      external_url: optionalHttpUrl(form.externalUrl),
      license: form.license.trim() || undefined,
      author_contributions: form.authorContributions.trim() || undefined,
      funding: form.funding.trim() || undefined,
      coi_statement: form.coiStatement.trim() || undefined,
      data_availability: form.dataAvailability.trim() || undefined,
    }

    try {
      if (!isEdit && form.declRules) {
        const { sessionVersion } = useAuthStore.getState()
        if (!user || useAuthStore.getState().user?.id !== user.id) throw new Error('登录状态已变化，请重新确认投稿账号')
        await api.post('/gamification/rules/ack', undefined, { _sessionVersion: sessionVersion })
        if (useAuthStore.getState().sessionVersion !== sessionVersion) throw new Error('登录状态已变化，请重新确认投稿账号')
      }
      let result: SubmissionResponse
      if (isEdit) {
        result = await updateMut.mutateAsync({ id: editId!, body: payload })
      } else {
        result = await createMut.mutateAsync(payload)
      }

      // 自由创作直发后稿件已是终态，原文件只作为导入素材；其内容已经转进正文。
      let originalUnconfirmed = false
      if (form.file && (isEdit || payload.publish_intent !== 'direct')) {
        try {
          if (!isEdit && payload.body_markdown) {
            // Creation already stored the reviewed text. Only attach the source
            // document, even when the POST moved the submission straight into review.
            await uploadMut.mutateAsync({ id: result.id, file: form.file, version: 1 })
          } else {
            await uploadMut.mutateAsync({ id: result.id, file: form.file })
            if (form.body.trim()) {
              await saveBodyMut.mutateAsync({ id: result.id, content: form.body })
            }
          }
        } catch (err) {
          if (isEdit || !publishNow) {
            publishInFlightRef.current = false
            toast.error(extractError(err, '附件未能保存，请核对已保存的正文和原文件。'))
            return
          }
          originalUnconfirmed = true
        }
      }

      if (!isEdit) {
        try {
          localStorage.removeItem(LOCAL_DRAFT_KEY)
          localStorage.removeItem(DRAFT_KEY)
        } catch {
          // ignore
        }
        void deleteDraftMut.mutate()
      }
      refreshGrowth(qc)
      void qc.invalidateQueries({ queryKey: ['submissions'] })
      void qc.invalidateQueries({ queryKey: ['catalog'] })

      if (originalUnconfirmed) {
        // The POST succeeded. Go straight to the saved record, even if the
        // attachment response was lost, and let its current status guide the next step.
        toast.info(
          payload.body_markdown
            ? '正文已提交，原文件上传未确认。请在稿件详情中核对，无需重复投稿。'
            : '稿件已建立，文件上传未确认。请核对稿件详情，无需重复投稿。',
          { duration: 8000 },
        )
        void navigate({ to: '/studio/works', search: { submission: result.id } })
        return
      }
      if (payload.publish_intent === 'direct' && result.resource_id) {
        toast.success('已直接发布，正在打开作品')
        void navigate({ to: '/catalog/$resourceId', params: { resourceId: String(result.resource_id) } })
        return
      }
      if (isEdit) {
        toast.success(staffEditing ? '已保存编辑部修改' : '已保存修改')
        if (staffEditing) {
          void navigate({ to: '/studio/editorial', search: { submission: result.id } })
        } else {
          void navigate({ to: '/studio/works', search: { submission: result.id } })
        }
      } else {
        toast.success('已提交评审，可在「我的创作」查看进度')
        void navigate({ to: '/studio/works' })
      }
    } catch (err) {
      publishInFlightRef.current = false
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail as
        | { code?: string; message?: string }
        | string
        | undefined
      if (typeof detail === 'object' && detail?.code === 'rules_ack_required') {
        validationError('请先确认《写作与发布规范》')
        return
      }
      if (!isEdit && (err as { config?: { url?: string } })?.config?.url === '/submissions') {
        const code = (err as { code?: string }).code
        const status = (err as { response?: { status?: number } }).response?.status
        if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || code === 'ERR_NETWORK' || (status && status >= 500)) {
          setSubmissionUncertain(true)
          return
        }
      }
      const msg =
        typeof detail === 'object' && detail?.message
          ? detail.message
          : extractError(err, isEdit ? '保存失败' : '发布失败')
      toast.error(msg)
    }
  }

  if (isEdit && (editQ.isError || editMdQ.isError)) {
    return (
      <div className="rounded-xl border bg-card p-8 text-center text-sm" role="alert">
        <p className="text-muted-foreground">
          {editQ.isError
            ? extractError(editQ.error, '稿件加载失败，可能已撤回或不在可编辑状态')
            : '正文加载失败，暂时不能进入编辑'}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              if (editQ.isError) void editQ.refetch()
              if (editMdQ.isError) void editMdQ.refetch()
            }}
          >
            重试
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() =>
              void navigate(
                staffEditing
                  ? { to: '/studio/editorial' }
                  : { to: '/studio/works' },
              )
            }
          >
            {staffEditing ? '返回内容台' : '返回我的创作'}
          </Button>
        </div>
      </div>
    )
  }

  if (!ready) {
    return (
      <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
        正在载入稿件…
      </div>
    )
  }

  const discardDraft = async () => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }
    try {
      await deleteDraftMut.mutateAsync()
    } catch {
      toast.error('清空草稿失败，请稍后再试')
      return
    }
    try {
      localStorage.removeItem(LOCAL_DRAFT_KEY)
    } catch {
      // 浏览器存储不可用时只清云端草稿。
    }
    dirtyRef.current = false
    cloudRestored.current = true
    setForm({
      ...initialWork(false, templateId),
      authors: user?.display_name || user?.username || '',
    })
    setLocalSavedAt(null)
    setCloudSavedAt(null)
    setShowErrors(false)
    setSubmissionUncertain(false)
    setDiscardOpen(false)
    toast.success('草稿已清空，可以开始新创作')
  }

  const disciplineOptions = disciplinesQ.data ?? []
  const selectedDiscipline = disciplineOptions.find((d) => d.name === form.discipline)
  const allDeclared =
    form.declOriginal && form.declConfidential && form.declCopyright && form.declRules
  // 学术信息只对研究长文露出；旧稿若已有这些值也保留入口，避免编辑时看不到。
  const showAcademicFields =
    form.type === 'paper' ||
    Boolean(form.doi.trim() || form.clc.trim() || form.correspondingAuthorEmail.trim())
  const isBusy =
    createMut.isPending || updateMut.isPending || uploadMut.isPending || saveBodyMut.isPending

  return (
    <div className={cn('grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]', isEdit && 'pb-24 lg:pb-0')}>
      <section className="min-w-0 overflow-hidden rounded-xl border bg-card">
        <div className="border-b px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <PenLine className="h-3.5 w-3.5 text-primary" />
              {form.body ? (
                <span>{form.body.replace(/\s/g, '').length} 字</span>
              ) : (
                <span>正文</span>
              )}
              {hasRefs(form.body) && (
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-300">
                  已附出处说明
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT_ATTR}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void onPickFile(file)
                  e.target.value = ''
                }}
              />
              {!isEdit && (form.title.trim() || form.body.trim() || form.abstract.trim() || form.file) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={converting || deleteDraftMut.isPending}
                  onClick={() => setDiscardOpen(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  清空草稿
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={converting}
                onClick={() => fileInputRef.current?.click()}
              >
                {converting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {form.file ? '更换文件' : '导入 Word / PDF'}
              </Button>
            </div>
          </div>
          {form.file && (
            <div className="mt-2 flex items-center gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                {form.file.name}
                {directEligible ? ' · 已转为正文' : ''}
              </span>
              <button
                type="button"
                className="rounded p-0.5 hover:bg-background"
                aria-label="移除附件"
                onClick={() => set('file', null)}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="px-4 pt-4 sm:px-5">
          <label htmlFor="work-title" className="sr-only">
            标题
          </label>
          <input
            id="work-title"
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            placeholder="给这篇内容起个标题"
            className={`w-full border-0 bg-transparent text-[22px] font-bold leading-snug tracking-[-0.02em] outline-none placeholder:text-muted-foreground/60 ${
              fieldError('title') ? 'text-destructive' : ''
            }`}
          />
          {fieldError('title') && (
            <p className="mt-1 text-xs text-destructive">请先写标题</p>
          )}
        </div>

        <div className="mx-4 mb-2 rounded-lg border bg-muted/15 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-xs font-medium text-muted-foreground">作品主题</span>
            {WORK_THEMES.map((theme) => {
              const active = theme.id === selectedThemeId
              return (
                <button
                  key={theme.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => chooseTheme(theme)}
                  title={theme.summary}
                  className={`inline-flex min-h-8 items-center rounded-full border px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground'
                  }`}
                >
                  {theme.label}
                </button>
              )
            })}
          </div>
          <p className="mt-1 text-[12px] leading-4 text-muted-foreground">
            {selectedTheme.summary}。{directEligible ? '发布后直接公开。' : '提交后进入编辑初审与互评，通过后公开。'}
            {!isEdit && (
              <button
                type="button"
                onClick={() => requestTemplate(selectedTheme)}
                className="ml-1 text-primary underline underline-offset-2 hover:text-primary/80"
              >
                套用模板（选填）
              </button>
            )}
          </p>
        </div>

        <div className="px-3 pb-4 sm:px-4">
          <MarkdownEditor
            value={form.body}
            onChange={(next) => set('body', next)}
            placeholder="从这里开始写。可以直接粘贴、导入 Word/PDF，或使用 Markdown。"
            minHeight={430}
            academicTools={!directEligible}
            snapshotKey={isEdit ? `work-${editId}` : 'work-new'}
            onUploadImage={(file) => uploadMediaImage(file, 'submission')}
          />
        </div>
      </section>

      <aside className="min-w-0 space-y-4 lg:sticky lg:top-4">
        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">发布设置</h2>
            <span className="text-xs text-muted-foreground">
              {localSavedAt ? `本机 ${nowLabel(localSavedAt)}` : '自动保存'}
              {cloudSavedAt ? ` · 云端 ${nowLabel(cloudSavedAt)}` : ''}
            </span>
          </div>
          {!isEdit && draftQ.isError && (
            <div role="status" className="mt-2 text-xs leading-relaxed text-muted-foreground">
              暂时无法读取云端草稿，自动同步已暂停。
              <button
                type="button"
                className="ml-1 py-1 text-foreground underline underline-offset-4"
                disabled={draftQ.isFetching}
                onClick={() => void draftQ.refetch()}
              >
                重试读取云端草稿
              </button>
            </div>
          )}

          <div className="mt-3 space-y-3">
            <div>
              <label htmlFor="work-topic" className="text-xs font-medium text-muted-foreground">
                主话题（选填）
              </label>
              {disciplinesQ.isPending ? (
                <select id="work-topic" disabled aria-busy="true" className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm">
                  <option>{form.discipline || '加载中…'}</option>
                </select>
              ) : disciplineOptions.length === 0 ? (
                <Input
                  id="work-topic"
                  value={form.discipline}
                  onChange={(e) => set('discipline', e.target.value)}
                  placeholder="输入主话题，留空归入 综合"
                  className="mt-1"
                />
              ) : (
                <select
                  id="work-topic"
                  value={selectedDiscipline?.name ?? form.discipline}
                  onChange={(e) => {
                    set('discipline', e.target.value)
                    set('subdiscipline', '')
                  }}
                  className={`mt-1 h-10 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:border-primary/50 ${
                    form.discipline ? '' : 'text-muted-foreground/70'
                  }`}
                >
                  <option value="">不选，默认归入「综合」</option>
                  {form.discipline && !selectedDiscipline && (
                    <option value={form.discipline}>{form.discipline}</option>
                  )}
                  {disciplineOptions.map((item) => (
                    <option key={item.id} value={item.name}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label htmlFor="work-authors" className="text-xs font-medium text-muted-foreground">
                署名 <span className="text-destructive">*</span>
              </label>
              <Input
                id="work-authors"
                value={form.authors}
                onChange={(e) => set('authors', e.target.value)}
                placeholder="张三, 李四"
                className={`mt-1 ${fieldError('authors') ? 'border-destructive' : ''}`}
              />
              {fieldError('authors') && (
                <p className="mt-1 text-xs text-destructive">至少填写一位署名者</p>
              )}
            </div>
          </div>

          <details className="mt-4 rounded-lg border bg-muted/15 px-3 py-2.5">
            <summary className="cursor-pointer select-none text-xs font-medium text-muted-foreground">
              更多设置（选填，一般不用改）
            </summary>
            <div className="mt-3 space-y-3">
              {selectedDiscipline && selectedDiscipline.subdisciplines.length > 0 && (
                <div>
                  <label htmlFor="work-subtopic" className="text-xs text-muted-foreground">
                    子话题（选填）
                  </label>
                  <select
                    id="work-subtopic"
                    value={form.subdiscipline}
                    onChange={(e) => set('subdiscipline', e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border bg-background px-3 text-xs outline-none focus:border-primary/50"
                  >
                    <option value="">不限</option>
                    {selectedDiscipline.subdisciplines.map((item) => (
                      <option key={item.id} value={item.name}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="work-abstract" className="text-xs text-muted-foreground">
                  摘要 / 开头（选填）
                </label>
                <Textarea
                  id="work-abstract"
                  value={form.abstract}
                  onChange={(e) => set('abstract', e.target.value)}
                  placeholder="留空会自动取正文开头；读者会在卡片和作品页先看到它。"
                  rows={3}
                  className="mt-1 resize-none text-xs"
                />
              </div>
              <div>
                <label htmlFor="work-tags" className="text-xs text-muted-foreground">
                  标签 / 关键词（选填，逗号分隔）
                </label>
                <Input
                  id="work-tags"
                  value={form.tags || form.keywords}
                  onChange={(e) => setMergedTags(e.target.value)}
                  placeholder="留空自动使用主话题"
                  className="mt-1 h-9 text-xs"
                />
              </div>
              <div>
                <label htmlFor="work-affiliations" className="text-xs text-muted-foreground">
                  单位 / 学校（选填）
                </label>
                <Input
                  id="work-affiliations"
                  value={form.affiliations}
                  onChange={(e) => set('affiliations', e.target.value)}
                  placeholder="多位署名者按顺序逗号分隔"
                  className="mt-1 h-9 text-xs"
                />
              </div>
              {showAcademicFields && (
                <>
                  <div className="pt-1 text-xs font-medium text-muted-foreground">学术信息（选填）</div>
                  <div>
                    <label htmlFor="work-doi" className="text-xs text-muted-foreground">
                      DOI（选填）
                    </label>
                    <Input
                      id="work-doi"
                      value={form.doi}
                      onChange={(e) => set('doi', e.target.value)}
                      placeholder="10.xxxx/xxxxx"
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="work-email" className="text-xs text-muted-foreground">
                      通讯邮箱（选填）
                    </label>
                    <Input
                      id="work-email"
                      type="email"
                      value={form.correspondingAuthorEmail}
                      onChange={(e) => set('correspondingAuthorEmail', e.target.value)}
                      placeholder="留空则用账号邮箱"
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="work-clc" className="text-xs text-muted-foreground">
                      中图分类号（选填）
                    </label>
                    <Input
                      id="work-clc"
                      value={form.clc}
                      onChange={(e) => set('clc', e.target.value)}
                      placeholder="如 I247.5"
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                </>
              )}
            </div>
          </details>

          <div className="mt-4 rounded-lg border bg-muted/15 p-3">
            <label className="flex cursor-pointer items-start gap-2 text-xs leading-5">
              <input
                type="checkbox"
                checked={allDeclared}
                onChange={(e) => {
                  dirtyRef.current = true
                  setForm((prev) => ({
                    ...prev,
                    declOriginal: e.target.checked,
                    declConfidential: e.target.checked,
                    declCopyright: e.target.checked,
                    declRules: e.target.checked,
                  }))
                }}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
              <span>
                内容由我独立完成，无抄袭或侵权，不涉及未公开的保密与隐私数据；我已阅读并同意《写作与发布规范》。
              </span>
            </label>
            <a
              href="/guide?tab=policies"
              target="_blank"
              rel="noreferrer"
              className="ml-6 mt-1 inline-flex min-h-6 items-center text-xs font-medium text-primary underline underline-offset-2 hover:text-primary/80"
            >
              查看《写作与发布规范》全文
            </a>
            {showErrors && fieldError('declOriginal') && (
              <p className="mt-1 text-xs text-destructive">请确认原创、合规与发布规范</p>
            )}
          </div>

          {submissionUncertain && (
            <p role="alert" className="mt-3 rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-sm leading-6">
              暂未收到提交结果。请先查看
              <Link to="/studio/works" target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">「我的创作」</Link>
              ，若未找到稿件，可直接重试原稿。
            </p>
          )}

          {showErrors && missing.length > 0 && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
              还需要：{missing.map((m) => m.label).join('、')}
            </div>
          )}

          <div className={cn('mt-4 space-y-2', isEdit && 'hidden lg:block')}>
            {isEdit ? (
              <>
                <Button className="w-full" disabled={isBusy} onClick={() => void onSave(true)}>
                  {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  保存修改
                </Button>
                <Button variant="outline" className="w-full" disabled={isBusy} onClick={() => setPreviewOpen(true)}>
                  <Eye className="h-4 w-4" />
                  预览修改效果
                </Button>
              </>
            ) : (
              <>
                <Button className="w-full" disabled={isBusy} onClick={() => void onSave(true)}>
                  {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {directEligible ? '发布作品' : '提交评审'}
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => setPreviewOpen(true)}
                  >
                    <Eye className="h-4 w-4" />
                    预览效果
                  </Button>
                  <Button
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => void onSave(false)}
                  >
                    <Save className="h-4 w-4" />
                    存草稿
                  </Button>
                </div>
              </>
            )}
            <p className="text-center text-xs text-muted-foreground">
              {directEligible
                ? '发布后立即公开；需要再改时可在作品详情发起修订。'
                : '提交后进入编辑初审与互评，通过后自动公开。'}
            </p>
          </div>
        </section>
      </aside>

      <Dialog open={previewOpen} onOpenChange={(open) => { if (!isBusy) setPreviewOpen(open) }}>
        <DialogContent mobileFullscreen className="flex max-h-[92dvh] w-[min(96vw,820px)] flex-col gap-3 overflow-hidden p-4 sm:max-w-[820px] sm:p-5">
          <DialogHeader className="shrink-0 pr-8">
            <DialogTitle className="text-base">
              {isEdit ? '提交前预览' : directEligible ? '发布前预览' : '提交前预览'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {selectedTheme.label} · {parseListField(form.authors).join('、') || '未填写署名'} · 主话题：{form.discipline || '综合'}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg bg-muted/20 p-1 sm:p-2">
            <ArticlePreview
              title={form.title.trim() || '未填写标题'}
              authors={parseListField(form.authors)}
              abstract={form.abstract.trim() || deriveAbstract(form.body) || form.title.trim()}
              keywords={parseListField(form.tags || form.keywords)}
              body={form.body}
            />
          </div>
          <DialogFooter className="shrink-0 gap-2 sm:justify-between">
            <Button type="button" variant="outline" disabled={isBusy} onClick={() => setPreviewOpen(false)}>
              返回继续修改
            </Button>
            <Button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setPreviewOpen(false)
                void onSave(true)
              }}
            >
              {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? <Save className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
              {isEdit ? '确认修改' : directEligible ? '确认发布' : '确认提交评审'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {isEdit && (
        <div className="fixed inset-x-0 bottom-0 z-50 flex items-center gap-2 border-t bg-background/95 px-4 pb-[calc(0.625rem+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            disabled={isBusy}
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="h-4 w-4" />
            预览修改
          </Button>
          <Button type="button" className="flex-[1.4]" disabled={isBusy} onClick={() => void onSave(true)}>
            {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            保存修改
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={discardOpen}
        title="清空当前草稿？"
        description="本机与云端草稿都会被删除，且无法恢复。已经提交评审的稿件不受影响。"
        confirmText="清空草稿"
        destructive
        onConfirm={() => void discardDraft()}
        onOpenChange={(open) => {
          if (!open) setDiscardOpen(false)
        }}
      />

      <ConfirmDialog
        open={pendingTemplate !== null}
        title="用模板替换当前正文？"
        description={pendingTemplate ? `当前正文会被「${pendingTemplate.label}」的骨架替换；标题、署名和其他设置不会变。` : undefined}
        confirmText="替换正文"
        destructive
        onConfirm={() => {
          if (pendingTemplate) applyTemplate(pendingTemplate)
        }}
        onOpenChange={(open) => {
          if (!open) setPendingTemplate(null)
        }}
      />
    </div>
  )
}
