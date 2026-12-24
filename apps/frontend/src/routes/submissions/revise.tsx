import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  createFileRoute,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowLeft,
  Coins,
  ExternalLink,
  Save,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'
import { getAuthState } from '@/lib/auth'
import { isEditorRole } from '@/lib/editor-roles'
import { useAuth } from '@/hooks/use-auth'
import { extractError, parseListField } from '@/lib/utils'
import { uploadMediaImage } from '@/lib/media'
import { useSubmission, useSubmissionMarkdown } from '@/hooks/api/use-modules'
import {
  useRevisePublishedSubmission,
  type PublishedRevisionInput,
} from '@/hooks/api/use-submissions'
import { useWallet } from '@/hooks/api/use-currency'
import { bodyForEdit } from '@/routes/write/-model'
import { MarkdownEditor } from '@/components/common/markdown-editor'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Masthead } from '@/components/layout/masthead'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

interface ReviseSearch {
  id?: number
}

interface RevisionForm {
  title: string
  authorsText: string
  year: string
  venue: string
  discipline: string
  subdiscipline: string
  keywordsText: string
  tagsText: string
  abstract: string
  preview: string
  license: string
  authorContributions: string
  funding: string
  coiStatement: string
  dataAvailability: string
  body: string
  changeNote: string
}

const EMPTY_FORM: RevisionForm = {
  title: '',
  authorsText: '',
  year: String(new Date().getFullYear()),
  venue: '',
  discipline: '',
  subdiscipline: '',
  keywordsText: '',
  tagsText: '',
  abstract: '',
  preview: '',
  license: '',
  authorContributions: '',
  funding: '',
  coiStatement: '',
  dataAvailability: '',
  body: '',
  changeNote: '',
}

function serialize(form: RevisionForm): string {
  return JSON.stringify(form)
}

function parseAuthors(value: string): string[] {
  return value
    .split(/\n|;|；/)
    .map((name) => name.trim())
    .filter(Boolean)
}

export const Route = createFileRoute('/submissions/revise')({
  validateSearch: (search: Record<string, unknown>): ReviseSearch => {
    const id = Number(search.id)
    return Number.isInteger(id) && id > 0 ? { id } : {}
  },
  beforeLoad: ({ location }) => {
    if (!getAuthState().isAuthenticated) {
      throw redirect({
        to: '/login',
        search: {
          redirect:
            location.pathname +
            location.searchStr +
            (location.hash ? '#' + location.hash : ''),
        },
      })
    }
  },
  component: RevisePublishedPage,
})

function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <Label htmlFor={htmlFor}>{label}</Label>
        {hint ? <span className="text-[10px] text-muted-foreground">{hint}</span> : null}
      </div>
      {children}
    </div>
  )
}

