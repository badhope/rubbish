import { Link, useNavigate } from '@tanstack/react-router'
import { ExternalLink, Settings2, ShieldCheck } from 'lucide-react'
import { useMe, useResendVerification } from '@/hooks/api/use-auth'
import { ProfileDetailsCard } from '@/components/settings/profile-details-card'
import { ProfileAreasCard } from '@/components/settings/profile-areas-card'
import { NotificationPrefsCard } from '@/components/settings/notification-prefs-card'
import { TwoFactorSection } from '@/components/settings/two-factor-section'
import { ChangePasswordCard } from '@/components/settings/change-password-card'
import { AccountDataCard } from '@/components/settings/account-data-card'
import { AiAccessCard } from '@/components/settings/ai-access-card'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

const SUB_TABS = [
  { key: 'profile', label: '资料' },
  { key: 'security', label: '安全' },
  { key: 'notifications', label: '通知' },
  { key: 'ai', label: 'AI 接入' },
] as const

type SettingsSubTab = (typeof SUB_TABS)[number]['key']

export function MeSettings({ username, initialSection }: { username?: string; initialSection?: string }) {
  const navigate = useNavigate()
  const tab = SUB_TABS.find((item) => item.key === initialSection)?.key ?? 'security'
  const { data: me } = useMe()
  const resend = useResendVerification()
  const selectSubTab = (next: SettingsSubTab) => {
    if (next === tab) return
    void navigate({
      to: '/me',
      search: { tab: 'settings', section: next },
      replace: true,
    })
  }

  return (
    <section>
      <div className="border-b pb-3">
        <h2 className="text-lg tracking-tight">账号设置</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          先看安全、通知与 AI 接入；要改主页资料，点上方头像，或切到「资料」。
        </p>
      </div>

      <nav aria-label="设置分类" className="mt-3 flex flex-wrap gap-1 border-b">
        {SUB_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => selectSubTab(item.key)}
            data-active={tab === item.key ? 'true' : 'false'}
            className={cn(
              'relative min-h-[42px] shrink-0 px-3 text-sm transition-colors',
              tab === item.key ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
            {tab === item.key ? <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 bg-primary" /> : null}
          </button>
        ))}
      </nav>

      <div className="mt-5 space-y-5">
        {tab === 'profile' ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-y py-4 text-sm">
              <div className="flex min-w-0 items-start gap-3">
                <Settings2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 break-words text-xs leading-relaxed text-muted-foreground">
                  当前账号 <span className="font-medium text-foreground">{username ? `@${username}` : '—'}</span>
                  {me?.email ? ` · ${me.email}` : ''}
                  {me?.is_email_verified ? ' · 邮箱已验证' : ' · 邮箱未验证'}
                </div>
              </div>
              {!me?.is_email_verified && me?.email ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={resend.isPending}
                  onClick={() =>
                    resend.mutate(
                      { email: me.email as string },
                      {
                        onSuccess: () => toast.success('验证邮件已重新发送，请查收（含垃圾箱）'),
                        onError: () => toast.error('验证邮件发送失败，可再试一次。'),
                      },
                    )
                  }
                >
                  {resend.isPending ? '发送中…' : '重发验证邮件'}
                </Button>
              ) : null}
            </div>
            {me?.is_admin ? (
              <Link
                to="/admin/system"
                search={{ section: 'access' }}
                className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-4 py-3 transition-colors hover:border-primary/50"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium">站点访问设置</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      登录墙、地区限制、注册邀请码都在这里开关。
                    </p>
                  </div>
                </div>
                <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            ) : null}
            <ProfileAreasCard key={`areas-${me?.id ?? 'empty'}`} initial={me ?? undefined} />
            <ProfileDetailsCard key={me?.id ?? 'profile-empty'} initial={me ?? undefined} />
          </>
        ) : null}
        {tab === 'security' ? (
          <div className="space-y-5">
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <TwoFactorSection />
              <ChangePasswordCard />
            </div>
            {username && <AccountDataCard username={username} />}
          </div>
        ) : null}
        {tab === 'notifications' ? <NotificationPrefsCard /> : null}
        {tab === 'ai' ? <AiAccessCard /> : null}
      </div>
    </section>
  )
}
