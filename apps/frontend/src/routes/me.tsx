import { useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { getAuthState, useAuthStore } from '@/lib/auth'
import { useLang } from '@/lib/i18n'
import { useMeProfile } from '@/hooks/api/use-modules'
import { useMe } from '@/hooks/api/use-auth'
import { ErrorState } from '@/components/common/state'
import { Masthead } from '@/components/layout/masthead'
import { MeIdentityHeader } from '@/components/me/me-identity-header'
import { MeTabNav } from '@/components/me/me-tab-nav'
import { MeOverview } from '@/components/me/me-overview'
import { MeLibrary } from '@/components/me/me-library'
import { MePoints } from '@/components/me/me-points'
import { MeSettings } from '@/components/me/me-settings'
import { NotificationsDialog } from '@/components/me/notifications-dialog'
import { normalizeMeTab, type MeTabKey } from '@/components/me/types'

export const Route = createFileRoute('/me')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: MeTabKey; section?: string; notifications?: boolean; appeal?: number } => {
    const tab = normalizeMeTab(search.tab)
    const section = typeof search.section === 'string' ? search.section : undefined
    const notifications =
      search.notifications === true ||
      search.notifications === '1' ||
      search.notifications === 'true'
    const appeal =
      Number.isInteger(Number(search.appeal)) && Number(search.appeal) > 0
        ? Number(search.appeal)
        : undefined
    return {
      ...(tab ? { tab } : {}),
      ...(section ? { section } : {}),
      ...(notifications ? { notifications: true } : {}),
      ...(appeal ? { appeal } : {}),
    }
  },
  beforeLoad: () => {
    if (!getAuthState().isAuthenticated) throw redirect({ to: '/login', search: { redirect: '/me' } })
  },
  component: MePage,
})

function MePage() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const user = useAuthStore((state) => state.user)
  const profile = useMeProfile({ inlineTransientErrors: true })
  const account = useMe()
  const en = useLang() === 'en'
  const [notificationsOpen, setNotificationsOpen] = useState(Boolean(search.notifications))

  useEffect(() => {
    if (search.notifications) setNotificationsOpen(true)
  }, [search.notifications])

  const setNotificationsVisible = (open: boolean) => {
    setNotificationsOpen(open)
    if (!open && search.notifications) {
      // 关掉弹窗后把深链参数也清掉；否则再点一次铃铛，地址没变化就不会重新打开。
      void navigate({
        to: '/me',
        search: { ...search, notifications: undefined },
        replace: true,
      })
    }
  }

  const status = isAxiosError(profile.error) ? profile.error.response?.status : undefined
  if (status === 401 || status === 403) {
    return <ErrorState message="加载我的空间失败" onRetry={() => void profile.refetch()} />
  }

  const data = profile.data
  const accountId = user?.id ?? data?.user_id
  const currentAccount = account.data?.id === accountId ? account.data : undefined
  const username = data?.username ?? user?.username ?? currentAccount?.username

  const activeTab: MeTabKey = search.tab ?? 'creator'

  const onTabChange = (tab: MeTabKey) => {
    void navigate({ to: '/me', search: { tab }, replace: true })
  }

  // 四个一级页：创作、收藏、经验、设置。
  const tabs = [
    { key: 'creator' as const, label: en ? 'Writing' : '创作' },
    { key: 'library' as const, label: en ? 'Saved' : '收藏' },
    { key: 'points' as const, label: en ? 'XP' : '经验' },
    { key: 'settings' as const, label: en ? 'Settings' : '设置' },
  ]

  return (
    <div>
      {/* 头像是资料入口；这里只留身份信息和四个页签。 */}
      <Masthead>
        {/* Reserve the avatar, activity and progress rows so a late profile cannot move a tab under the pointer. */}
        <div className="min-h-40 max-[360px]:min-h-44">
          {data ? (
            <MeIdentityHeader profile={data} account={currentAccount} />
          ) : (
            <div className="flex items-start gap-4">
              <div aria-hidden="true" className="size-20 shrink-0 rounded-full bg-current/10 sm:size-24" />
              <div className="min-w-0">
                <p className="text-[13px]">我的空间</p>
                <h1 className="mt-1">{currentAccount?.display_name || username || '我的空间'}</h1>
                {!profile.isError && <p className="masthead-note" role="status">正在加载个人资料…</p>}
              </div>
            </div>
          )}
          {profile.isError ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span role="status">
                {data ? '个人资料暂未更新，正在显示上次加载的资料。' : '个人资料暂时无法加载。'}
              </span>
              <button
                type="button"
                className="min-h-11 underline underline-offset-4"
                disabled={profile.isFetching}
                onClick={() => void profile.refetch()}
              >
                重试加载资料
              </button>
            </div>
          ) : null}
        </div>
        <MeTabNav tabs={tabs} active={activeTab} onChange={onTabChange} />
      </Masthead>

      <section>
        <div>
          {activeTab === 'creator' ? (
            <MeOverview
              username={username}
              highlightAppealId={search.appeal}
              workStats={data?.work_stats}
              contributions={data?.contributions}
            />
          ) : null}
          {activeTab === 'library' ? <MeLibrary section={search.section} /> : null}
          {activeTab === 'points' ? <MePoints /> : null}
          {activeTab === 'settings' ? <MeSettings username={username} initialSection={search.section} /> : null}
        </div>
      </section>

      {notificationsOpen ? (
        <NotificationsDialog open={notificationsOpen} onOpenChange={setNotificationsVisible} />
      ) : null}
    </div>
  )
}
