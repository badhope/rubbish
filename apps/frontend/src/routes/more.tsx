import { useEffect, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Clock3, LogOut, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/use-auth'
import { useLogout } from '@/hooks/api/use-auth'
import { navLabel, useLang } from '@/lib/i18n'
import { pageKey, pageLabel, placeLabel, visiblePages, visiblePlaces, type Place, type PlacePage } from '@/lib/places'
import { readRecentPages, type RecentPage } from '@/lib/recent-pages'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/common/page-header'
import { Input } from '@/components/ui/input'

export const Route = createFileRoute('/more')({
  component: MorePage,
})

/**
 * 全部功能：整站地图。和顶栏、手机底栏、抽屉、每块页眉的地层行读的是同一张表（lib/places.ts），
 * 所以一个页面不会只在一处出现。按地层分组，每一项带一句「去那里做什么」；输入即筛。
 */
function MorePage() {
  const { isAuthenticated, isAdmin, user } = useAuth()
  const navigate = useNavigate()
  const logoutMut = useLogout()
  const [keyword, setKeyword] = useState('')
  const [recent, setRecent] = useState<RecentPage[]>([])
  const lang = useLang()
  const en = lang === 'en'
  const viewer = { isAuthenticated, isAdmin, roles: user?.roles ?? [] }
  const places = visiblePlaces(viewer).filter((place) => place.key !== 'home')

  const label = (page: PlacePage) => pageLabel(page, viewer, lang)
  const hint = (page: PlacePage) => (en ? page.enHint : page.hint) ?? ''

  const query = keyword.trim().toLowerCase()
  const matches = (place: Place, page: PlacePage) =>
    !query ||
    [page.zh, page.en, page.hint, page.enHint, page.to, place.zh, place.en]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(query)
  const sections = places
    .map((place) => ({ place, pages: visiblePages(place, viewer).filter((page) => matches(place, page)) }))
    .filter((section) => section.pages.length > 0)

  useEffect(() => {
    setRecent(readRecentPages().slice(0, 4))
  }, [])

  const onLogout = async () => {
    try {
      await logoutMut.mutateAsync()
      toast.success(en ? 'Signed out' : '已退出登录')
      void navigate({ to: '/' })
    } catch {
      toast.error(en ? 'Sign-out failed; try again in a moment.' : '退出没成功，过一会儿再试')
    }
  }

  return (
    <div className="more-map">
      <PageHeader
        title={en ? 'Everything' : '全部功能'}
        description={
          en
            ? 'The whole site as one cross-section: each layer, the pages in it, and what you do there. The same map drives the header, the phone drawer and every page’s place row.'
            : '整站是一张剖面：每一层、层里的页面、去那里做什么。顶栏、手机抽屉和每页页眉的地层行用的是同一张图。'
        }
      />

      <div className="more-tools">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={en ? 'Filter: invite, growth, review, MCP…' : '输入页面名或用途，比如「邀请」「成长」「互评」「MCP」'}
            aria-label={en ? 'Filter features' : '筛选功能'}
            className="h-11 pl-9 pr-9"
          />
          {keyword ? (
            <button
              type="button"
              onClick={() => setKeyword('')}
              aria-label={en ? 'Clear filter' : '清空筛选'}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        {!query && recent.length ? (
          <div className="more-recent">
            <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{en ? 'Recently opened' : '最近打开'}</span>
            {recent.map((item) => (
              <Link key={item.path} to={item.path}>{navLabel(item.path, item.label, lang)}</Link>
            ))}
          </div>
        ) : null}
      </div>

      {sections.length === 0 ? (
        <p className="more-none" role="status">
          {en ? `Nothing matches “${keyword}”. Try “tool”, “growth” or “invite”.` : `没找到「${keyword}」。试试「工具」「成长」「邀请」。`}
        </p>
      ) : (
        <div className="more-layers">
          {sections.map(({ place, pages }) => (
            <section key={place.key} className="more-layer" data-place={place.key} aria-labelledby={`more-${place.key}`}>
              <h2 id={`more-${place.key}`}>
                <span className="place-no" aria-hidden="true">{place.no}</span>
                {placeLabel(place, lang)}
              </h2>
              <ul>
                {pages.map((page) => {
                  // The hint describes the link instead of joining its name, so 「书库」 stays 「书库」 to a screen reader.
                  const id = `more-hint-${pageKey(page).replace(/[^a-z0-9]+/gi, '-')}`
                  return (
                    <li key={pageKey(page)}>
                      <Link to={page.to} search={page.search as never} aria-describedby={hint(page) ? id : undefined}>{label(page)}</Link>
                      {hint(page) && <span id={id}>{hint(page)}</span>}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {isAuthenticated ? (
        <Button variant="outline" className="w-full text-muted-foreground sm:w-auto" onClick={() => void onLogout()} disabled={logoutMut.isPending}>
          <LogOut className="h-4 w-4" />
          {en ? 'Sign out' : '退出登录'}
        </Button>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link to="/login">{en ? 'Sign in' : '登录'}</Link></Button>
          <Button variant="outline" asChild><Link to="/register">{en ? 'Join' : '注册'}</Link></Button>
        </div>
      )}
    </div>
  )
}