function RevisePublishedPage() {
  const { id } = Route.useSearch()
  const navigate = useNavigate()
  const detailQ = useSubmission(id ?? 0)
  const bodyQ = useSubmissionMarkdown(id ?? 0, Boolean(id))
  const wallet = useWallet()
  const revise = useRevisePublishedSubmission()
  const { user, isAdmin } = useAuth()

  const [form, setForm] = useState<RevisionForm>(EMPTY_FORM)
  const [initial, setInitial] = useState('')
  const [loadedId, setLoadedId] = useState<number | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loadedRef = useRef<number | null>(null)

  const detail = detailQ.data
  const cost = wallet.data?.published_revision_cost ?? 10
  const balance = wallet.data?.balance
  // 编辑部/管理员修订别人的已发表文章：不扣作者积分，也不要求钱包余额。
  const staffRevision = Boolean(
    detail && detail.submitted_by !== user?.id && isEditorRole(isAdmin, user?.roles),
  )
  const effectiveCost = staffRevision ? 0 : cost
  const afterBalance = staffRevision
    ? (balance ?? null)
    : balance != null
      ? balance - cost
      : null

  useEffect(() => {
    if (!id || !detail || bodyQ.isLoading || loadedRef.current === id) return
    loadedRef.current = id
    const next: RevisionForm = {
      title: detail.title ?? '',
      authorsText: (detail.authors ?? []).join('\n'),
      year: String(detail.year ?? new Date().getFullYear()),
      venue: detail.venue ?? '',
      discipline: detail.discipline ?? '',
      subdiscipline: detail.subdiscipline ?? '',
      keywordsText: (detail.keywords ?? []).join('，'),
      tagsText: (detail.tags ?? []).join('，'),
      abstract: detail.abstract ?? '',
      preview: detail.preview ?? '',
      license: detail.license ?? '',
      authorContributions: detail.author_contributions ?? '',
      funding: detail.funding ?? '',
      coiStatement: detail.coi_statement ?? '',
      dataAvailability: detail.data_availability ?? '',
      body: bodyForEdit(bodyQ.data?.content ?? '', detail.title ?? ''),
      changeNote: '',
    }
    setForm(next)
    setInitial(serialize(next))
    setLoadedId(id)
  }, [bodyQ.data?.content, bodyQ.isLoading, detail, id])

  const dirty = loadedId != null && serialize(form) !== initial
  const authors = parseAuthors(form.authorsText)
  const insufficient = !staffRevision && balance != null && balance < cost
  const canSave =
    dirty &&
    Boolean(form.title.trim()) &&
    Boolean(form.abstract.trim()) &&
    Boolean(form.body.trim()) &&
    Boolean(form.discipline.trim()) &&
    authors.length > 0 &&
    (staffRevision || (balance != null && !insufficient)) &&
    !revise.isPending

  const goBack = () => {
    if (staffRevision && detail?.resource_id != null) {
      void navigate({
        to: '/catalog/$resourceId',
        params: { resourceId: String(detail.resource_id) },
      })
    } else {
      void navigate({ to: '/studio/works', search: { submission: id } })
    }
  }

  // 浏览器关标签/刷新时也拦一下：正文改了几百字，误触返回最伤。
  useEffect(() => {
    if (!dirty) return
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const set = <K extends keyof RevisionForm>(key: K, value: RevisionForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setError(null)
  }

  const requestSave = () => {
    if (!form.title.trim()) return setError('标题不能为空。')
    if (!form.abstract.trim()) return setError('摘要不能为空。')
    if (!authors.length) return setError('至少保留一位作者。')
    if (!form.body.trim()) return setError('正文不能为空。')
    if (!form.discipline.trim()) return setError('请填写学科。')
    if (!staffRevision) {
      if (balance == null) return setError('积分余额还在加载，请稍后再试。')
      if (insufficient) {
        return setError(`积分不足：这次修订需要 ${cost} 积分，当前余额 ${balance}。`)
      }
    }
    if (!dirty) return setError('内容还没有变化。')
    setError(null)
    setConfirmOpen(true)
  }

  const save = async () => {
    if (!id) return
    const payload: PublishedRevisionInput = {
      title: form.title.trim(),
      authors,
      year: Number(form.year) || new Date().getFullYear(),
      venue: form.venue.trim() || undefined,
      discipline: form.discipline.trim(),
      subdiscipline: form.subdiscipline.trim() || undefined,
      keywords: parseListField(form.keywordsText),
      tags: parseListField(form.tagsText),
      abstract: form.abstract.trim(),
      preview: form.preview.trim(),
      license: form.license.trim() || undefined,
      author_contributions: form.authorContributions.trim() || undefined,
      funding: form.funding.trim() || undefined,
      coi_statement: form.coiStatement.trim() || undefined,
      data_availability: form.dataAvailability.trim() || undefined,
      body_markdown: form.body.trim(),
      change_note: form.changeNote.trim() || undefined,
    }
    try {
      const result = await revise.mutateAsync({ id, body: payload })
      if (staffRevision) {
        toast.success('已更新公开页', {
          description: '编辑部修订不扣作者积分；修改说明只记入审计记录，不对读者公开。',
        })
      } else {
        toast.success(`已更新公开页，扣除 ${result.cost} 积分`, {
          description: `余额 ${result.balance}。修改说明只留在你的积分流水里，不对读者公开。`,
        })
      }
      void navigate({
        to: '/catalog/$resourceId',
        params: { resourceId: String(result.resource_id) },
      })
    } catch (err) {
      const detailValue = (
        err as { response?: { data?: { detail?: unknown } } }
      )?.response?.data?.detail
      if (
        detailValue &&
        typeof detailValue === 'object' &&
        (detailValue as { code?: string }).code === 'insufficient_coins'
      ) {
        const message =
          (detailValue as { message?: string }).message ||
          `积分不足：这次修订需要 ${cost} 积分。`
        setError(message)
        void wallet.refetch()
      } else {
        setError(extractError(err, '修订失败，公开页没有改动'))
      }
    }
  }

  if (!id) {
    return <ErrorState message="缺少要修订的作品编号" onRetry={() => void navigate({ to: '/studio/works' })} />
  }
  if (detailQ.isError) {
    return (
      <ErrorState
        message="加载作品失败"
        onRetry={() => void detailQ.refetch()}
      />
    )
  }
  if (bodyQ.isError) {
    return (
      <ErrorState
        message="正文读取失败，暂时不能修订"
        onRetry={() => void bodyQ.refetch()}
      />
    )
  }
  if (detailQ.isLoading || bodyQ.isLoading || loadedId == null) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-8">
        <LoadingSkeleton rows={6} />
      </div>
    )
  }
  if (!detail) {
    return (
      <ErrorState
        message="加载作品失败"
        onRetry={() => void detailQ.refetch()}
      />
    )
  }
  if (detail.status !== 'accepted' || !detail.resource_id) {
    return (
      <ErrorState
        message="这篇作品还没有公开，不能在这里修订"
        onRetry={() => void navigate({ to: '/studio/works' })}
      />
    )
  }
  if (detail.resource_publication_status !== 'published') {
    return (
      <ErrorState
        message="这篇作品还在刊前整理，等公开后再修订"
        onRetry={() => void navigate({ to: '/studio/works' })}
      />
    )
  }

  const changeNoteCard = (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium">
        <ShieldCheck className="h-3.5 w-3.5 text-primary" />
        修改说明
      </div>
      <p className="mt-1 text-[10px] leading-5 text-muted-foreground">
        {staffRevision
          ? '只记入编辑部审计记录，帮助以后回看这次改了什么；不会公开。'
          : '只记在你的积分流水里，帮助以后回看这次改了什么；不会公开。'}
      </p>
      <Textarea
        className="mt-2 min-h-20"
        value={form.changeNote}
        maxLength={500}
        aria-label={staffRevision ? '编辑说明，只记入审计记录，不会公开' : '修改说明，只记在积分流水里，不会公开'}
        placeholder="例如：修正第二段的年份；补上遗漏的参考文献。"
        onChange={(event) => set('changeNote', event.target.value)}
      />
    </div>
  )

  const costPanel = (
    <div className="space-y-3">
      <div className="rounded-lg border bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Coins className="h-3.5 w-3.5" />
            {staffRevision ? '编辑部修订' : '本次修订'}
          </span>
          <span className="text-[10px] text-muted-foreground">
            {staffRevision ? '不扣作者积分' : '每次保存计费'}
          </span>
        </div>
        <p className="mt-2 text-3xl leading-none tracking-tight tabular-nums">
          {effectiveCost}
          <span className="ml-1 text-xs font-normal text-muted-foreground">积分</span>
        </p>
        <dl className="mt-4 space-y-1.5 border-t pt-3 text-[11px]">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">当前余额</dt>
            <dd className="tabular-nums">{balance ?? '—'}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">保存后</dt>
            <dd className={insufficient ? 'font-medium text-destructive' : 'tabular-nums'}>
              {afterBalance ?? '—'}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-[10px] leading-5 text-muted-foreground">
          {staffRevision
            ? '以管理员/编辑部身份直接更新公开版本，不动作者钱包；改动会写入审计日志。'
            : insufficient
              ? '余额不足，公开页不会改动。可以先去签到或参与社区攒积分。'
              : '保存成功才扣费；余额不足或保存失败，都不会改动公开页。'}
        </p>
        <Button
          type="button"
          className="mt-4 w-full"
          disabled={!canSave}
          onClick={requestSave}
        >
          <Save className="h-4 w-4" />
          {revise.isPending
            ? '正在更新…'
            : staffRevision
              ? '保存并更新公开页'
              : `扣除 ${cost} 积分并更新`}
        </Button>
        <Button
          variant="ghost"
          className="mt-1 w-full"
          onClick={() => {
            if (dirty) setCancelOpen(true)
            else goBack()
          }}
        >
          <ArrowLeft className="h-4 w-4" />
          {staffRevision ? '返回文章' : '回到作品详情'}
        </Button>
        {dirty ? (
          <Button
            variant="ghost"
            className="mt-1 w-full text-muted-foreground hover:text-destructive"
            onClick={() => setCancelOpen(true)}
          >
            放弃这次修改
          </Button>
        ) : null}
      </div>

      {changeNoteCard}
    </div>
  )

  return (
    <div className="mx-auto w-full max-w-6xl pb-28 lg:pb-8">
      <Masthead
        title={staffRevision ? '编辑已发表文章' : '修订已发表'}
        note={
          staffRevision ? (
            <>以编辑部身份修改已发表文章，保存后公开页立即更新，不扣除作者积分。</>
          ) : (
            <>
              保存后公开页立即更新，读者看到的就是这一版。每次保存扣除 {cost} 积分，
              积分不足时不会改动。
            </>
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <a
                href={`/catalog/${detail.resource_id}`}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                看公开页
              </a>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (dirty) setCancelOpen(true)
                else goBack()
              }}
            >
              {staffRevision ? '返回文章' : '作品详情'}
            </Button>
          </div>
        }
      />

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          {error ? (
            <div
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              role="alert"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <section className="rounded-lg border bg-card/70 p-4 sm:p-5">
            <Field label="标题" htmlFor="revise-title">
              <Input
                id="revise-title"
                value={form.title}
                maxLength={1000}
                onChange={(event) => set('title', event.target.value)}
              />
            </Field>
          </section>

          <details className="rounded-lg border bg-card/70 p-4">
            <summary className="cursor-pointer select-none text-sm font-medium">
              题录与摘要（选填，一般不用改）
            </summary>
            <div className="mt-4 space-y-4">
              <p className="text-[11px] leading-5 text-muted-foreground">
                作者一行一位；调整顺序或姓名会重新对齐共同署名位，请核对后再保存。摘要与入口预览留空时，读者看到的是系统自动提取的内容。
              </p>
              <Field label="作者" hint="一行一位" htmlFor="revise-authors">
                <Textarea
                  id="revise-authors"
                  className="min-h-24"
                  value={form.authorsText}
                  onChange={(event) => set('authorsText', event.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="年份" htmlFor="revise-year">
                  <Input
                    id="revise-year"
                    type="number"
                    value={form.year}
                    min={-3000}
                    max={2100}
                    onChange={(event) => set('year', event.target.value)}
                  />
                </Field>
                <Field label="学科" htmlFor="revise-discipline">
                  <Input
                    id="revise-discipline"
                    value={form.discipline}
                    maxLength={100}
                    onChange={(event) => set('discipline', event.target.value)}
                  />
                </Field>
                <Field label="细分方向" hint="可选" htmlFor="revise-subdiscipline">
                  <Input
                    id="revise-subdiscipline"
                    value={form.subdiscipline}
                    maxLength={100}
                    onChange={(event) => set('subdiscipline', event.target.value)}
                  />
                </Field>
              </div>
              <Field label="出处 / 发表处" hint="可选" htmlFor="revise-venue">
                <Input
                  id="revise-venue"
                  value={form.venue}
                  maxLength={500}
                  onChange={(event) => set('venue', event.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="关键词" hint="逗号分隔" htmlFor="revise-keywords">
                  <Input
                    id="revise-keywords"
                    value={form.keywordsText}
                    onChange={(event) => set('keywordsText', event.target.value)}
                  />
                </Field>
                <Field label="目录标签" hint="逗号分隔" htmlFor="revise-tags">
                  <Input
                    id="revise-tags"
                    value={form.tagsText}
                    onChange={(event) => set('tagsText', event.target.value)}
                  />
                </Field>
              </div>
              <Field label="摘要" htmlFor="revise-abstract">
                <Textarea
                  id="revise-abstract"
                  className="min-h-36"
                  value={form.abstract}
                  maxLength={20000}
                  onChange={(event) => set('abstract', event.target.value)}
                />
              </Field>
              <Field label="入口预览" hint="可选" htmlFor="revise-preview">
                <Textarea
                  id="revise-preview"
                  className="min-h-24"
                  value={form.preview}
                  maxLength={5000}
                  onChange={(event) => set('preview', event.target.value)}
                />
              </Field>
            </div>
          </details>

          <section className="rounded-lg border bg-card/70 p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg tracking-tight">正文</h2>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  这里就是公开页与 Word / PDF 下载件共用的正文。
                </p>
              </div>
              <span className="text-[10px] tabular-nums text-muted-foreground">
                {form.body.replace(/\s/g, '').length} 字
              </span>
            </div>
            <MarkdownEditor
              value={form.body}
              onChange={(value) => set('body', value)}
              minHeight={420}
              placeholder="# 小标题&#10;&#10;从这里继续写。"
              testId="revise-body-editor"
              snapshotKey={`published-revision-${id}`}
              onUploadImage={(file) => uploadMediaImage(file, 'submission')}
            />
          </section>

          <details className="rounded-lg border bg-card/70 p-4">
            <summary className="cursor-pointer select-none text-sm font-medium">
              学术声明与许可（可选）
            </summary>
            <div className="mt-4 space-y-4">
              <Field label="许可" htmlFor="revise-license">
                <Input
                  id="revise-license"
                  value={form.license}
                  maxLength={100}
                  placeholder="例如 CC BY 4.0"
                  onChange={(event) => set('license', event.target.value)}
                />
              </Field>
              <Field label="作者贡献" htmlFor="revise-contributions">
                <Textarea
                  id="revise-contributions"
                  className="min-h-20"
                  value={form.authorContributions}
                  maxLength={5000}
                  onChange={(event) => set('authorContributions', event.target.value)}
                />
              </Field>
              <Field label="基金与资助" htmlFor="revise-funding">
                <Textarea
                  id="revise-funding"
                  className="min-h-20"
                  value={form.funding}
                  maxLength={5000}
                  onChange={(event) => set('funding', event.target.value)}
                />
              </Field>
              <Field label="利益冲突声明" htmlFor="revise-coi">
                <Textarea
                  id="revise-coi"
                  className="min-h-20"
                  value={form.coiStatement}
                  maxLength={5000}
                  onChange={(event) => set('coiStatement', event.target.value)}
                />
              </Field>
              <Field label="数据可用性" htmlFor="revise-data">
                <Textarea
                  id="revise-data"
                  className="min-h-20"
                  value={form.dataAvailability}
                  maxLength={5000}
                  onChange={(event) => set('dataAvailability', event.target.value)}
                />
              </Field>
            </div>
          </details>
          <div className="lg:hidden">{changeNoteCard}</div>
        </div>

        <aside className="hidden self-start lg:sticky lg:top-20 lg:block">
          {costPanel}
        </aside>
      </div>

      {/* 手机上把保存动作固定在手边，长表单不用滚到底。 */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-3 py-2.5 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-muted-foreground">
              {staffRevision
                ? '编辑部修订 · 不扣作者积分'
                : `本次修订 ${cost} 积分 · 余额 ${balance ?? '—'}`}
            </p>
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
              {insufficient ? '余额不足，公开页不会改动' : '保存后公开页立即更新'}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              if (dirty) setCancelOpen(true)
              else goBack()
            }}
          >
            取消
          </Button>
          <Button
            type="button"
            disabled={!canSave}
            onClick={requestSave}
          >
            <Save className="h-4 w-4" />
            保存
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={staffRevision ? '直接更新公开页？' : `扣除 ${cost} 积分并更新公开页？`}
        description={
          staffRevision
            ? '这次编辑部修订会立即替换读者看到的版本，不扣除作者积分；改动会写入审计日志。'
            : `这次修订会立即替换读者看到的版本。当前余额 ${balance ?? '—'}，保存后 ${
                afterBalance ?? '—'
              }。余额不足或保存失败时不会改动。`
        }
        confirmText={staffRevision ? '确认更新' : `扣除 ${cost} 积分并更新`}
        onConfirm={() => {
          setConfirmOpen(false)
          void save()
        }}
      />

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={staffRevision ? '放弃这次编辑？' : '放弃这次修订？'}
        description={
          staffRevision
            ? '未保存的改动不会进入公开页。'
            : '未保存的改动不会进入公开页，也不会扣积分。'
        }
        confirmText="放弃修改"
        cancelText="继续编辑"
        destructive
        onConfirm={() => {
          setCancelOpen(false)
          goBack()
        }}
      />
    </div>
  )
}
