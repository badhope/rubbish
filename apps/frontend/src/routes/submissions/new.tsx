import { useXpBubble } from '@/components/growth/xp-bubble'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
  useRouterState,
  useSearch,
} from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  Check,
  Eye,
  ChevronLeft,
  ChevronRight,
  FileText,
  ListChecks,
  Loader2,
  Save,
  Upload,
  X,
} from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { trackProductEventOnce } from '@/lib/product-events'
import { toast } from 'sonner'
import { getAuthState } from '@/lib/auth'
import { HelpTip } from '@/components/common/help-tip'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { useCapabilities } from '@/hooks/use-capabilities'
import { useMediaQuery } from '@/hooks/use-media-query'
import {
  useCreateSubmission,
  useDeleteSubmissionDraft,
  useSaveSubmissionDraft,
  useSaveSubmissionMarkdown,
  useSubmissionDraft,
  useRefreshSubmissionDraft,
  useSubmission,
  useSubmissionMarkdown,
  useUpdateSubmission,
  useUploadSubmissionFile,
  useSelectSubmissionCover,
  useConvertSubmissionPreview,
  useMeProfile,
  previewUploadedSourcePages,
} from '@/hooks/api/use-modules'
import { MarkdownEditor } from '@/components/common/markdown-editor'
import { PaperProof } from '@/components/submission/paper-proof'
import { CoverPicker } from '@/components/submission/cover-picker'
import { ExpertiseCoverage } from '@/components/submission/expertise-coverage'
import { uploadMediaImage } from '@/lib/media'
import { api } from '@/lib/api'
import AuthPngPreview from '@/components/auth-png-preview'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { SubmissionCreate, SubmissionResponse } from '@/lib/types'
import { DISCIPLINES } from '@/lib/disciplines'
import { ARTICLE_SECTION_OPTIONS } from '@/lib/article-sections'
import {
  SUBMISSION_KINDS,
  findSubmissionKind,
  submissionKindId,
  submissionKindLabel,
} from '@/lib/submission-kinds'
import {
  DRAFT_KEY,
  EMPTY_FORM,
  ISSUE_PART_OPTIONS,
  STEPS,
  YEAR_OPTIONS,
  draftPayloadToForm,
  formToDraftPayload,
  presetToForm,
  saveLastSubmissionConfig,
  submissionToForm,
  toLocalDateTimeInput,
  toPublishAtISO,
  type WizardForm,
  type WizardSearch,
} from './-wizard/model'
import { RE_REFS_HEADING, extractMarkdownMeta } from './-wizard/markdown-meta'
import { computeGates } from './-wizard/gates'
import {
  questionAbstract,
  questionDraft,
  submissionTags,
  withQuestionTag,
  type QuestionSeed,
} from './-wizard/question'
import { DeclBadge, FieldError } from './-wizard/fields'
import { StepAuthors } from './-wizard/step-authors'
import { extractError, parseListField } from '@/lib/utils'
import { checkManuscript, type ManuscriptIssue } from '@/lib/manuscript-checks'
import { Badge } from '@/components/ui/badge'
import { Masthead } from '@/components/layout/masthead'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

// ---------------------------------------------------------------------------
// 路由：/submissions/new?edit=<id>
//   新建作品四步向导。edit 存在时为「修改作品」模式（复用同一套表单）。
// ---------------------------------------------------------------------------

export const Route = createFileRoute('/submissions/new')({
  validateSearch: (search: Record<string, unknown>): WizardSearch => {
    const next: WizardSearch = {}
    const edit = Number(search.edit)
    const fromQuestion = Number(search.from_question)
    if (Number.isInteger(edit) && edit > 0) next.edit = edit
    if (Number.isInteger(fromQuestion) && fromQuestion > 0) next.from_question = fromQuestion
    if (typeof search.section === 'string' && search.section) next.section = search.section
    return next
  },
  beforeLoad: ({ location }) => {
    if (!getAuthState().isAuthenticated) {
      throw redirect({
        to: '/login',
        search: { redirect: location.pathname + location.searchStr + (location.hash ? '#' + location.hash : '') },
      })
    }
  },
  component: SubmissionWizardPage,
})

