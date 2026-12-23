import { GrowthNotice } from '@/components/growth/feedback'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { BookOpen, Coins, ExternalLink, Gauge, Globe2, GraduationCap, MapPin, Pencil } from 'lucide-react'
import type { MeProfile } from '@/hooks/api/use-modules'
import type { UserResponse } from '@/lib/types'
import { useWallet } from '@/hooks/api/use-currency'
import { useGamificationProfile } from '@/hooks/api/use-modules'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { mediaThumb } from '@/lib/media'
import { roleLabel } from '@/lib/role-labels'
import { titleText } from '@/lib/growth'
import { useLang } from '@/lib/i18n'

const ROLE_STYLE: Record<string, string> = {
  user: 'border-border bg-muted/40 text-foreground',
  reviewer: 'border-primary/25 bg-primary/10 text-primary',
  editor: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300 ',
  editor_in_chief: 'border-primary bg-primary text-primary-foreground',
}

export function MeIdentityHeader({
  profile,
  account,
  compact = false,
}: {
  profile: MeProfile
  account?: UserResponse
  compact?: boolean
}) {
  const displayName = account?.display_name || account?.username || profile.username
  const initials = displayName.slice(0, 2).toUpperCase()
  const wallet = useWallet()
  const growth = useGamificationProfile()
  const lang = useLang()
  const en = lang === 'en'
  const title = growth.data?.custom_title?.trim() || titleText(growth.data?.title_key, lang)
  const frame = growth.data?.profile_frame
  const [profileOpen, setProfileOpen] = useState(false)

  const summary = <div className="mt-2 max-w-sm space-y-2">
    <Link to="/me" search={{ tab: 'points', section: 'growth' }} className="block text-xs text-muted-foreground">
      <span className="flex flex-wrap justify-between gap-2">
        <span>{en ? `Lv.${profile.activity.level} · ${profile.activity.xp} XP in all` : `Lv.${profile.activity.level} · 累计经验 ${profile.activity.xp}`}</span>
        <span>{profile.activity.next_threshold != null ? '升级还差 ' + profile.activity.to_next + ' 经验' : '已达最高等级'}</span>
      </span>
      <progress aria-label={en ? 'Progress to the next level' : '升级进度'} className="mt-1 block h-1 w-full accent-primary" max={1} value={profile.activity.progress} />
    </Link>
    {growth.data && <GrowthNotice key={growth.data.user_id} profile={growth.data} />}
  </div>

  const avatarButton = (
    <button
      type="button"
      onClick={() => setProfileOpen(true)}
      className="group relative shrink-0 rounded-full outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <Avatar aria-hidden="true" className={cn(
        compact ? 'h-11 w-11 border-2 border-background bg-muted/30 ring-2 ring-primary/15' : 'h-20 w-20 border-4 border-background bg-muted/30 ring-2 ring-primary/15 sm:h-24 sm:w-24',
        frame ? `avatar-frame-${frame}` : '',
      )}>
        <AvatarImage src={mediaThumb(account?.avatar_url, 256)} alt="" />
        <AvatarFallback data-i18n-skip className={compact ? 'text-sm' : 'text-xl'}>
          {initials}
        </AvatarFallback>
      </Avatar>
      <span className="absolute inset-x-1 bottom-1 hidden rounded-full bg-background/80 py-0.5 text-center text-[9px] font-medium text-foreground shadow-sm backdrop-blur group-hover:block">
        资料
      </span>
      {/* Named by its content (the avatar is decoration), so the visible 「资料」 and the name agree. */}
      <span className="sr-only">{en ? 'View profile card' : '查看个人资料卡'}</span>
    </button>
  )

  const profileDialog = (
    <ProfileDialog
      open={profileOpen}
      onOpenChange={setProfileOpen}
      profile={profile}
      account={account}
      displayName={displayName}
    />
  )

  if (compact) {
    return (
      <>
        <section className="flex min-w-0 items-center gap-3">
          {avatarButton}
          <div className="min-w-0">
            <p className="text-[13px] text-muted-foreground">
              我的空间 · {title}
            </p>
            <p data-i18n-skip className="truncate text-lg leading-tight">{displayName}</p>
          </div>
          <span className="ml-auto hidden font-mono text-[11px] text-muted-foreground sm:inline">
            @{profile.username}
          </span>
        </section>
        {summary}
        {profileDialog}
      </>
    )
  }

  return (
    <section className="pb-1">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          {avatarButton}
          <div className="min-w-0">
            <p className="text-[13px] text-muted-foreground">
              我的空间
            </p>
            <h1 data-i18n-skip className="mt-1 text-2xl leading-tight tracking-tight sm:text-3xl">
              {displayName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="max-w-full break-all font-mono text-xs">@{profile.username}</span>
              <span className="inline-flex items-center gap-1 border border-primary/20 bg-primary/[0.04] px-2 py-0.5 text-[11px] text-primary">
                {en ? 'Title' : '称号'} · <span data-i18n-skip>{title}</span>
              </span>
              <Badge
                variant="outline"
                className={cn('rounded-none px-2 py-0.5 text-[11px]', ROLE_STYLE[profile.permission_role])}
              >
                {profile.permission_label || roleLabel(profile.permission_role)}
              </Badge>
              {profile.permission_role === 'editor_in_chief' && profile.permission_role_label ? (
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  · {profile.permission_role_label}
                </span>
              ) : null}
              <Link
                to="/me"
                search={{ tab: 'points', section: 'growth' }}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
              >
                <Gauge className="h-3.5 w-3.5" />
                等级 {profile.activity.level}
                {growth.data ? (
                  <span className="hidden text-[10px] text-muted-foreground sm:inline">
                    {en ? `· ${growth.data.unlocked_count} ${growth.data.unlocked_count === 1 ? 'badge' : 'badges'}` : `· ${growth.data.unlocked_count} 枚勋章`}
                  </span>
                ) : null}
                <span className="hidden text-[10px] text-muted-foreground sm:inline">成长记录</span>
              </Link>
              <Link
                to="/me"
                search={{ tab: 'points' }}
                className="inline-flex items-center gap-1 text-xs text-primary"
              >
                <Coins className="h-3.5 w-3.5" />
                可用经验 {wallet.data ? wallet.data.balance.toLocaleString('zh-CN') : '—'}
              </Link>
              <Link
                to="/u/$username"
                params={{ username: profile.username }}
                data-i18n-allow
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                公开主页
              </Link>
            </div>
            {account?.affiliation ? (
              <p className="mt-2 truncate text-xs text-muted-foreground">{account.affiliation}</p>
            ) : null}
            {summary}
          </div>
        </div>

      </div>
      {profileDialog}
    </section>
  )
}

