import { useEffect } from 'react'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import {
  BookOpen,
  CircleHelp,
  LayoutDashboard,
  Lightbulb,
  MessagesSquare,
} from 'lucide-react'
import { getAuthState } from '@/lib/auth'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { WorkComposer } from '@/components/write/work-composer'
import { TopicWheel } from '@/components/write/topic-wheel'
import { cn } from '@/lib/utils'
import type { IngestResource } from '@/lib/types'
import { useRouterState } from '@tanstack/react-router'

type WriteKind = 'work' | 'thought' | 'question' | 'discussion'

const KINDS: Array<{
  id: WriteKind
  label: string
  short: string
  hint: string
  icon: typeof BookOpen
}> = [
  { id: 'work', label: '写作品', short: '作品', hint: '长文、随笔、教程、研究稿', icon: BookOpen },
  { id: 'thought', label: '记想法', short: '想法', hint: '200 字内，轻量表达', icon: Lightbulb },
  { id: 'question', label: '提问题', short: '问题', hint: '让别人帮你回答', icon: CircleHelp },
  { id: 'discussion', label: '发讨论', short: '讨论', hint: '观点、经验、合作', icon: MessagesSquare },
]

interface WriteSearch {
  type?: WriteKind
  edit?: number
  from_question?: number
}

export const Route = createFileRoute('/write')({
  validateSearch: (search: Record<string, unknown>): WriteSearch => {
    const rawType = search.type
    const type: WriteKind =
      rawType === 'thought' || rawType === 'question' || rawType === 'discussion'
        ? rawType
        : 'work'
    const edit = Number(search.edit)
    const fromQuestion = Number(search.from_question)
    return {
      type,
      ...(Number.isInteger(edit) && edit > 0 ? { edit } : {}),
      ...(Number.isInteger(fromQuestion) && fromQuestion > 0
        ? { from_question: fromQuestion }
        : {}),
    }
  },
  beforeLoad: ({ location }) => {
    if (!getAuthState().isAuthenticated) {
      throw redirect({
        to: '/login',
        search: { redirect: location.pathname + location.searchStr },
      })
    }
  },
  component: WritePage,
})

function WritePage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const preset = useRouterState({
    select: (state) =>
      (state.location.state as { preset?: IngestResource } | undefined)?.preset,
  })
  const isEdit = search.edit !== undefined
  const active: WriteKind = isEdit ? 'work' : (search.type ?? 'work')

  // 短想、提问和讨论复用各自模块里已有的编辑器，不再维护第二套表单。
  useEffect(() => {
    if (isEdit || active === 'work') return
    if (active === 'thought') {
      void navigate({ to: '/thoughts', replace: true })
    } else {
      void navigate({
        to: '/forum',
        search: { compose: 1, kind: active },
        replace: true,
      })
    }
  }, [active, isEdit, navigate])

  const switchKind = (kind: WriteKind) => {
    if (kind === 'work') {
      void navigate({ to: '/write', search: { type: 'work' }, replace: true })
    } else if (kind === 'thought') {
      void navigate({ to: '/thoughts' })
    } else {
      void navigate({ to: '/forum', search: { compose: 1, kind } })
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-10 sm:px-6">
      <PageHeader
        title="写点什么"
        description="作品统一从一个入口开始：写正文、选主话题，直接发布或送评审。短想、提问和讨论会直接打开各自页面的编辑器。"
        actions={
          <Button size="sm" variant="outline" asChild>
            <Link to="/studio/works">
              <LayoutDashboard className="h-3.5 w-3.5" />
              创作工作台
            </Link>
          </Button>
        }
      />

      {!isEdit && (
        <div className="write-kind-stage mb-5">
          <TopicWheel
            key={active}
            items={KINDS.map((item) => ({
              id: item.id,
              label: item.label,
              short: item.short,
            }))}
            activeId={active}
            onSelect={(id) => switchKind(id as WriteKind)}
          />
          <div className="write-kind-grid" role="tablist" aria-label="创作类型">
            {KINDS.map((item, index) => {
              const Icon = item.icon
              const selected = active === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => switchKind(item.id)}
                  className={cn(
                    'write-kind-card',
                    selected && 'is-selected',
                  )}
                >
                  <span className="write-kind-icon">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="write-kind-head">
                      <span className="write-kind-label">{item.label}</span>
                      <span className="write-kind-index">0{index + 1}</span>
                    </span>
                    <span className="write-kind-hint">{item.hint}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {active === 'work' ? (
        <WorkComposer
          key={search.edit ? `edit-${search.edit}` : 'new-work'}
          editId={search.edit}
          preset={preset ?? null}
          fromQuestion={search.from_question}
        />
      ) : (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          正在打开编辑器…
        </div>
      )}
    </div>
  )
}