function SubmissionWizardPage() {
  const showXp = useXpBubble()
  const en = useLang() === 'en'
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as WizardSearch
  const editId = typeof search.edit === 'number' ? search.edit : undefined

  useEffect(() => {
    if (editId !== undefined) return
    trackProductEventOnce('submit_start', 'new-submission', {
      path: '/submissions/new',
    })
  }, [editId])

  const caps = useCapabilities()
  const uploadMaxMb = Math.round(
    (caps.data?.upload_max_bytes ?? 50 * 1024 * 1024) / 1024 / 1024,
  )
  const maxUploadBytes = caps.data?.upload_max_bytes ?? 50 * 1024 * 1024
  const acceptAttr = (
    caps.data?.upload_extensions ?? ['.docx', '.doc', '.pdf', '.txt', '.zip']
  ).join(',')

  const [step, setStep] = useState(0)
  // Studio 排版预览抽屉：任何时候都能看一眼“印出来是什么样”
  const [proofOpen, setProofOpen] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  // ≥1280 常驻右栏；窄屏只在需要时开抽屉，避免后台白跑一遍分页
  const showSidePreview = useMediaQuery('(min-width: 1280px)')
  // 用户已访问过的步骤：进入过 / 点过「上一步/下一步」的步骤才显示红框，
  // 避免刚打开页面就满屏红字。
  const [visited, setVisited] = useState<boolean[]>([false, false, false])
  const [form, setForm] = useState<WizardForm>(() => ({
    ...EMPTY_FORM,
    articleSection: typeof search.section === 'string' ? search.section : '',
  }))
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [draftLoaded, setDraftLoaded] = useState(false)
  const [cloudSavedAt, setCloudSavedAt] = useState<Date | null>(null)
  // 云端草稿这一轮是否已经有结论（读到 / 确认没有 / 请求失败）。
  // 原问题回填要等它，否则会在自动保存时把另一台设备的草稿盖掉。
  const [draftSettled, setDraftSettled] = useState(false)
  const serverDraftApplied = useRef(false)
  const lastDraftSignature = useRef('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  // 问题预填要判断“用户是不是已经写了东西”，用 ref 读最新表单，
  // 不把 form 放进 effect 依赖里反复触发。
  const formRef = useRef(form)
  useEffect(() => {
    formRef.current = form
  }, [form])

  // --- 从论坛问题「写成一篇」进来：标题、正文骨架、标签一次带好 ---
  const rawFromQuestion = search.from_question
  const fromQuestionId =
    typeof rawFromQuestion === 'number'
      ? rawFromQuestion
      : Number(typeof rawFromQuestion === 'string' ? rawFromQuestion : '')
  const hasFromQuestion =
    Number.isInteger(fromQuestionId) && fromQuestionId > 0 && editId === undefined
  const [originQuestion, setOriginQuestion] = useState<QuestionSeed | null>(null)
  const [originConflict, setOriginConflict] = useState(false)
  const [originInvalid, setOriginInvalid] = useState(false)
  const originHandled = useRef(false)
  const originQuestionQ = useQuery<QuestionSeed>({
    queryKey: ['forum', 'topic', fromQuestionId],
    queryFn: async () => (await api.get<QuestionSeed>(`/forum/topics/${fromQuestionId}`)).data,
    enabled: hasFromQuestion && fromQuestionId > 0,
    staleTime: 60_000,
    retry: 1,
  })

  useEffect(() => {
    originHandled.current = false
    setOriginQuestion(null)
    setOriginConflict(false)
    setOriginInvalid(false)
  }, [fromQuestionId])

  useEffect(() => {
    if (!hasFromQuestion || !originQuestionQ.data) return
    const question = originQuestionQ.data
    if (question.kind && question.kind !== 'question') {
      originHandled.current = true
      setOriginInvalid(true)
      return
    }
    // 先记下来源，真正回填要等本地与云端草稿都有机会先落地，
    // 否则会静默覆盖登录账号里另一台设备上的草稿。
    setOriginQuestion(question)
  }, [hasFromQuestion, originQuestionQ.data])

  const applyOriginQuestion = () => {
    if (!originQuestion) return
    setForm((prev) => ({
      ...prev,
      title: originQuestion.title,
      abstract: prev.abstract.trim() ? prev.abstract : questionAbstract(originQuestion),
      body: questionDraft(originQuestion),
      tags: withQuestionTag(prev.tags),
    }))
    setOriginConflict(false)
    toast.success('已换成问题骨架')
  }

  const retryOriginQuestion = () => {
    originHandled.current = false
    setOriginInvalid(false)
    void originQuestionQ.refetch()
  }

  // ingest 页跳转过来的预填数据（router state）
  const preset = useRouterState({
    select: (s) => s.location.state?.preset,
  })
  const presetHandled = useRef(false)
  useEffect(() => {
    if (!preset || presetHandled.current || editId !== undefined) return
    presetHandled.current = true
    setForm(presetToForm(preset))
    // 消费完清空 state，避免后退/前进再次触发
    void navigate({ to: '/submissions/new', state: {}, replace: true })
  }, [preset, navigate, editId])

  // --- 编辑模式：拉取已有作品回填 ---
  const editSubQ = useSubmission(editId ?? 0)
  const editBodyQ = useSubmissionMarkdown(editId ?? 0, editId !== undefined)
  const meQ = useMeProfile()
  const editLoadedRef = useRef<number | null>(null)
  useEffect(() => {
    if (!editId) return
    if (editLoadedRef.current === editId) return
    // 详情和正文是两个请求：详情先回来时若先回填空正文，正文随后到达
    // 也不会再触发（ref 已标记），移动端尤其容易丢正文。两者都结束再回填。
    if (!editSubQ.data || editBodyQ.isLoading) return
    editLoadedRef.current = editId
    setForm(
      submissionToForm(
        editSubQ.data,
        editBodyQ.data?.content ?? '',
        meQ.data?.rules_accepted ?? false,
      ),
    )
  }, [editId, editSubQ.data, editBodyQ.data?.content, editBodyQ.isLoading, meQ.data?.rules_accepted])

  // 账号规范确认状态若晚于作品详情返回，单独补回填 declRules，不覆盖其它已填内容。
  useEffect(() => {
    if (!editId || meQ.data === undefined) return
    setForm((prev) => ({ ...prev, declRules: meQ.data?.rules_accepted ?? false }))
  }, [editId, meQ.data])

  // --- 新建模式：从 localStorage 恢复草稿 ---
  useEffect(() => {
    if (editId || draftLoaded) return
    try {
      const raw = localStorage.getItem(DRAFT_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as WizardForm & { _savedAt?: number }
        // 草稿恢复是异步的：用户在页面刚打开时就输入的内容不能被它盖掉。
        // 只要当前表单已有任何用户输入，就保留现状，只补空缺字段。
        setForm((prev) => {
          const hasUserInput = Boolean(
            prev.title ||
            prev.abstract ||
            prev.keywords ||
            prev.authors ||
            prev.body,
          )
          if (hasUserInput) return prev
          return {
            ...EMPTY_FORM,
            ...parsed,
            ...(typeof search.section === 'string' && search.section
              ? { articleSection: search.section }
              : {}),
          }
        })
        if (parsed._savedAt) setSavedAt(new Date(parsed._savedAt))
      }
    } catch {
      // 草稿损坏时静默忽略，不阻塞提交
    }
    setDraftLoaded(true)
  }, [editId, draftLoaded, search.section])

  // --- 草稿自动保存（防抖 600ms）；编辑模式不写草稿 ---
  useEffect(() => {
    if (editId || !draftLoaded) return
    // 完全空白时不写，避免刚打开就落下一条空草稿
    const isBlank =
      !form.title &&
      !form.abstract &&
      !form.keywords &&
      !form.tags &&
      !form.authors &&
      !form.body &&
      !form.file
    if (isBlank) return
    const t = setTimeout(() => {
      try {
        const payload = { ...form, _savedAt: Date.now() }
        localStorage.setItem(DRAFT_KEY, JSON.stringify(payload))
        setSavedAt(new Date())
      } catch {
        // 存储满或隐私模式：不打断用户
      }
    }, 600)
    return () => clearTimeout(t)
  }, [form, editId, draftLoaded])

  // --- 服务端草稿：登录账号跨设备恢复；本地草稿优先，避免同机旧数据被云端盖掉 ---
  const serverDraftQ = useSubmissionDraft(editId === undefined)
  const refreshDraft = useRefreshSubmissionDraft()
  const draftMeta = serverDraftQ.data
  useEffect(() => {
    if (
      editId !== undefined ||
      !draftLoaded ||
      !serverDraftQ.isFetched ||
      serverDraftApplied.current
    ) {
      return
    }
    serverDraftApplied.current = true
    const draft = serverDraftQ.data?.draft
    if (!draft) return
    setForm((prev) => {
      const hasUserInput = Boolean(
        prev.title ||
        prev.abstract ||
        prev.keywords ||
        prev.authors ||
        prev.body,
      )
      if (hasUserInput) return prev
      return draftPayloadToForm(draft.payload, draft.body)
    })
    setCloudSavedAt(new Date(draft.updated_at))
  }, [editId, draftLoaded, serverDraftQ.isFetched, serverDraftQ.data])

  // 云端草稿已给出结论（有、没有或失败）后，才允许原问题回填；
  // 这样同一轮 render 里先落地的草稿不会被问题骨架静默覆盖。
  useEffect(() => {
    if (editId !== undefined || !draftLoaded) return
    if (serverDraftQ.isFetched || serverDraftQ.isError) setDraftSettled(true)
  }, [editId, draftLoaded, serverDraftQ.isFetched, serverDraftQ.isError])

  // --- 原问题回填：等本机与云端草稿都跑过一轮，再决定“直接填”还是“先问作者” ---
  useEffect(() => {
    if (!originQuestion || originHandled.current || !draftSettled) return
    originHandled.current = true
    const current = formRef.current
    // 已经有标题或正文（本机草稿 / 云端草稿 / 用户刚输入）时不硬覆盖，
    // 在顶部给出一次性选择，避免一键把别人写到一半的稿子冲掉。
    if (current.title.trim() || current.body.trim()) {
      setOriginConflict(true)
      return
    }
    setForm((prev) => ({
      ...prev,
      title: originQuestion.title,
      abstract: prev.abstract.trim() ? prev.abstract : questionAbstract(originQuestion),
      body: questionDraft(originQuestion),
      tags: withQuestionTag(prev.tags),
    }))
  }, [originQuestion, draftSettled])

  // --- mutations ---
  const createMut = useCreateSubmission()
  const updateMut = useUpdateSubmission()
  const saveBodyMut = useSaveSubmissionMarkdown()
  const saveDraftMut = useSaveSubmissionDraft()
  const deleteDraftMut = useDeleteSubmissionDraft()
  const saveDraft = saveDraftMut.mutate
  const uploadMut = useUploadSubmissionFile()
  const coverMut = useSelectSubmissionCover()

  // --- 服务端草稿自动保存（防抖 1.5s）；编辑模式不写 ---
  useEffect(() => {
    if (editId !== undefined || !draftLoaded) return
    const isBlank =
      !form.title &&
      !form.abstract &&
      !form.keywords &&
      !form.tags &&
      !form.authors &&
      !form.body &&
      !form.file
    if (isBlank) return
    const payload = formToDraftPayload(form)
    const signature = `${JSON.stringify(payload)}\n${form.body}`
    if (signature === lastDraftSignature.current) return
    const t = setTimeout(() => {
      saveDraft(
        { payload, body: form.body },
        {
          onSuccess: (state) => {
            lastDraftSignature.current = signature
            setCloudSavedAt(new Date(state.draft?.updated_at ?? Date.now()))
          },
        },
      )
    }, 1500)
    return () => clearTimeout(t)
  }, [form, editId, draftLoaded, saveDraft])

  const convertMut = useConvertSubmissionPreview()
  const [converting, setConverting] = useState(false)
  const [pendingReplace, setPendingReplace] = useState<{ markdown: string; warnings: string[] } | null>(null)

  const gates = useMemo(() => computeGates(form), [form])
  const missing = gates.filter((g) => !g.ok)
  const missingCount = missing.length

  // 提交前基础检查：阻断项必须先处理才能发布；提醒项只展示计数，不阻断。
  const issues = useMemo(() => checkManuscript(form.body), [form.body])
  const blockers = useMemo(
    () => issues.filter((issue) => issue.level === 'blocker'),
    [issues],
  )
  const warnings = useMemo(
    () => issues.filter((issue) => issue.level === 'warning'),
    [issues],
  )
  const firstBlockerRef = useRef<HTMLLIElement>(null)

  // 进入预览步且存在阻断项时，滚动并聚焦到第一条阻断项，提示作者先改这里。
  useEffect(() => {
    if (step !== 2 || blockers.length === 0) return
    const timer = setTimeout(() => {
      firstBlockerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      firstBlockerRef.current?.focus({ preventScroll: true })
    }, 150)
    return () => clearTimeout(timer)
  }, [step, blockers.length])

  // 每个步骤的红/绿状态：当前步骤只在 visited 后才标红
  const stepGateState = useMemo(() => {
    return STEPS.map((s) => {
      const stepGates = gates.filter((g) => g.step === s.id)
      const failed = stepGates.filter((g) => !g.ok)
      return {
        id: s.id,
        failedCount: failed.length,
        // 已完成：本步骤所有门槛都过了
        done: failed.length === 0,
      }
    })
  }, [gates])

  const set = <K extends keyof WizardForm>(key: K, value: WizardForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const goTo = (next: number) => {
    setVisited((prev) => {
      const copy = [...prev]
      for (let i = 0; i <= next; i++) copy[i] = true
      return copy
    })
    setStep(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // 「下一步」门槛：当前步骤的硬门槛必须全部通过（已 visited 才提示）。
  // 未 visited 的步骤自动放行——用户可以从左侧步骤条直接跳。
  const canProceed = stepGateState[step].failedCount === 0

  const applyConvertedMarkdown = (markdown: string, warnings: string[]) => {
    set('body', markdown)
    const meta = extractMarkdownMeta(markdown)
    if (!form.title.trim() && meta.title) set('title', meta.title)
    if (!form.abstract.trim() && meta.abstract) set('abstract', meta.abstract)
    if (!form.keywords.trim() && meta.keywords) set('keywords', meta.keywords)
    if (!form.authors.trim() && meta.authors) set('authors', meta.authors)
    if (!form.affiliations.trim() && meta.affiliations) set('affiliations', meta.affiliations)
    if (!form.doi.trim() && meta.doi) set('doi', meta.doi)
    if (warnings.length > 0) toast.warning(warnings.join('；'))
    toast.success(`已识别 ${markdown.replace(/\s/g, '').length} 字，正文已填入编辑器`)
  }

  const onPickFile = (f: File) => {
    if (f.size > maxUploadBytes) {
      toast.error(
        `文件 ${(f.size / 1024 / 1024).toFixed(1)} MB 超过 ${uploadMaxMb} MB 上限，请改用网盘或仓库链接`,
      )
      return
    }
    set('file', f)
    // 选文件当下先识别一次，把 Markdown 回填到编辑器；正式提交时后端
    // 还会用同一条转换管线再跑一次并落库，编辑器内容由作者确认后提交。
    const ext = f.name.split('.').pop()?.toLowerCase()
    if (!['docx', 'doc', 'pdf', 'txt', 'md', 'markdown'].includes(ext ?? '')) {
      return
    }
    void (async () => {
      setConverting(true)
      try {
        const result = await convertMut.mutateAsync(f)
        if (!result.markdown) {
          toast.error(
            result.reason || '未能从文件中识别出正文，请另存为 .docx 后重试',
          )
          return
        }
        if (form.body.trim()) {
          setPendingReplace({ markdown: result.markdown, warnings: result.warnings })
          return
        }
        applyConvertedMarkdown(result.markdown, result.warnings)
      } catch (err) {
        toast.error(
          extractError(
            err,
            '文件识别失败，可先上传文件，服务器会在上传后再解析',
          ),
        )
      } finally {
        setConverting(false)
      }
    })()
  }

  const onSubmit = async () => {
    if (blockers.length > 0) {
      // 阻断项没过门禁：不发请求，就地聚焦第一条阻断并说明改法。
      setVisited([true, true, true])
      toast.error(
        `还有 ${blockers.length} 个阻断项需要先处理：${blockers
          .map((b) => b.message)
          .join('、')}`,
      )
      firstBlockerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      firstBlockerRef.current?.focus({ preventScroll: true })
      return
    }
    if (missingCount > 0) {
      // 把所有步骤都 visited，让红框一次性全部亮出来
      setVisited([true, true, true])
      toast.error(
        `还有 ${missingCount} 项未完成：${missing.map((m) => m.label).join('、')}`,
      )
      return
    }
    const body: SubmissionCreate = {
      title: form.title.trim(),
      type: form.type,
      track: form.type === 'paper' ? form.paperKind : undefined,
      authors: parseListField(form.authors),
      author_affiliations: parseListField(form.affiliations),
      year: Number(form.year) || new Date().getFullYear(),
      discipline: form.discipline.trim(),
      subdiscipline: form.subdiscipline.trim() || undefined,
      article_section: form.articleSection.trim() || undefined,
      issue_part: form.issuePart.trim() || undefined,
      abstract: form.abstract.trim(),
      preview: form.preview.trim() || form.abstract.trim().slice(0, 500),
      tags: submissionTags(form.tags, form.discipline.trim(), form.subdiscipline.trim()),
      keywords: parseListField(form.keywords),
      jel_codes: parseListField(form.clc),
      corresponding_author_email:
        form.correspondingAuthorEmail.trim() || undefined,
      venue: form.venue.trim() || undefined,
      doi: form.doi.trim() || undefined,
      download_url: form.downloadUrl.trim() || undefined,
      external_url: form.externalUrl.trim() || undefined,
      license: form.license.trim() || undefined,
      author_contributions: form.authorContributions.trim() || undefined,
      funding: form.funding.trim() || undefined,
      coi_statement: form.coiStatement.trim() || undefined,
      data_availability: form.dataAvailability.trim() || undefined,
      publish_at: toPublishAtISO(form.publishAt),
    }

    try {
      // 发布规范确认是账号级门禁：勾选后先把当前版本记到账号，再提交作品。
      // 端点幂等，老用户重复确认不会加经验，也不会产生额外记录。
      if (editId === undefined && form.declRules) {
        await api.post('/gamification/rules/ack')
      }
      let created: SubmissionResponse
      if (editId !== undefined) {
        created = await updateMut.mutateAsync({ id: editId, body })
        // 上传会重新转换并写 markdown_path；必须先把文件传完，再保存编辑器
        // 正文，否则作者在预览里改过的正文会被上传转换结果覆盖（旧顺序
        // 正是 create→saveBody→upload，下载件/网页与编辑器可能分叉）。
        if (form.file) {
          try {
            await uploadMut.mutateAsync({ id: editId, file: form.file })
          } catch (err) {
            toast.error(en ? 'Attachment upload failed. Your file is still selected. Retry saving here.'
              : '附件上传失败。已保留所选文件，请在本页重试保存。', {
              description: extractError(err, ''),
            })
            return
          }
        }
        if (form.body.trim() !== '') {
          await saveBodyMut.mutateAsync({ id: editId, content: form.body })
        }
        toast.success('作品已更新')
      } else {
        created = await createMut.mutateAsync(body)
        if (form.file) {
          try {
            await uploadMut.mutateAsync({ id: created.id, file: form.file })
          } catch (err) {
            // 文件上传失败不阻塞主流程：元数据已提交，作者可在详情页补传
            toast.warning(extractError(err, '文件上传失败，可稍后在详情页补传'))
          }
        }
        if (form.body.trim() !== '') {
          await saveBodyMut.mutateAsync({ id: created.id, content: form.body })
        }
        // 草稿已落地为正式作品，清掉本地和云端草稿
        try {
          localStorage.removeItem(DRAFT_KEY)
        } catch {
          // ignore
        }
        void deleteDraftMut.mutate()
        const detail = en ? 'Submitted. Awaiting editorial processing.' : '已提交，等待内容整理处理'
        if (!showXp('submission', created.xp_awarded, { detail })) toast.success(detail)
      }

      // 封面选择只在作者明确改过时写；不改动历史自定义上传封面。
      // 此时只提交 opacity 也能单独保存，不会清掉当前封面。
      // 新建时若未选，由物化阶段按学科确定性回填默认图。
      const initialCover = editId !== undefined ? (editSubQ.data?.cover_image ?? '') : ''
      const initialOpacity = editId !== undefined ? (editSubQ.data?.cover_opacity ?? 0.9) : 0.9
      const chosenCover = form.coverImage.trim()
      const coverChanged = chosenCover !== initialCover
      const opacityChanged = Math.abs(form.coverOpacity - initialOpacity) > 0.001
      if (
        opacityChanged ||
        (coverChanged && (chosenCover === '' || chosenCover.startsWith('/covers/')))
      ) {
        try {
          await coverMut.mutateAsync({
            id: created.id,
            ...(coverChanged ? { coverImage: chosenCover || null } : {}),
            ...(opacityChanged ? { opacity: form.coverOpacity } : {}),
          })
        } catch (err) {
          toast.warning(
            extractError(err, '封面保存失败，可稍后在作品详情里重新选择'),
          )
        }
      }
      saveLastSubmissionConfig({
        authors: form.authors,
        affiliations: form.affiliations,
        correspondingAuthorEmail: form.correspondingAuthorEmail,
        license: form.license,
      })
      // 回到列表页；列表会自动 invalidate，新提交出现在第一行
      void navigate({ to: '/submissions' })
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: unknown } } })
        ?.response?.data?.detail as { code?: string } | string | undefined
      const code =
        typeof detail === 'object' && detail !== null ? detail.code : undefined
      if (code === 'rules_ack_required') {
        toast.error('提交前需要先阅读并确认《写作与发布规范》', {
          description: '正在为你打开确认页…',
          duration: 6000,
        })
        void navigate({ to: '/guide', search: { tab: 'authors' } })
        return
      }
      toast.error(
        extractError(err, editId !== undefined ? '更新失败' : '提交失败'),
      )
    }
  }

  const fieldError = (key: string): boolean => {
    if (!visited[step]) return false
    return gates.find((g) => g.key === key)?.ok === false
  }

  /** 当前表单 → 服务端同源排版 PDF（与预览同一题录顺序）。 */
  const downloadStudioPdf = async () => {
    if (pdfBusy) return
    setPdfBusy(true)
    try {
      const res = await api.post(
        '/submissions/studio-pdf',
        {
          title: form.title,
          authors: parseListField(form.authors),
          affiliations: form.affiliations,
          abstract: form.abstract,
          keywords: parseListField(form.keywords),
          body: form.body,
          doi: form.doi,
          funding: form.funding,
          clc: form.clc,
          license: form.license,
          track: form.type === 'paper' ? 'paper' : 'essay',
        },
        { responseType: 'blob' },
      )
      const blob = res.data as Blob
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(form.title || 'paper').slice(0, 40)}-排版.pdf`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('排版 PDF 已生成')
    } catch {
      toast.error('排版 PDF 生成失败，可再试一次。')
    } finally {
      setPdfBusy(false)
    }
  }

  // -----------------------------------------------------------------------
  // 渲染
  // -----------------------------------------------------------------------
  return (
    <div className="w-full pb-24 sm:pb-4">
      {/* 顶部：标题 + 草稿状态 */}
      <Masthead title={editId !== undefined ? '修改作品' : '写一篇'}
        note={<>分三步：先给稿，再校对信息，最后预览确认。草稿会自动存在本机和登录账号里。
          <HelpTip
            className="ml-1"
            text="研究长文与荒诞写作可以申请互评；自由创作不套固定格式，只做发布前的基础校对。"
          /></>}
        actions={<div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {savedAt && editId === undefined && (
            <span className="inline-flex items-center gap-1">
              <Save className="h-3.5 w-3.5" />
              本机 · {savedAt.toLocaleTimeString()}
            </span>
          )}
          {cloudSavedAt && editId === undefined && (
            <span className="inline-flex items-center gap-1">
              <Save className="h-3.5 w-3.5" />
              云端 · {cloudSavedAt.toLocaleTimeString()}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            aria-haspopup="dialog"
            onClick={() => setProofOpen(true)}
          >
            <Eye className="h-4 w-4" />
            排版预览
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate({ to: '/submissions' })}
          >
            <ChevronLeft className="h-4 w-4" />
            返回列表
          </Button>
        </div>} />

      {editId === undefined && serverDraftQ.data?.draft && (draftMeta?.expired || draftMeta?.needs_renew) ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <span>
            {draftMeta?.expired
              ? '这份云端草稿已超过 90 天，建议续存或尽快写完发布。'
              : `云端草稿还有 ${draftMeta?.days_left ?? 0} 天到期（草稿保留 90 天）。`}
          </span>
          <Button size="sm" variant="outline" disabled={refreshDraft.isPending} onClick={() => refreshDraft.mutate()}>
            {refreshDraft.isPending ? '续存中…' : '续存 90 天'}
          </Button>
        </div>
      ) : null}

      {hasFromQuestion ? (
        <div className="question-origin mb-4" aria-live="polite">
          <div className="min-w-0 flex-1">
            <p className="question-origin-kicker">从问题开始</p>
            {originQuestionQ.isLoading ? (
              <p className="question-origin-note">
                <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />
                正在把原问题带进来…
              </p>
            ) : originQuestionQ.isError ? (
              <p className="question-origin-note">
                <AlertCircle className="mr-1 inline h-3.5 w-3.5" />
                原问题没读出来，预填没有生效；你仍可以先手写。
              </p>
            ) : originInvalid ? (
              <p className="question-origin-note">这个链接不是问题，所以没有预填。</p>
            ) : originQuestion ? (
              <>
                <Link
                  to="/forum/$topicId"
                  params={{ topicId: String(originQuestion.id) }}
                  className="question-origin-title"
                >
                  {originQuestion.title}
                </Link>
                <p className="question-origin-note">
                  {originConflict
                    ? '你有一份未完成草稿，已先保留。要使用问题骨架，可以替换标题与正文。'
                    : '标题、正文骨架和「小问题」标签已带入；下面可以直接接着写。'}
                </p>
              </>
            ) : (
              <p className="question-origin-note">正在读取原问题…</p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {originQuestionQ.isError ? (
              <Button type="button" size="sm" variant="outline" onClick={retryOriginQuestion}>
                再试一次
              </Button>
            ) : null}
            {originConflict && originQuestion ? (
              <Button type="button" size="sm" onClick={applyOriginQuestion}>
                用问题骨架替换标题与正文
              </Button>
            ) : null}
            {originQuestion ? (
              <Link
                to="/forum/$topicId"
                params={{ topicId: String(originQuestion.id) }}
                className="question-origin-back"
              >
                回到原问题
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_400px]">
        {/* 左侧：步骤导航（桌面纵向；移动横向可滑动） */}
        <nav
          aria-label="作品步骤"
          className="grid grid-cols-4 gap-1.5 pb-2 lg:flex lg:flex-col lg:gap-2 lg:pb-0"
        >
          {STEPS.map((s) => {
            const state = stepGateState[s.id]
            const isActive = step === s.id
            const showRed = visited[s.id] && state.failedCount > 0
            const showDone = visited[s.id] && state.done && !isActive
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => goTo(s.id)}
                className={[
                  'flex min-w-0 flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center transition-colors lg:w-full lg:flex-row lg:items-center lg:gap-3 lg:px-3 lg:py-2.5 lg:text-left',
                  isActive
                    ? 'border-primary bg-primary/5'
                    : showRed
                      ? 'border-destructive/50 bg-destructive/5'
                      : 'border-border bg-card hover:bg-muted/40',
                ].join(' ')}
              >
                <span
                  className={[
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : showDone
                        ? 'bg-emerald-500 text-white'
                        : showRed
                          ? 'bg-destructive text-white'
                          : 'bg-muted text-muted-foreground',
                  ].join(' ')}
                >
                  {showDone ? <Check className="h-4 w-4" /> : s.id + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-[11px] font-medium leading-tight lg:truncate lg:text-sm">
                    {s.title}
                    {showRed && (
                      <span className="ml-1 hidden text-xs text-destructive lg:inline">
                        · {state.failedCount} 项待补
                      </span>
                    )}
                  </span>
                  <span className="hidden truncate text-xs text-muted-foreground lg:block">
                    {s.hint}
                  </span>
                </span>
              </button>
            )
          })}
        </nav>

        {/* 右侧：当前步骤 */}
        <div className="min-w-0">
          <div className="rounded-lg border bg-card p-5 sm:p-6">
            {step === 0 && (
              <StepUpload
                form={form}
                set={set}
                acceptAttr={acceptAttr}
                uploadMaxMb={uploadMaxMb}
                fileInputRef={fileInputRef}
                onPickFile={onPickFile}
                converting={converting}
                snapshotKey={
                  editId !== undefined
                    ? `submission-${editId}`
                    : 'submission-wizard-new'
                }
              />
            )}
            {step === 1 && (
              <>
                <StepBibliography
                  form={form}
                  set={set}
                  fieldError={fieldError}
                />
                <div className="mt-6 border-t pt-6">
                  <StepAuthors form={form} set={set} fieldError={fieldError} />
                </div>
              </>
            )}
            {step === 2 && (
              <StepReview
                form={form}
                missing={missing}
                issues={issues}
                blockers={blockers}
                warnings={warnings}
                firstBlockerRef={firstBlockerRef}
                uploadMaxMb={uploadMaxMb}
                onCoverChange={(value) => set('coverImage', value)}
                onCoverOpacityChange={(value) => set('coverOpacity', value)}
                onPublishAtChange={(value) => set('publishAt', value)}
              />
            )}

            {/* 底部按钮区 */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <div className="text-xs text-muted-foreground">
                {step > 0 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => goTo(step - 1)}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    上一步
                  </Button>
                ) : (
                  <span />
                )}
              </div>
              <div className="flex items-center gap-2">
                {blockers.length > 0 && step === 2 && (
                  <span className="inline-flex items-center gap-1 text-xs text-destructive">
                    <AlertCircle className="h-3.5 w-3.5" />
                    {blockers.length} 个阻断项待处理
                    {warnings.length > 0 ? `，另有 ${warnings.length} 个提醒项` : ''}
                  </span>
                )}
                {missingCount > 0 && step === 2 && (
                  <span className="inline-flex items-center gap-1 text-xs text-destructive">
                    <AlertCircle className="h-3.5 w-3.5" />
                    还差 {missingCount} 项：
                    {missing.map((m) => m.label).join('、')}
                  </span>
                )}
                {step < 2 ? (
                  <Button
                    onClick={() => {
                      if (!canProceed) {
                        // 只有用户真的想进入下一步时才亮红框，避免一打开编辑器
                        // 就满屏错误态。
                        setVisited((prev) => prev.map((v, i) => (i === step ? true : v)))
                        return
                      }
                      goTo(step + 1)
                    }}
                  >
                    下一步
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    onClick={onSubmit}
                    disabled={
                      missingCount > 0 ||
                      blockers.length > 0 ||
                      createMut.isPending ||
                      updateMut.isPending ||
                      uploadMut.isPending
                    }
                  >
                    {(createMut.isPending || updateMut.isPending) && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    {editId !== undefined
                      ? updateMut.isPending
                        ? '保存中…'
                        : '保存修改'
                      : createMut.isPending
                        ? '投稿中…'
                        : blockers.length > 0
                          ? `${blockers.length} 个阻断项待处理`
                          : missingCount > 0
                            ? `还差 ${missingCount} 项`
                            : '投稿'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 宽屏常驻右栏：边写边看纸面，不必反复开抽屉。 */}
        {showSidePreview && !proofOpen ? (
        <aside aria-labelledby="proof-side-title" className="min-w-0">
          <h2 id="proof-side-title" className="sr-only">排版预览</h2>
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-lg border bg-card p-3">
            <PaperProof
              title={form.title}
              authors={parseListField(form.authors)}
              affiliations={form.affiliations}
              abstract={form.abstract}
              keywords={parseListField(form.keywords)}
              body={form.body}
              doi={form.doi}
              funding={form.funding}
                  license={form.license}
              track={form.type === 'paper' ? 'paper' : 'essay'}
              onDownloadPdf={downloadStudioPdf}
              pdfBusy={pdfBusy}
            />
          </div>
        </aside>
        ) : null}
      </div>

      <Dialog open={proofOpen} onOpenChange={setProofOpen}>
        <DialogContent className="max-h-[90dvh] w-[min(96vw,56rem)] overflow-y-auto p-0 sm:max-w-4xl">
          <DialogHeader className="sr-only">
            <DialogTitle>文章排版预览</DialogTitle>
          </DialogHeader>
          <PaperProof
            title={form.title}
            authors={parseListField(form.authors)}
            affiliations={form.affiliations}
            abstract={form.abstract}
            keywords={parseListField(form.keywords)}
            body={form.body}
            doi={form.doi}
            funding={form.funding}
              license={form.license}
            track={form.type === 'paper' ? 'paper' : 'essay'}
            onDownloadPdf={downloadStudioPdf}
            pdfBusy={pdfBusy}
          />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={pendingReplace !== null}
        title="用识别结果替换当前正文？"
        description="当前编辑器里已有正文。替换后原内容会被覆盖，但文件仍会随作品上传；如需保留，请先复制或保存草稿。"
        confirmText="替换正文"
        cancelText="保留当前正文"
        destructive
        onConfirm={() => {
          const next = pendingReplace
          if (!next) return
          setPendingReplace(null)
          applyConvertedMarkdown(next.markdown, next.warnings)
        }}
        onOpenChange={(open) => !open && setPendingReplace(null)}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// 子步骤组件
// ---------------------------------------------------------------------------

function StepBibliography({
  form,
  set,
  fieldError,
}: {
  form: WizardForm
  set: <K extends keyof WizardForm>(key: K, value: WizardForm[K]) => void
  fieldError: (key: string) => boolean
}) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">校对信息</h2>
        <p className="text-sm text-muted-foreground">
          标题、开头、主话题是必填；分类、年份、DOI、CLC 都收在下面的选填区，能自动识别的已经替你填好。
        </p>
      </div>

      {/* 作品类型：赛道配置在 lib/submission-kinds.ts，后续新增赛道只加一条数据。 */}
      <div className="max-w-2xl space-y-2">
        <Label htmlFor="w-kind">作品类型</Label>
        <Select
          value={submissionKindId(form.type, form.paperKind)}
          onValueChange={(id) => {
            const kind = findSubmissionKind(id)
            set('type', kind.type)
            set('paperKind', kind.paperKind)
          }}
        >
          <SelectTrigger
            id="w-kind"
            className={[
              'h-11 w-full bg-background',
              form.type === 'paper' && form.paperKind === 'absurd'
                ? 'border-absurd'
                : '',
            ].join(' ')}
          >
            <SelectValue placeholder="选择作品类型" />
          </SelectTrigger>
          <SelectContent>
            {SUBMISSION_KINDS.map((kind) => (
              <SelectItem key={kind.id} value={kind.id}>
                <span className="flex w-full items-center justify-between gap-4">
                  <span>{kind.label}</span>
                  {kind.badge ? (
                    <span className="text-[11px] text-muted-foreground">{kind.badge}</span>
                  ) : null}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {findSubmissionKind(submissionKindId(form.type, form.paperKind)).description}
        </p>
        <p className="text-[11px] leading-5 text-muted-foreground">
          选择类型会决定写作骨架、页面版式与能否申请互评；后续新增的赛道也会出现在这个下拉里。
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="w-title">
          标题 <span className="text-destructive">*</span>
        </Label>
        <Input
          id="w-title"
          value={form.title}
          onChange={(e) => set('title', e.target.value)}
          placeholder="一句话说清这篇作品讲什么"
          className={fieldError('title') ? 'border-destructive' : ''}
        />
        {fieldError('title') && <FieldError>还没写标题</FieldError>}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="w-discipline">
            主话题 <span className="text-destructive">*</span>
          </Label>
          <select
            id="w-discipline"
            value={form.discipline}
            onChange={(e) => set('discipline', e.target.value)}
            className={`h-10 w-full rounded-md border bg-background px-3 text-sm ${
              fieldError('discipline') ? 'border-destructive' : 'border-input'
            }`}
          >
            <option value="">先选一个主话题</option>
            {DISCIPLINES.map((category) => (
              <optgroup key={category.category} label={category.category}>
                {category.items.map((d) => (
                  <option key={d.code} value={d.name}>
                    {d.name}（{d.code}）
                  </option>
                ))}
              </optgroup>
            ))}
            {form.discipline &&
            !DISCIPLINES.some((c) => c.items.some((d) => d.name === form.discipline)) ? (
              <option value={form.discipline}>{form.discipline}（当前填写）</option>
            ) : null}
          </select>
          {fieldError('discipline') && <FieldError>先选一个主话题</FieldError>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="w-subdiscipline">细分方向（选填）</Label>
          <Input
            id="w-subdiscipline"
            list="w-subdiscipline-options"
            value={form.subdiscipline}
            onChange={(e) => set('subdiscipline', e.target.value)}
            placeholder="更细的话题，可留空"
          />
          <datalist id="w-subdiscipline-options">
            {DISCIPLINES.flatMap((c) => c.items).map((d) => (
              <option key={d.code} value={d.name}>
                {d.name}（{d.code}）
              </option>
            ))}
          </datalist>
        </div>
      </div>

      <ExpertiseCoverage currentDiscipline={form.discipline} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="w-section">分类（选填）</Label>
          <select
            id="w-section"
            value={form.articleSection}
            onChange={(e) => set('articleSection', e.target.value)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">自动归入默认分类，之后可调整</option>
            {ARTICLE_SECTION_OPTIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            分类只做浏览分组，不改变作品类型；公开后进入内容库对应分类。
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="w-issue-part">合集主题（选填）</Label>
          <Input
            id="w-issue-part"
            list="w-issue-part-options"
            value={form.issuePart}
            onChange={(e) => set('issuePart', e.target.value)}
            placeholder="如：系统与故障"
          />
          <datalist id="w-issue-part-options">
            {ISSUE_PART_OPTIONS.map((part) => (
              <option key={part} value={part} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="w-abstract">
          开头 <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id="w-abstract"
          rows={6}
          value={form.abstract}
          onChange={(e) => set('abstract', e.target.value)}
          placeholder="两三百字，写清你想说什么、怎么写的、最后落在哪。自由创作可以只写故事梗概。"
          className={fieldError('abstract') ? 'border-destructive' : ''}
        />
        {fieldError('abstract') && <FieldError>还没写开头</FieldError>}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="w-keywords">关键词（选填，逗号分隔）</Label>
          <Input
            id="w-keywords"
            value={form.keywords}
            onChange={(e) => set('keywords', e.target.value)}
            placeholder="例如：大语言模型, Agent, RAG；不填也能提交"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="w-tags">目录标签（选填，逗号分隔）</Label>
          <Input
            id="w-tags"
            value={form.tags}
            onChange={(e) => set('tags', e.target.value)}
            placeholder="例如：小问题, 方法之争"
          />
          <p className="text-[11px] leading-5 text-muted-foreground">
            标签决定文章归到哪个书架；从问题进来的稿会自动加「小问题」。
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="w-year">年份</Label>
          <select
            id="w-year"
            value={form.year}
            onChange={(e) => set('year', e.target.value)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            {YEAR_OPTIONS.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="w-venue">来源 / 首发平台（选填）</Label>
          <Input
            id="w-venue"
            value={form.venue}
            onChange={(e) => set('venue', e.target.value)}
            placeholder="若已有正式出处"
          />
        </div>
      </div>

      <details className="rounded-lg border bg-muted/10 p-3">
        <summary className="cursor-pointer text-sm font-medium">
          出版与分类号（选填）
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            有 DOI / CLC 就填，没有不影响提交
          </span>
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="w-doi">DOI</Label>
            <Input
              id="w-doi"
              value={form.doi}
              onChange={(e) => set('doi', e.target.value)}
              placeholder="10.xxxx/xxxxx"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="w-clc">中图分类号（CLC）</Label>
            <Input
              id="w-clc"
              value={form.clc}
              onChange={(e) => set('clc', e.target.value)}
              placeholder="如 I247.5"
            />
          </div>
        </div>
      </details>
    </div>
  )
}

function StepUpload({
  form,
  set,
  acceptAttr,
  uploadMaxMb,
  fileInputRef,
  onPickFile,
  converting,
  snapshotKey,
}: {
  form: WizardForm
  set: <K extends keyof WizardForm>(key: K, value: WizardForm[K]) => void
  acceptAttr: string
  uploadMaxMb: number
  fileInputRef: React.RefObject<HTMLInputElement | null>
  onPickFile: (f: File) => void
  converting: boolean
  snapshotKey: string
}) {
  const hasRefsHeading = RE_REFS_HEADING.test(form.body)
  const [sourcePreviewOpen, setSourcePreviewOpen] = useState(false)
  const [sourcePreview, setSourcePreview] = useState<{
    token: string
    pages: number
  } | null>(null)
  const [sourcePreviewLoading, setSourcePreviewLoading] = useState(false)

  const openSourcePreview = async () => {
    if (!form.file) {
      toast.error('请先选择要预览的 Word / PDF 文件')
      return
    }
    setSourcePreviewLoading(true)
    try {
      const preview = await previewUploadedSourcePages(form.file)
      setSourcePreview(preview)
      setSourcePreviewOpen(true)
    } catch (err) {
      toast.error(
        extractError(err, '原件预览失败；可先上传，服务器会在上传后解析'),
      )
    } finally {
      setSourcePreviewLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">先给稿</h2>
        <p className="text-sm text-muted-foreground">
          先上传 Word /
          PDF，系统识别后自动填到下面的正文；也可以直接在线写。两条都保留时，以你在编辑器里最终改定的正文为准。
        </p>
      </div>

      {/* 1. 上传优先：人的动作是“先给稿，再校对”，不是先面对一个空编辑器。 */}
      <section className="rounded-lg border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
                1
              </span>
              <h3 className="text-sm font-semibold">上传 Word / PDF</h3>
              <Badge variant="secondary" className="text-[10px]">
                可选 · 推荐
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              选完文件就会自动识别并回填正文，不需要先上传。DOCX 识别最稳；PDF
              识别后会转成可编辑正文。
            </p>
          </div>
          {form.file && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sourcePreviewLoading}
              onClick={() => void openSourcePreview()}
            >
              {sourcePreviewLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              原件预览
            </Button>
          )}
        </div>

        <div className="rounded-lg border border-dashed bg-card p-3">
          <input
            ref={fileInputRef}
            type="file"
            accept={acceptAttr}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onPickFile(f)
              e.target.value = ''
            }}
          />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {form.file ? (
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <FileText className="h-7 w-7 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {form.file.name}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {(form.file.size / 1024).toFixed(0)} KB ·
                    {converting
                      ? ' 正在识别并回填正文…'
                      : ' 已识别，可在下方正文继续修改'}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0 text-destructive"
                  onClick={() => set('file', null)}
                >
                  <X className="h-4 w-4" />
                  移除
                </Button>
              </div>
            ) : (
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <Upload className="h-7 w-7 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-foreground">
                    还没有选择文件
                  </div>
                  <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    支持 DOCX / PDF 等 {acceptAttr.split(',').length}{' '}
                    种格式，单文件 ≤ {uploadMaxMb} MB
                  </div>
                </div>
              </div>
            )}
            <Button
              type="button"
              variant={form.file ? 'outline' : 'default'}
              size="sm"
              disabled={converting}
              className="w-full sm:w-auto"
              onClick={() => fileInputRef.current?.click()}
            >
              {converting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              {form.file ? '替换文件' : '选择文件'}
            </Button>
          </div>
        </div>
        {converting && (
          <p className="mt-2 flex items-center gap-2 text-xs text-primary">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            正在识别文档结构并填入正文，请稍候…
          </p>
        )}
      </section>

      {/* 2. 正文：上传后自动回填到这里，校对/修改都在这一块完成。 */}
      <section className="rounded-lg border bg-card p-4 sm:p-5">
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
                2
              </span>
              <h3 className="text-sm font-semibold">在线正文（Markdown）</h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              这里就是最终投稿与 Word/PDF
              导出使用的正文。上方识别结果会自动填进来。
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {hasRefsHeading ? (
              <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                已附出处说明
              </Badge>
            ) : (
              <Badge variant="outline">出处说明可选</Badge>
            )}
          </div>
        </div>
        <MarkdownEditor
          value={form.body}
          onChange={(v) => set('body', v)}
          minHeight={320}
          placeholder={
            '# 1 起因\n\n# 2 经过\n\n# 3 结果\n\n# 4 我想说的\n\n正文可以自由分段。'
          }
          testId="wizard-body-editor"
          snapshotKey={snapshotKey}
          onUploadImage={(file) => uploadMediaImage(file, 'submission')}
        />
      </section>

      {/* 3. 规范与模板：不常看，收进折叠；需要时再展开，不再占正文上方一整屏。 */}
      <details className="rounded-lg border border-dashed bg-card px-3 py-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none font-medium text-foreground">
          排版与文件说明（可选）
        </summary>
        <ul className="mt-2 list-inside list-disc space-y-1 leading-relaxed">
          <li>
            允许格式：{acceptAttr.split(',').join(' / ')} 等；单文件 ≤{' '}
            {uploadMaxMb} MB。
          </li>
          <li>
            正文写清标题、开头和分段就好；出处说明可选，不必硬凑条目。
          </li>
          <li>
            版式：先下载
            <a
              className="mx-1 font-medium text-primary hover:underline"
              href="/templates/rubbish-submission-template.docx"
              download
            >
              Word 模板（推荐）
            </a>
            照着改；逐项设置见
            <a
              className="mx-1 font-medium text-primary hover:underline"
              href="/templates/rubbish-submission-template-word.md"
              download
            >
              排版说明
            </a>
            ，完整细则见
            <a
              className="mx-1 font-medium text-primary hover:underline"
              href="/templates/rubbish-editorial-standards.md"
              download
            >
              发布规范
            </a>
            ，写法见
            <a
              className="mx-1 font-medium text-primary hover:underline"
              href="/guide?tab=authors"
            >
              写一篇指南
            </a>
            。
          </li>
        </ul>
      </details>

      <Dialog open={sourcePreviewOpen} onOpenChange={setSourcePreviewOpen}>
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col overflow-hidden rounded-none p-0 sm:h-[86dvh] sm:max-h-[86dvh] sm:w-full sm:max-w-5xl sm:rounded-lg">
          <DialogHeader className="border-b px-4 py-3">
            <DialogTitle className="text-sm">
              原件预览 · {form.file?.name ?? ''}
            </DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 p-2">
            {sourcePreview ? (
              <AuthPngPreview
                baseUrl={`/submissions/source-preview/${sourcePreview.token}`}
                pages={sourcePreview.pages}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                正在生成原件预览…
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 4. 补充材料：不打断主流程，需要时展开。 */}
      <details className="rounded-lg border bg-card px-3 py-2">
        <summary className="cursor-pointer select-none text-sm font-medium">
          补充材料（代码 / 数据 / 外部链接，可选）
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="w-ext">代码与数据链接</Label>
            <Input
              id="w-ext"
              type="url"
              value={form.externalUrl}
              onChange={(e) => set('externalUrl', e.target.value)}
              placeholder="https://github.com/you/paper"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="w-dl">作品直链</Label>
            <Input
              id="w-dl"
              type="url"
              value={form.downloadUrl}
              onChange={(e) => set('downloadUrl', e.target.value)}
              placeholder="https://…/paper.pdf"
            />
          </div>
        </div>
      </details>
    </div>
  )
}
// 阻断项的改法指引：按检查码给出具体下一步，避免作者只看到“阻断”不知道怎么改。
const BLOCKER_HINTS: Record<string, string> = {
  empty: '先上传 Word / PDF，或在在线正文里写出内容，再提交。',
  placeholder: '把 TODO、待补、XXX、Lorem ipsum 等占位标记删掉或替换成定稿内容。',
}

function ManuscriptCheck({
  issues,
  blockers,
  warnings,
  firstBlockerRef,
}: {
  issues: ManuscriptIssue[]
  blockers: ManuscriptIssue[]
  warnings: ManuscriptIssue[]
  firstBlockerRef: React.RefObject<HTMLLIElement | null>
}) {
  if (issues.length === 0) return null
  const blockerCount = blockers.length
  const warningCount = warnings.length
  return (
    <div className="rounded-lg border p-4 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <ListChecks className="h-4 w-4 text-primary" />
        提交前基础检查
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {blockerCount > 0
          ? `发现 ${blockerCount} 个阻断项、${warningCount} 个提醒项；阻断项处理完才能提交，提醒项请自行确认。`
          : warningCount > 0
            ? `发现 ${warningCount} 个提醒项，请确认是否需要调整；不阻断提交。`
            : '未发现编号、引用序号或重复段落等明显问题。'}
      </p>
      {issues.length > 0 ? (
        <details open={blockerCount > 0} className="mt-2">
          <summary className="cursor-pointer text-xs text-primary">
            查看 {issues.length} 条检查结果
          </summary>
          <ul className="mt-2 space-y-2">
            {issues.map((issue: ManuscriptIssue, index) => {
              const isBlocker = issue.level === 'blocker'
              const hint = isBlocker ? BLOCKER_HINTS[issue.code] : undefined
              return (
                <li
                  key={`${issue.code}-${issue.line ?? 0}-${index}`}
                  ref={
                    isBlocker && index === issues.findIndex((i) => i.level === 'blocker')
                      ? firstBlockerRef
                      : undefined
                  }
                  tabIndex={isBlocker ? -1 : undefined}
                  className="flex items-start gap-2 text-xs"
                >
                  <span
                    className={
                      isBlocker
                        ? 'shrink-0 rounded bg-destructive/10 px-1.5 py-0.5 text-destructive'
                        : 'shrink-0 rounded bg-muted px-1.5 py-0.5 text-muted-foreground'
                    }
                  >
                    {isBlocker ? '阻断' : issue.level === 'warning' ? '提醒' : '提示'}
                  </span>
                  <span className="min-w-0">
                    {issue.message}
                    <span className="ml-1 text-muted-foreground">
                      {issue.line ? `第 ${issue.line} 行 · ` : ''}
                      {issue.code}
                    </span>
                    {hint && (
                      <span className="mt-0.5 block text-muted-foreground">怎么改：{hint}</span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

function StepReview({
  form,
  missing,
  issues,
  blockers,
  warnings,
  firstBlockerRef,
  uploadMaxMb,
  onCoverChange,
  onCoverOpacityChange,
  onPublishAtChange,
}: {
  form: WizardForm
  missing: { key: string; label: string }[]
  issues: ManuscriptIssue[]
  blockers: ManuscriptIssue[]
  warnings: ManuscriptIssue[]
  firstBlockerRef: React.RefObject<HTMLLIElement | null>
  uploadMaxMb: number
  onCoverChange: (value: string) => void
  onCoverOpacityChange: (value: number) => void
  onPublishAtChange: (value: string) => void
}) {
  const authors = parseListField(form.authors)
  const keywords = parseListField(form.keywords)
  const firstPara =
    form.abstract
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean)[0] ?? ''
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">预览并确认</h2>
        <p className="text-sm text-muted-foreground">
          通读无误后点击下方按钮完成。内容整理会先做基础检查，不用重复发送。
        </p>
      </div>

      <CoverPicker
        value={form.coverImage}
        discipline={form.discipline}
        title={form.title}
        abstract={form.abstract}
        meta={[form.discipline, authors[0]].filter(Boolean).join(' · ')}
        opacity={form.coverOpacity}
        onOpacityChange={onCoverOpacityChange}
        onChange={onCoverChange}
      />

      <ManuscriptCheck
        issues={issues}
        blockers={blockers}
        warnings={warnings}
        firstBlockerRef={firstBlockerRef}
      />

      {missing.length > 0 && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <div className="mb-1 flex items-center gap-1.5 font-medium">
            <AlertCircle className="h-4 w-4" />
            还有 {missing.length} 项未完成
          </div>
          <ul className="list-inside list-disc text-xs">
            {missing.map((m) => (
              <li key={m.key}>{m.label}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-lg border p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Label htmlFor="publish-at" className="text-sm font-medium">
              预约公开（可选）
            </Label>
            <p className="mt-1 max-w-lg text-xs leading-relaxed text-muted-foreground">
              通过审稿后，到点自动公开并给关注你的读者发一条更新；
              留空则通过后立即公开。预约时间不会绕过评审。
            </p>
          </div>
          {form.publishAt ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => onPublishAtChange('')}
            >
              不预约
            </Button>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input
            id="publish-at"
            type="datetime-local"
            className="w-full sm:w-64"
            min={toLocalDateTimeInput(new Date().toISOString())}
            value={form.publishAt}
            onChange={(event) => onPublishAtChange(event.target.value)}
          />
          <span className="text-xs text-muted-foreground">
            本地时区 {Intl.DateTimeFormat().resolvedOptions().timeZone}
          </span>
        </div>
      </div>

      <div className="space-y-3 rounded-lg border p-4 text-sm">
        <div>
          <div className="text-xs text-muted-foreground">标题</div>
          <div className="mt-0.5 font-medium">{form.title || '—'}</div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="text-xs text-muted-foreground">类型</div>
            <div>{submissionKindLabel(form.type, form.paperKind)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">主话题</div>
            <div>{form.discipline || '—'}</div>
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">开头（首段）</div>
          <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
            {firstPara || '—'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {keywords.length > 0 ? (
            keywords.map((k) => (
              <Badge key={k} variant="secondary">
                {k}
              </Badge>
            ))
          ) : (
            <span className="text-xs text-muted-foreground">关键词未填</span>
          )}
        </div>
        <div>
          <div className="text-xs text-muted-foreground">署名</div>
          <div className="mt-0.5">
            {authors.length > 0 ? authors.join('、') : '—'}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">作品文件</div>
          <div className="mt-0.5">
            {form.file ? (
              <span>
                {form.file.name} · {(form.file.size / 1024).toFixed(0)} KB（≤{' '}
                {uploadMaxMb} MB）
              </span>
            ) : form.body.trim() ? (
              <span>使用在线正文（{form.body.length} 字）</span>
            ) : (
              <span className="text-destructive">
                未上传文件，也未填写在线正文
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <DeclBadge ok={form.declOriginal} label="原创性声明" />
          <DeclBadge ok={form.declConfidential} label="保密声明" />
          <DeclBadge ok={form.declCopyright} label="版权许可" />
          <DeclBadge ok={form.declRules} label="发布规范" />
        </div>
      </div>

      {form.body.trim() ? (
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
            展开成稿预览
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              （{form.body.length} 字，按发布版式排版）
            </span>
          </summary>
          <div className="border-t p-4">
            <PaperProof
              title={form.title}
              authors={authors}
              affiliations={form.affiliations}
              abstract={form.abstract}
              keywords={keywords}
              body={form.body}
              doi={form.doi}
              funding={form.funding}
              license={form.license}
              track={form.type === 'paper' ? 'paper' : 'essay'}
            />
          </div>
        </details>
      ) : (
        <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          还没有正文，无法生成发布效果预览。请先上传 Word/PDF 或填写在线正文。
        </div>
      )}
    </div>
  )
}
