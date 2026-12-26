import SceneModel from '@/components/motion/SceneModel'
import { createFileRoute, Link, redirect, useRouterState } from '@tanstack/react-router'
import { LayoutDashboard } from 'lucide-react'
import { getAuthState } from '@/lib/auth'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { WorkComposer } from '@/components/write/work-composer'
import type { IngestResource } from '@/lib/types'
import { isWriteTemplateId, type WriteTemplateId } from '@/lib/write-templates'

interface WriteSearch {
  edit?: number
  from_question?: number
  template?: WriteTemplateId
}

export const Route = createFileRoute('/write')({
  validateSearch: (search: Record<string, unknown>): WriteSearch => {
    const edit = Number(search.edit)
    const fromQuestion = Number(search.from_question)
    return {
      ...(Number.isInteger(edit) && edit > 0 ? { edit } : {}),
      ...(Number.isInteger(fromQuestion) && fromQuestion > 0
        ? { from_question: fromQuestion }
        : {}),
      ...(isWriteTemplateId(search.template) ? { template: search.template } : {}),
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
  const isMobile = useIsMobile()
  const preset = useRouterState({
    select: (state) =>
      (state.location.state as { preset?: IngestResource } | undefined)?.preset,
  })

  const title = search.edit ? '修改作品' : '创作工作台'
  const studioButton = (
    <Button size="sm" variant="outline" asChild>
      <Link to="/studio/works">
        <LayoutDashboard className="h-3.5 w-3.5" />
        我的创作
      </Link>
    </Button>
  )

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-10 sm:px-6">
      {isMobile ? (
        <div className="mb-2 pt-4">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-serif text-xl font-semibold leading-snug tracking-tight">{title}</h1>
            {studioButton}
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            写正文、选主题，直接发布或送评审。
          </p>
        </div>
      ) : (
        <PageHeader
          title={title}
          description="写正文、选主题，直接发布或送评审。"
          ornament={
            <div className="scene-model-slot scene-model-slot--write" aria-hidden="true">
              <span className="scene-model-tag">3D · 羽毛笔</span>
              <SceneModel variant="quill" />
            </div>
          }
          actions={studioButton}
        />
      )}

      <p className="-mt-2 mb-5 text-xs leading-6 text-muted-foreground">
        只写一两句想法去
        <Link to="/thoughts" className="mx-1 text-primary underline-offset-4 hover:underline">
          短想
        </Link>
        ；要提问或发讨论去
        <Link to="/forum" search={{ compose: 1 }} className="mx-1 text-primary underline-offset-4 hover:underline">
          讨论问答
        </Link>
        。
      </p>

      <WorkComposer
        key={search.edit ? `edit-${search.edit}` : 'new-work'}
        editId={search.edit}
        preset={preset ?? null}
        fromQuestion={search.from_question}
        templateId={search.edit ? undefined : search.template}
      />
    </div>
  )
}
