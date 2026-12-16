import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useResources } from '@/hooks/api/use-modules'

type HotTopic = { id: number; title: string; reply_count: number; kind?: string }
type Facet = { value: string; count: number }

/** 首页社区快览：热榜前 5、推荐话题、新到作品。桌面三栏，手机顺排。 */
export function CommunityRail() {
  const hotQ = useQuery<{ items: HotTopic[] }>({
    queryKey: ['home', 'rail', 'hot'],
    queryFn: async () => (await api.get('/forum/topics', { params: { sort: 'hot', page_size: 5 } })).data,
    staleTime: 120_000,
  })
  const facetsQ = useQuery<{ tags?: Facet[] }>({
    queryKey: ['catalog', 'facets', 'home-rail'],
    queryFn: async () => (await api.get('/catalog/facets')).data,
    staleTime: 300_000,
  })
  const latestQ = useResources({ page: 1, page_size: 5, sort: 'created_at', order: 'desc' })
  const hot = hotQ.data?.items ?? []
  const tags = [...(facetsQ.data?.tags ?? [])].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'zh-CN')).slice(0, 8)
  const works = latestQ.data?.data ?? []
  return (
    <section className="mx-auto mt-6 grid w-full max-w-6xl gap-4 px-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="社区快览">
      <div className="rounded-xl border p-4">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">热榜前 5</h2><Link to="/hot" className="text-xs text-primary hover:underline">全部 →</Link></div>
        {hotQ.isLoading ? <p className="mt-3 text-xs text-muted-foreground">加载中…</p> : hot.length === 0 ? <p className="mt-3 text-xs text-muted-foreground">暂时没有热帖。</p> : (
          <ol className="mt-3 space-y-2">
            {hot.map((t, i) => (
              <li key={t.id} className="flex gap-2 text-sm">
                <span className={`w-4 shrink-0 font-medium ${i < 3 ? 'text-primary' : 'text-muted-foreground'}`}>{i + 1}</span>
                <Link to="/forum/$topicId" params={{ topicId: String(t.id) }} className="line-clamp-2 hover:text-primary">{t.title}</Link>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="rounded-xl border p-4">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">推荐话题</h2><Link to="/tags" className="text-xs text-primary hover:underline">全部 →</Link></div>
        {facetsQ.isLoading ? <p className="mt-3 text-xs text-muted-foreground">加载中…</p> : tags.length === 0 ? <p className="mt-3 text-xs text-muted-foreground">还没有话题。</p> : (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <Link key={t.value} to="/tags/$tag" params={{ tag: t.value }} className="rounded-full border px-2.5 py-1 text-xs hover:border-primary/50 hover:text-primary">#{t.value} <span className="text-muted-foreground">{t.count}</span></Link>
            ))}
          </div>
        )}
      </div>
      <div className="rounded-xl border p-4 sm:col-span-2 lg:col-span-1">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">新到作品</h2><Link to="/catalog" className="text-xs text-primary hover:underline">全部 →</Link></div>
        {latestQ.isLoading ? <p className="mt-3 text-xs text-muted-foreground">加载中…</p> : works.length === 0 ? <p className="mt-3 text-xs text-muted-foreground">还没有公开作品。</p> : (
          <ul className="mt-3 space-y-2">
            {works.map((w) => (
              <li key={w.id} className="flex items-start gap-2 text-sm">
                <Link to="/catalog/$resourceId" params={{ resourceId: String(w.id) }} className="line-clamp-2 hover:text-primary">{w.short_title?.trim() || w.title}</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