function ProfileDialog({
  open,
  onOpenChange,
  profile,
  account,
  displayName,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  profile: MeProfile
  account?: UserResponse
  displayName: string
}) {
  const initials = displayName.slice(0, 2).toUpperCase()
  const joined = account?.created_at
    ? new Date(account.created_at).toLocaleDateString('zh-CN', {
        year: 'numeric',
        month: 'long',
      })
    : null
  const links = [
    account?.website ? { href: account.website, label: '个人网站', icon: Globe2 } : null,
    account?.google_scholar
      ? { href: account.google_scholar, label: 'Google Scholar', icon: BookOpen }
      : null,
  ].filter(Boolean) as Array<{ href: string; label: string; icon: typeof Globe2 }>

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl">个人资料</DialogTitle>
          <DialogDescription>
            这里只展示你愿意公开的介绍；账号邮箱和设置项仍留在设置页。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <div className="flex items-start gap-4 rounded-lg border bg-muted/20 p-4">
            <Avatar className="h-16 w-16 shrink-0 border bg-background">
              <AvatarImage src={mediaThumb(account?.avatar_url, 256)} alt="" />
              <AvatarFallback data-i18n-skip className="text-xl">{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p data-i18n-skip className="text-lg leading-tight">{displayName}</p>
              <p className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">
                @{profile.username}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={cn('rounded-none px-2 py-0.5 text-[11px]', ROLE_STYLE[profile.permission_role])}
                >
                  {profile.permission_label || roleLabel(profile.permission_role)}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  等级 {profile.activity.level}
                </span>
                {joined ? (
                  <span className="text-xs text-muted-foreground">加入于 {joined}</span>
                ) : null}
              </div>
            </div>
          </div>

          {account?.bio ? (
            <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
              {account.bio}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">还没有写个人介绍。</p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {account?.affiliation || account?.department ? (
              <ProfileField
                icon={GraduationCap}
                label="单位 / 院系"
                value={[account.affiliation, account.department].filter(Boolean).join(' · ')}
              />
            ) : null}
            {account?.academic_title ? (
              <ProfileField icon={BookOpen} label="职称 / 身份" value={account.academic_title} />
            ) : null}
            {account?.location ? (
              <ProfileField icon={MapPin} label="所在地" value={account.location} />
            ) : null}
            {account?.contact_email ? (
              <ProfileField icon={BookOpen} label="联系邮箱" value={account.contact_email} />
            ) : null}
          </div>

          {account?.research_interests ? (
            <div>
              <p className="text-[11px] text-muted-foreground">关注方向</p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6">{account.research_interests}</p>
            </div>
          ) : null}

          {account?.subject_disciplines?.length ? (
            <div>
              <p className="text-[11px] text-muted-foreground">学科标签</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {account.subject_disciplines.map((item) => (
                  <span key={item} className="rounded-full border bg-background px-2.5 py-1 text-xs">
                    {item}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {links.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {links.map(({ href, label, icon: Icon }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </a>
              ))}
            </div>
          ) : null}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/u/$username" params={{ username: profile.username }} data-i18n-allow>
              <ExternalLink className="h-3.5 w-3.5" />
              公开主页
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link to="/me" search={{ tab: 'settings', section: 'profile' }}>
              <Pencil className="h-3.5 w-3.5" />
              编辑资料
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ProfileField({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof MapPin
  label: string
  value: string
}) {
  return (
    <div className="rounded-lg border bg-background px-3 py-2.5">
      <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
        <Icon className="h-3 w-3" />
        {label}
      </p>
      <p className="mt-1 break-words text-sm">{value}</p>
    </div>
  )
}
