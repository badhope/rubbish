import { useEffect, useState } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bell, BellRing, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { api } from '@/lib/api'
import { extractError } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useResources } from '@/hooks/api/use-modules'
import { useStructures } from '@/hooks/api/use-structures'
import { PageHeader } from '@/components/common/page-header'
import { Pagination } from '@/components/common/pagination'
import { ErrorState } from '@/components/common/state'
import { RowPlaceholders } from '@/components/catalog/catalog-query'
import { CatalogIndexRow } from '../catalog/-catalog-index-row'
import { useLang } from '@/lib/i18n'

export const Route = createFileRoute('/tags/$tag')({
  component: TagPage,
})

/** 标签没有实体，是作品上的一个词。页面把它当一条线索：谁都在这个词下写过什么。 */
function TagPage() {
  const { tag } = Route.useParams()
  const { isAuthenticated } = useAuth()
  const qc = useQueryClient()
  const [statement, setStatement] = useState('')
  const [busy, setBusy] = useState(false)
  const [tagFollow, setTagFollow] = useState<{ following: boolean; followers_count: number } | null>(null)
  const [followBusy, setFollowBusy] = useState(false)
  const { data: topic } = useQuery<{ tag: string; status?: string | null; intro?: string | null; host_name?: string | null; host_username?: string | null; review_note?: string | null }>({
    queryKey: ['topic-host', tag],
    queryFn: async () => (await api.get(`/topics/${encodeURIComponent(tag)}`)).data,
  })
  useEffect(() => {
    let alive = true
    api
      .get<{ following: boolean; followers_count: number }>(`/tags/${encodeURIComponent(tag)}/follow`)
      .then((res) => {
        if (alive) setTagFollow(res.data)
      })
      .catch(() => {
        if (alive) setTagFollow(null)
      })
    return () => {
      alive = false
    }
  }, [tag])

  const toggleTagFollow = async () => {
    if (!isAuthenticated) {
      void navigate({ to: '/login', search: { redirect: `/tags/${tag}` } })
      return
    }
    setFollowBusy(true)
    try {
      const res = tagFollow?.following
        ? await api.delete<{ following: boolean; followers_count: number }>(
            `/tags/${encodeURIComponent(tag)}/follow`,
          )
        : await api.post<{ following: boolean; followers_count: number }>(
            `/tags/${encodeURIComponent(tag)}/follow`,
          )
      setTagFollow(res.data)
      toast.success(res.data.following ? '已关注这个标签，有新作品会在站内通知你' : '已取消关注这个标签')
    } catch (e: unknown) {
      toast.error(extractError(e, '操作失败，请稍后再试'))
    } finally {
      setFollowBusy(false)
    }
  }

  const applyHost = async () => {
    if (statement.trim().length < 20) { validationError('至少写 20 个字说明你的贡献和计划'); return }
    setBusy(true)
    try {
      await api.post(`/topics/${encodeURIComponent(tag)}/apply`, { statement: statement.trim() })
      toast.success('申请已提交，等待站务审核')
      setStatement('')
      void qc.invalidateQueries({ queryKey: ['topic-host', tag] })
    } catch (e: unknown) { toast.error(extractError(e, '提交失败')) } finally { setBusy(false) }
  }
  const lang = useLang()
  const en = lang === 'en'
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as { page?: number }
  const page = Math.max(1, Number(search.page) || 1)

  const { data, isLoading, isError, refetch } = useResources({
    tag,
    page,
    page_size: 12,
    sort: 'created_at',
    order: 'desc',
  })

  const total = data?.meta.total ?? 0
  const { shapes, ready } = useStructures((data?.data ?? []).filter((item) => !item.cover_image).map((item) => item.id))

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <section className="sheet">
        <Link
          to="/tags"
          className="mb-5 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          {en ? 'All tags' : '全部标签'}
        </Link>

        <div className="pb-3">
          <p className="font-mono text-[11px] text-primary">{en ? 'Tag' : '标签'}</p>
          <PageHeader
            title={tag}
            description={
              en
                ? `Everything filed under “${tag}”. One word is enough to start reading.`
                : `归在「${tag}」这个名下的全部作品。从一个具体的词进去，看同一件事被不同人怎么写。`
            }
          />
          <p className="mt-3 text-xs text-muted-foreground">
            {isLoading ? (en ? 'Counting…' : '正在数…') : en ? `${total} pieces` : `${total} 篇`}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void toggleTagFollow()}
              disabled={followBusy}
              aria-pressed={Boolean(tagFollow?.following)}
              className={
                tagFollow?.following
                  ? 'inline-flex items-center gap-1.5 rounded-full border border-primary bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60'
                  : 'inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50 disabled:opacity-60'
              }
            >
              {followBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : tagFollow?.following ? (
                <BellRing className="h-3.5 w-3.5" />
              ) : (
                <Bell className="h-3.5 w-3.5" />
              )}
              {tagFollow?.following ? (en ? 'Following tag' : '已关注标签') : en ? 'Follow tag' : '关注标签'}
            </button>
            {tagFollow && (
              <span className="text-xs text-muted-foreground">
                {en ? `${tagFollow.followers_count} followers` : `${tagFollow.followers_count} 人关注`}
              </span>
            )}
          </div>
        {topic?.host_name ? (
          <div className="mt-4 rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[color:var(--link)]/35 px-2 py-0.5 text-[11px] text-[color:var(--link)]">话题主持人</span>
              {topic.host_username ? (
                <Link to="/u/$username" params={{ username: topic.host_username }} className="font-medium hover:underline">{topic.host_name}</Link>
              ) : <span className="font-medium">{topic.host_name}</span>}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {topic.intro || '这个话题还没有写简介。'}
            </p>
          </div>
        ) : topic?.status === 'pending' ? (
          <p className="mt-4 rounded-xl border px-4 py-3 text-xs text-muted-foreground">主持人申请审核中，通过后会显示在这里。</p>
        ) : isAuthenticated ? (
          <div className="mt-4 rounded-xl border p-4">
            <p className="text-sm font-medium">申请成为这个话题的主持人</p>
            <p className="mt-1 text-xs text-muted-foreground">在该话题下持续贡献、愿意整理归类与发起讨论的成员可申请；站务审核通过后可编辑话题简介、置顶精选。</p>
            <div className="mt-2 flex gap-2">
              <Input value={statement} onChange={(e) => setStatement(e.target.value)} placeholder="写写你在该话题下的内容与维护计划（至少 20 字）" />
              <Button size="sm" disabled={busy} onClick={applyHost}>申请</Button>
            </div>
          </div>
        ) : null}

        </div>
      </section>

      <section className="sheet">
        {isLoading ? (
          <RowPlaceholders />
        ) : isError ? (
          <ErrorState message={en ? 'This tag did not load' : '这个标签没加载出来'} onRetry={() => void refetch()} />
        ) : data?.data.length ? (
          <>
            <div className="result-list" data-testid="tag-resource-list">
              {data.data.map((item, index) => (
                <CatalogIndexRow
                  key={item.id}
                  index={(page - 1) * 12 + index}
                  priority={index < 2}
                  resource={item}
                  structure={shapes[item.id]}
                  ready={ready}
                />
              ))}
            </div>
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.total_pages}
              onPageChange={(next) =>
                void navigate({
                  to: '/tags/$tag',
                  params: { tag },
                  search: { page: next },
                })
              }
            />
          </>
        ) : (
          <div className="locator-empty" role="status">
            <h2>{en ? `Nothing under “${tag}” yet` : `「${tag}」下面还没有作品`}</h2>
            <p className="text-sm text-muted-foreground">
              {en
                ? 'Tags are written by authors, not picked from a list. When someone files a piece here, it shows up.'
                : '标签由作者自己写，不是从列表里选的。有人把这个词填进作品，它就会出现在这里。'}
            </p>
            <p className="mt-3">
              <Link to="/tags" className="text-sm text-primary hover:underline">
                {en ? 'Back to all tags' : '回到全部标签'}
              </Link>
            </p>
          </div>
        )}
      </section>
    </div>
  )
}
