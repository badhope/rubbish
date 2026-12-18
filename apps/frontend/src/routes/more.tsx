import { useEffect, useMemo, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  ChevronDown,
  ClipboardCheck,
  Clock3,
  Compass,
  LogOut,
  MessagesSquare,
  Search,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/use-auth'
import { useLogout } from '@/hooks/api/use-auth'
import { filterNav } from '@/lib/nav'
import { groupLabel, navLabel, useLang } from '@/lib/i18n'
import { readRecentPages, type RecentPage } from '@/lib/recent-pages'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/common/page-header'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
  MOBILE_MORE,
  MOBILE_MORE_GROUP_ORDER,
  type MobileMoreItem,
} from '@/components/layout/mobile-nav'

export const Route = createFileRoute('/more')({
  component: MorePage,
})

function MorePage() {
  const { isAuthenticated, isAdmin, user } = useAuth()
  const navigate = useNavigate()
  const logoutMut = useLogout()
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    我的空间: true,
  })
  const [keyword, setKeyword] = useState('')
  const [recent, setRecent] = useState<RecentPage[]>([])
  const lang = useLang()

  const items = useMemo<MobileMoreItem[]>(() => {
    const base = filterNav(MOBILE_MORE, {
      isAuthenticated,
      isAdmin,
      roles: user?.roles ?? [],
    })
    // 这一页是总目录：手机抽屉没有单独入口的功能（想法、圆桌、检索等）
    // 也要补进来；书库已在 MOBILE_MORE 里，不要重复列第二遍。
    const extra: MobileMoreItem[] = [
      { to: '/thoughts', label: '想法', icon: Sparkles, group: '浏览' },
      { to: '/roundtables', label: '圆桌', icon: MessagesSquare, group: '浏览' },
      { to: '/search', label: '检索', icon: Search, group: '浏览' },
      { to: '/fields', label: '方向', icon: Compass, group: '浏览' },
      { to: '/toolbox', label: '工具库', icon: Wrench, group: '浏览' },
      { to: '/practice/', label: '刷题 · 题小星', icon: ClipboardCheck, group: '浏览', external: true },
      { to: '/academic-verification', label: '学术核查', icon: Wrench, group: '浏览' },
      { to: '/conjectures', label: '猜想接龙', icon: Wrench, group: '浏览' },
      { to: '/clients', label: '下载与接入', icon: Wrench, group: '关于本站' },
      { to: '/appeals', label: '申诉', icon: Wrench, group: '关于本站' },
    ]
    return [...extra, ...base]
  }, [isAuthenticated, isAdmin, user])

  const toggleGroup = (group: string) => {
    setOpenGroups((current) => ({ ...current, [group]: !current[group] }))
  }

  // 输入即筛：匹配页面名（中英）、所属分组和路径片段。
  // 搜索时不折叠——分组的目的是省首屏，找东西时折叠就成了障碍。
  const query = keyword.trim().toLowerCase()
  const matched = query
    ? items.filter((item) =>
        [
          navLabel(item.to, item.label, lang),
          item.label,
          item.to,
          groupLabel(item.group, lang),
        ]
          .join(' ')
          .toLowerCase()
          .includes(query),
      )
    : []

  useEffect(() => {
    setRecent(readRecentPages().slice(0, 3))
  }, [])

  const onLogout = async () => {
    try {
      await logoutMut.mutateAsync()
      toast.success(lang === 'en' ? 'Signed out' : '已退出登录')
      void navigate({ to: '/' })
    } catch {
      toast.error(
        lang === 'en'
          ? 'Sign-out failed; try again in a moment.'
          : '退出没成功，过一会儿再试',
      )
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <PageHeader
        title={lang === 'en' ? 'All features' : '全部功能'}
        description={
          lang === 'en'
            ? 'Grouped by use; open a group before reading it. Writing, reading, the forum and your own space stay in the top bar (the drawer on phones). What lives here is the second tier and the housekeeping pages.'
            : '按用途分组，先看组再展开。写作品、读作品、论坛与个人中心仍在顶栏（手机端在导航抽屉）；这里收的是次级入口与站务页。'
        }
      />

      {!query && recent.length ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Clock3 className="h-3.5 w-3.5" />
          <span>{lang === 'en' ? 'Recently opened' : '最近打开'}</span>
          {recent.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className="rounded-full border px-2.5 py-1 text-foreground/75 transition-colors hover:border-primary/40 hover:text-primary"
            >
              {navLabel(item.path, item.label, lang)}
            </Link>
          ))}
        </div>
      ) : null}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder={lang === 'en' ? 'Filter by page name or purpose, e.g. invite, growth, search' : '输入页面名或用途，比如「邀请」「成长」「搜索」'}
          aria-label={lang === 'en' ? 'Filter features' : '筛选功能'}
          className="h-10 pl-9 pr-9"
        />
        {keyword ? (
          <button
            type="button"
            onClick={() => setKeyword('')}
            aria-label={lang === 'en' ? 'Clear filter' : '清空筛选'}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {query ? (
        matched.length === 0 ? (
          <p className="border-y py-10 text-center text-sm text-muted-foreground">
            {lang === 'en' ? `No match for “${keyword}”. Try “tool”, “hot”, “growth” or “invite”, or search by page name.` : `没找到「${keyword}」。试试「工具」「热榜」「成长」「邀请」，或者直接搜页面名。`}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {matched.map((item) => {
              const Icon = item.icon
              const className =
                'flex min-h-[64px] items-start gap-2.5 rounded-lg border bg-card px-3 py-3 text-sm transition-colors hover:border-primary/40 hover:text-primary'
              const inner = (
                <>
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block line-clamp-2">
                      {navLabel(item.to, item.label, lang)}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {groupLabel(item.group, lang)}
                    </span>
                  </span>
                </>
              )
              return item.external ? (
                <a
                  key={`${item.to}-${item.label}`}
                  href={item.to}
                  className={className}
                >
                  {inner}
                </a>
              ) : (
                <Link
                  key={`${item.to}-${item.label}`}
                  to={item.to}
                  search={item.search}
                  className={className}
                >
                  {inner}
                </Link>
              )
            })}
          </div>
        )
      ) : (
        <div className="divide-y border-y">
          {MOBILE_MORE_GROUP_ORDER.map((group) => {
            const groupItems = items.filter((item) => item.group === group)
            if (groupItems.length === 0) return null
            const open = Boolean(openGroups[group])
            return (
              <section key={group}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  aria-expanded={open}
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 py-3 text-left"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="text-sm font-medium">
                      {groupLabel(group, lang)}
                    </span>
                    <span className="rounded-full border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {groupItems.length}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                      open && 'rotate-180',
                    )}
                  />
                </button>

                {open ? (
                  <div className="grid grid-cols-2 gap-2 pb-4">
                    {groupItems.map((item) => {
                      const Icon = item.icon
                      const className =
                        'flex min-h-[64px] items-center gap-2.5 rounded-lg border bg-card px-3 py-3 text-sm transition-colors hover:border-primary/40 hover:text-primary'
                      const inner = (
                        <>
                          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="line-clamp-2">
                            {navLabel(item.to, item.label, lang)}
                          </span>
                        </>
                      )
                      return item.external ? (
                        <a
                          key={`${item.to}-${item.label}`}
                          href={item.to}
                          className={className}
                        >
                          {inner}
                        </a>
                      ) : (
                        <Link
                          key={`${item.to}-${item.label}`}
                          to={item.to}
                          search={item.search}
                          className={className}
                        >
                          {inner}
                        </Link>
                      )
                    })}
                  </div>
                ) : null}
              </section>
            )
          })}
        </div>
      )}

      {isAuthenticated ? (
        <Button
          variant="outline"
          className="w-full text-muted-foreground"
          onClick={() => void onLogout()}
          disabled={logoutMut.isPending}
        >
          <LogOut className="h-4 w-4" />
          退出登录
        </Button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button asChild>
            <Link to="/login">{lang === 'en' ? 'Sign in' : '登录'}</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/register">{lang === 'en' ? 'Join' : '注册'}</Link>
          </Button>
        </div>
      )}

      <p className="flex items-center gap-1.5 text-[11px] leading-5 text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5" />
        一级入口在顶栏 /
        手机抽屉；这一页是给「我记得有这功能、但没找到」准备的总目录。
      </p>
    </div>
  )
}
