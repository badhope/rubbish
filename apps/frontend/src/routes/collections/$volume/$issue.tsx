import { useState } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { api } from '@/lib/api'
import { extractError } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { ArrowLeft, ArrowRight, BookOpen } from 'lucide-react'
import { useResources } from '@/hooks/api/use-modules'
import { PageHeader } from '@/components/common/page-header'
import { Pagination } from '@/components/common/pagination'
import { EmptyState, ErrorState } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { issueIntro, issueNo, issueTitle } from '@/lib/issue-meta'
import { useLang } from '@/lib/i18n'
import { CollectionIndexRow } from '@/components/catalog/collection-index-row'
import { collectionTheme } from '@/lib/cover-theme'

export const Route = createFileRoute('/collections/$volume/$issue')({
  component: CollectionDetailPage,
})

function CollectionDetailPage() {
  const lang = useLang()
  const en = lang === 'en'
  const { volume, issue } = Route.useParams()
  const { isAuthenticated } = useAuth()
  const [resourceId, setResourceId] = useState('')
  const [appNote, setAppNote] = useState('')
  const [applying, setApplying] = useState(false)
  const applyCollection = async () => {
    if (!resourceId) { toast.error(en ? 'Enter a work number' : '请填写作品编号'); return }
    setApplying(true)
    try {
      await api.post('/collection-applications', { resource_id: Number(resourceId), volume, issue, note: appNote.trim() })
      toast.success(en ? 'Application submitted for editorial review' : '收录申请已提交，等待编辑审核')
      setResourceId(''); setAppNote('')
    } catch (e: unknown) { toast.error(extractError(e, en ? 'Submission failed' : '提交失败')) } finally { setApplying(false) }
  }

  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as { page?: number }
  const page = Math.max(1, Number(search.page) || 1)

  const { data, isLoading, isError, refetch } = useResources({
    volume,
    issue,
    sort: 'issue',
    page,
    page_size: 10,
  })

  const title = issueTitle(issue, lang)
  const intro = issueIntro(issue, lang)
  const total = data?.meta.total ?? 0
  const first = data?.data?.[0]

  const theme = collectionTheme(volume, issue)
  return (
    <div
      className="mx-auto max-w-4xl space-y-5"
      style={
        {
          '--theme-soft': theme.soft,
          '--theme-base': theme.base,
          '--theme-ink': theme.ink,
        } as React.CSSProperties
      }
    >
      <section className="sheet">
      <Link
        to="/issues"
        className="mb-5 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        {en ? 'All collections' : '全部合集'}
      </Link>

      <div className="pb-3">
        <p className="font-mono text-[11px]" style={{ color: 'var(--theme-ink)' }}>
          {en ? 'Collection' : '合集'} {issueNo(issue)}
        </p>
        <PageHeader
          title={title}
          description={intro}
          actions={
            first ? (
              <Button asChild size="sm">
                <Link to="/catalog/$resourceId" params={{ resourceId: String(first.id) }}>
                  {en ? 'Start with the first piece' : '从第一篇开始'}
                  <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Link>
              </Button>
            ) : isLoading ? (
              <Button size="sm" disabled>
                {en ? 'Start with the first piece' : '从第一篇开始'}
                <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            ) : undefined
          }
        />
        <div className="collection-rule" aria-hidden="true" />
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <BookOpen className="h-3.5 w-3.5" />
            {isLoading ? (en ? 'Counting…' : '正在数…') : en ? `${total} pieces` : `${total} 篇`}
          </span>
          {data?.data?.length ? (
            <span>{en ? 'In publication order' : '按发布顺序排'}</span>
          ) : null}
        </p>
      </div>
      </section>

      <section className="sheet">
      {isLoading ? (
        <div className="divide-y" aria-hidden>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex gap-4 py-6">
              <Skeleton className="h-4 w-8 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState
          message={en ? 'Collection failed to load' : '合集内容加载失败'}
          onRetry={() => refetch()}
        />
      ) : !data || data.data.length === 0 ? (
        <div className="pt-10">
          <EmptyState
            title={en ? 'No public work in this collection yet' : '这一组还没有公开作品'}
            description={
              en
                ? 'When the first piece goes public, it will land here by itself.'
                : '等第一篇公开，它会自己落进这里。'
            }
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/issues">{en ? 'See other collections' : '看其他合集'}</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div className="divide-y" data-testid="collection-resource-list">
            {data.data.map((resource, index) => (
              <div key={resource.id} className="py-1">
                <CollectionIndexRow
                  resource={resource}
                  index={(page - 1) * 10 + index + 1}
                />
              </div>
            ))}
          </div>

          {data.meta.total_pages > 1 ? (
            <div className="pt-8">
              <Pagination
                page={data.meta.page}
                totalPages={data.meta.total_pages}
                onPageChange={(next) =>
                  void navigate({
                    to: '/collections/$volume/$issue',
                    params: { volume, issue },
                    search: { page: next },
                    replace: true,
                  } as never)
                }
              />
            </div>
          ) : null}

          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
            <p className="text-xs leading-5 text-muted-foreground">
              {en
                ? 'Collections only string work together by subject. No ranking, no higher or lower.'
                : '合集只按主题把作品串起来，不排名，也不分高低。'}
            </p>
            <Button asChild variant="ghost" size="sm">
              <Link to="/issues">
                {en ? 'Try another reading line' : '换一条阅读线'}
                <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </>
      )}
      </section>
      {isAuthenticated ? (
        <section className="sheet">
          <div className="rounded-xl border p-4">
            <p className="text-sm font-medium">{en ? 'Apply to include your work' : '申请收录我的作品'}</p>
            <p className="mt-1 text-xs text-muted-foreground">{en ? 'Nominate a public work for this official collection. Editors review and order the final selection.' : '把你的公开作品申请加入这一期官方合集，由编辑审核入选与排序。'}</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <Input value={resourceId} onChange={(e) => setResourceId(e.target.value)} placeholder={en ? 'Work number' : '作品编号'} inputMode="numeric" className="sm:w-36" />
              <Input value={appNote} onChange={(e) => setAppNote(e.target.value)} placeholder={en ? 'Why it fits this issue (optional)' : '自荐理由（可选）'} />
              <Button size="sm" disabled={applying} onClick={applyCollection}>{applying ? (en ? 'Submitting…' : '提交中…') : en ? 'Apply' : '申请收录'}</Button>
            </div>
          </div>
        </section>
      ) : null}

    </div>
  )
}
