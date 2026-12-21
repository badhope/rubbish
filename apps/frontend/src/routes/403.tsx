import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, LayoutDashboard, MessagesSquare } from 'lucide-react'
import { CoreSample } from '@/components/common/core-sample'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { placeLabel, placeOf } from '@/lib/places'
import { primaryRoleLabel } from '@/lib/role-labels'

/** Only same-site paths are shown or linked; anything else is dropped. */
function safeFrom(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (!value.startsWith('/') || value.startsWith('//') || value.length > 300) return undefined
  return value
}

export const Route = createFileRoute('/403')({
  validateSearch: (search: Record<string, unknown>): { from?: string } => {
    const from = safeFrom(search.from)
    return from ? { from } : {}
  },
  component: ForbiddenPage,
})

/** What the layer behind the door asks for, in the site's own role names. */
function needs(path: string, en: boolean): string {
  if (path.startsWith('/admin/economy')) return en ? 'a chief editor or the experience manager' : '内容主管、副主管或经验管理员'
  if (path.startsWith('/admin/system') || path.startsWith('/admin/community-ops')) return en ? 'an editor or above' : '内容整理及以上'
  if (path.startsWith('/admin') || path.startsWith('/ops-print')) return en ? 'a chief editor, deputy or site admin' : '内容主管、副主管或站务'
  if (path.startsWith('/editor/calibration')) return en ? 'an editor, section editor or coordinator' : '内容整理、分区整理或总协调'
  if (path.startsWith('/editor') || path.startsWith('/studio/editorial') || path.startsWith('/studio/moderation')) return en ? 'an editor or above' : '内容整理及以上'
  return en ? 'a role you do not have yet' : '你现在还没有的身份'
}

function ForbiddenPage() {
  const { from } = Route.useSearch()
  const router = useRouter()
  const lang = useLang()
  const en = lang === 'en'
  const { user, isAdmin, isAuthenticated } = useAuth()
  const place = from ? placeOf(from.split('?')[0]) : undefined
  const who = user ? `${user.display_name || user.username} · ${primaryRoleLabel(user.roles ?? [], isAdmin)}` : undefined
  const canGoBack = typeof window !== 'undefined' && window.history.length > 1

  return (
    <>
      <PageHeader
        title={en ? 'This layer needs another role' : '这一层需要相应身份'}
        description={
          en
            ? 'Reading, replying and saving are open to everyone. Queues and site administration belong to the roles that run them.'
            : '读、说话、回复和收藏对所有人开放。队列和站务属于负责它们的身份。'
        }
      />
      <div className="state-panel state-strata">
        <CoreSample kind="locked" />
        <div className="min-w-0">
          {from ? (
            <p className="state-title text-base font-medium">
              {en ? 'You tried to open ' : '你刚才想打开 '}
              <code className="break-all text-sm">{from}</code>
              {place && place.key !== 'site' ? (en ? ` in ${placeLabel(place, lang)}.` : `（${placeLabel(place, lang)}）。`) : en ? '.' : '。'}
            </p>
          ) : (
            <p className="state-title text-base font-medium">{en ? 'This page is behind a role.' : '这一页在某个身份后面。'}</p>
          )}
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {en ? 'It needs ' : '那里需要'}
            <strong className="font-semibold text-foreground">{needs(from ?? '', en)}</strong>
            {en ? '.' : '。'}
            {who ? (en ? ` You are signed in as ${who}.` : ` 你现在的身份是 ${who}。`) : ''}
            {en
              ? ' If you think you should have it, write to the site desk from the feedback wall.'
              : ' 如果你觉得自己应该有，可以在反馈墙告诉站务。'}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {canGoBack && (
              <Button type="button" onClick={() => router.history.back()}>
                <ArrowLeft className="h-4 w-4" />
                {en ? 'Back to where you were' : '回到刚才那页'}
              </Button>
            )}
            {isAuthenticated && (
              <Button asChild variant={canGoBack ? 'outline' : 'default'}>
                <Link to="/studio">
                  <LayoutDashboard className="h-4 w-4" />
                  {en ? 'My studio' : '去我的工作台'}
                </Link>
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to="/forum">
                <MessagesSquare className="h-4 w-4" />
                {en ? 'Community' : '去社区'}
              </Link>
            </Button>
            <Button asChild variant="ghost">
              <Link to="/forum" search={{ view: 'feedback' } as never}>{en ? 'Feedback wall' : '反馈墙'}</Link>
            </Button>
          </div>
        </div>
      </div>
    </>
  )
}
