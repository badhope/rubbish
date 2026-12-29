import { FeaturedMedals, MedalButton } from '@/components/growth/medal'
import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowUpRight,
  Award,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  ChevronRight,
  Globe2,
  Mail,
  MapPin,
  MessageSquare,
  MessageSquareText,
  Share2,
  UserPlus,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { useDisciplines, usePublicReadingLists } from '@/hooks/api/use-modules'
import type { PublicProfile } from '@/hooks/api/use-profile'
import type { ReadingListResponse } from '@/lib/types'
import { coverImageSrcSet } from '@/lib/cover-image'
import { api } from '@/lib/api'
import { extractError } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Masthead } from '@/components/layout/masthead'
import { WorkRing } from '@/components/layers/paper-ring'
import { useStructures } from '@/hooks/api/use-structures'
import { useTabSlide } from '@/hooks/use-tab-slide'
import { ContributionRow } from '@/components/profile/contribution-row'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { mediaThumb } from '@/lib/media'
import { CountUp } from '@/components/motion/count-up'
import { Reveal } from '@/components/motion/reveal'
import { typeLabel } from '@/lib/resource-labels'
import { useLang } from '@/lib/i18n'
import { titleText, frameText } from '@/lib/growth'
import { PROFILE_TABS as TABS, type ProfileTab } from '@/lib/profile-tabs'

function fmtDate(value: string | null): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
}

const STAT_ITEMS = [
  { key: 'works', zh: '作品', en: 'Works', icon: BookOpen },
  { key: 'forum_topics', zh: '主题帖', en: 'Threads', icon: MessageSquareText },
  { key: 'forum_replies', zh: '回应', en: 'Replies', icon: MessageSquare },
  { key: 'followers', zh: '关注者', en: 'Followers', icon: Users },
  { key: 'following', zh: '关注', en: 'Following', icon: UserPlus },
] as const

export function PublicProfileView({
  profile,
  actions,
  footer,
  tab,
  onTabChange,
}: {
  profile: PublicProfile
  actions?: ReactNode
  footer?: ReactNode
  tab: ProfileTab
  onTabChange: (tab: ProfileTab) => void
}) {
  const user = profile.user
  const lang = useLang()
  const en = lang === 'en'
  const accent = user.accent_color || '#2f5d46'
  const name = user.display_name || user.username
  const title = user.custom_title?.trim() || titleText(user.title_key, lang)
  const frame = user.profile_frame
  const handleDiffers = name.toLocaleLowerCase() !== user.username.toLocaleLowerCase()
  const [bannerFailed, setBannerFailed] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const row = useTabSlide<HTMLElement>('profile')
  const { shapes, ready } = useStructures(profile.works.filter((work) => !work.cover_image).map((work) => work.id))
  const [shared, setShared] = useState(false)
  const [certField, setCertField] = useState('')
  const [certStatement, setCertStatement] = useState('')
  const [certBusy, setCertBusy] = useState(false)
  const lastSpokeAt = profile.topics[0]?.created_at ?? null
  const disciplines = useDisciplines()
  const disciplineNames = new Map((disciplines.data ?? []).map((item) => [item.slug, item.name]))
  // 公开合集是站内已有的“系列/专栏”容器；作者主页把它列出来，读者才能顺着一路读。
  const publicLists = usePublicReadingLists(1, 100)
  const authorLists = (publicLists.data?.data ?? []).filter(
    (list) => list.owner_username === user.username,
  )
  const subjectAreas = (user.subject_disciplines ?? []).map((slug) => ({
    slug,
    name: disciplineNames.get(slug) ?? slug,
  }))
  const links = [
    user.website ? { href: user.website, label: en ? 'Website' : '个人网站', icon: Globe2 } : null,
    user.google_scholar
      ? { href: user.google_scholar, label: 'Google Scholar', icon: BookOpen }
      : null,
    user.orcid ? { href: user.orcid, label: 'ORCID', icon: Award } : null,
    user.contact_email
      ? { href: `mailto:${user.contact_email}`, label: user.contact_email, icon: Mail }
      : null,
  ].filter(Boolean) as Array<{ href: string; label: string; icon: typeof Globe2 }>

  const shareProfile = async () => {
    const url = `${window.location.origin}${window.location.pathname}${tab === 'works' ? '' : `?tab=${tab}`}`
    try {
      if (navigator.share) {
        await navigator.share({ title: en ? `${name} on Scientific Intelligence Sec.6` : `${name} 的主页`, url })
        return
      }
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(url)
      setShared(true)
      toast.success(en ? 'Profile link copied' : '主页链接已复制')
      window.setTimeout(() => setShared(false), 1600)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      toast.error(en ? 'Could not copy. Copy the address bar instead.' : '复制失败，请手动复制地址栏链接')
    }
  }

  const tabCounts: Record<ProfileTab, number> = {
    works: profile.stats.works,
    qa: (profile.stats.questions ?? 0) + (profile.stats.answers ?? 0),
    thoughts: profile.stats.thoughts ?? 0,
    topics: profile.stats.forum_topics,
    collections: authorLists.length,
    about: profile.stats.badges,
  }

  return (
    <div className="space-y-4">
      <Masthead className="profile-board">
          {user.banner_url && !bannerFailed ? (
            <img
              src={mediaThumb(user.banner_url, 1600)}
              alt=""
              loading="lazy"
              decoding="async"
              className="profile-banner"
              onError={() => setBannerFailed(true)}
            />
          ) : null}
          <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
            {user.avatar_url && !avatarFailed ? (
              <img
                src={mediaThumb(user.avatar_url, 256)}
                alt=""
                loading="lazy"
                decoding="async"
                className={cn(
                  'h-16 w-16 shrink-0 rounded-full object-cover sm:h-20 sm:w-20',
                  frame ? `avatar-frame-${frame}` : '',
                )}
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <span
                className={cn(
                  'flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-xl font-semibold text-white ring-1 ring-border sm:h-20 sm:w-20 sm:text-2xl',
                  frame ? `avatar-frame-${frame}` : '',
                )}
                style={{ backgroundColor: accent }}
              >
                {name.slice(0, 1)}
              </span>
            )}
            <div className="min-w-0 flex-[1_1_220px] pb-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1>
                  {name}
                </h1>
                {profile.is_owner ? <Badge variant="outline">我的主页</Badge> : null}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 border border-primary/20 bg-primary/[0.04] px-1.5 py-0.5 text-primary">
                  {en ? 'Title' : '称号'} · {title}
                </span>
                {user.level ? (
                  <span className="inline-flex items-center gap-1 border bg-muted/20 px-1.5 py-0.5 text-muted-foreground">
                    {en ? 'Level' : '档位'} {user.level}
                  </span>
                ) : null}
                {frame ? (
                  <span className="inline-flex items-center gap-1 border bg-muted/20 px-1.5 py-0.5 text-muted-foreground">
                    {en ? 'Frame' : '头像框'} · {frameText(frame, lang)}
                  </span>
                ) : null}
              </div>
              {!!profile.featured_badges?.length && <FeaturedMedals medals={profile.badges} keys={profile.featured_badges} primary={profile.primary_badge} />}
              {handleDiffers ? (
                <p className="mt-0.5 text-xs text-muted-foreground">@{user.username}</p>
              ) : null}
              {user.bio ? (
                <p className="mt-1.5 line-clamp-3 max-w-2xl text-[13px] leading-5 text-muted-foreground sm:text-sm sm:leading-6">
                  {user.bio}
                </p>
              ) : (
                <p className="mt-1.5 text-[13px] text-muted-foreground">
                  {profile.is_owner ? (
                    <>
                      {en ? 'No bio yet.' : '还没有写简介。'}
                      <Link
                        to="/me"
                        search={{ tab: 'settings', section: 'profile' }}
                        className="ml-1 text-primary hover:underline"
                      >
                        {en ? 'Add a line on your profile page' : '去资料页补一句'}
                      </Link>
                      {en ? ' so people know who you are.' : '，别人会更知道你。'}
                    </>
                  ) : en ? (
                    'No bio yet.'
                  ) : (
                    '还没有写简介。'
                  )}
                </p>
              )}
            </div>
            <div className="masthead-actions">
              <Button size="sm" variant="outline" onClick={() => void shareProfile()}>
                {shared ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
                <span>{shared ? (en ? 'Copied' : '已复制') : en ? 'Share profile' : '分享主页'}</span>
              </Button>
              {actions}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground sm:mt-4 sm:text-sm">
            {(user.affiliation || user.department || user.academic_title) && (
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" />
                {[user.affiliation, user.department, user.academic_title].filter(Boolean).join(' · ')}
              </span>
            )}
            {user.location && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
                {user.location}
              </span>
            )}
            {user.created_at && (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" />
                {en ? 'Joined' : '加入于'} {fmtDate(user.created_at)}
              </span>
            )}
            {lastSpokeAt && (
              <span className="inline-flex items-center gap-1.5">
                <MessageSquareText className="h-3.5 w-3.5" />
                {en ? 'Last posted' : '最近发言'} {fmtDate(lastSpokeAt)}
              </span>
            )}
          </div>

          {links.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 sm:mt-3 sm:gap-2">
              {links.map((link) => {
                const Icon = link.icon
                return (
                  <a
                    key={link.href}
                    href={link.href}
                    target={link.href.startsWith('mailto:') ? undefined : '_blank'}
                    rel="noreferrer"
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary sm:px-3 sm:py-1.5 sm:text-xs"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 whitespace-normal break-all text-left">{link.label}</span>
                  </a>
                )
              })}
            </div>
          )}

          {/* Strata · web (round 11 · Me review): the figures are one line of text on a phone, not a 2 × 2 grid between rules. */}
          <div className="profile-figures mt-2.5 flex flex-wrap items-baseline gap-x-3.5 gap-y-1 sm:mt-4 sm:gap-x-5 sm:gap-y-2 sm:border-y sm:py-3">
            {STAT_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.key}
                  className={cn(
                    'items-baseline gap-1 sm:gap-1.5',
                    item.key === 'forum_replies' ? 'hidden sm:inline-flex' : 'inline-flex',
                  )}
                >
                  <Icon className="hidden h-3.5 w-3.5 translate-y-0.5 text-muted-foreground sm:inline" />
                  <span className="text-base font-semibold tabular-nums leading-none sm:text-xl">
                    <CountUp value={profile.stats[item.key]} />
                  </span>
                  <span className="text-[11px] text-muted-foreground sm:text-xs" data-i18n-skip>{en ? item.en : item.zh}</span>
                </div>
              )
            })}
          </div>
        <nav ref={row} aria-label={en ? 'Profile sections' : '主页内容分类'} className="page-tabs" role="tablist">
          {TABS.map((key) => {
            const labels: Record<ProfileTab, [string, string]> = {
              works: ['作品', 'Works'],
              qa: ['问答', 'Q&A'],
              thoughts: ['想法', 'Thoughts'],
              topics: ['讨论', 'Threads'],
              collections: ['专栏', 'Columns'],
              about: ['关于', 'About'],
            }
            const label = en ? labels[key][1] : labels[key][0]
            const active = tab === key
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(key)}
              >
                {label}
                {key !== 'about' ? (
                  <span className="fig-n">{tabCounts[key]}</span>
                ) : null}
              </button>
            )
          })}
        </nav>

      </Masthead>

      {footer}

      <div className="profile-panels">
        <div>
          {tab === 'collections' ? (
            <Card>
              <CardContent className="pt-4 sm:pt-5">
                {authorLists.length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-9 text-center">
                    <BookOpen className="mx-auto h-5 w-5 text-muted-foreground" />
                    <p className="mt-2 text-sm font-medium">{en ? 'No public columns yet' : '还没有公开专栏'}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {profile.is_owner
                        ? en ? 'Put a few works in a series and readers can follow them in order.' : '把几篇作品编成一个系列，读者就能顺着读。'
                        : en ? 'Series the author makes public will appear here.' : '作者公开系列后会出现在这里。'}
                    </p>
                    {profile.is_owner ? (
                      <Button size="sm" className="mt-3" asChild>
                        <Link to="/me" search={{ tab: 'library' }}>{en ? 'Manage my series' : '管理我的系列'}</Link>
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {authorLists.map((list: ReadingListResponse) => (
                      <Link
                        key={list.id}
                        to="/series/$listId"
                        params={{ listId: String(list.id) }}
                        className="group rounded-lg border p-3 transition-colors hover:border-primary/40 hover:bg-muted/20"
                      >
                        <span className="flex items-start justify-between gap-3">
                          <span className="line-clamp-2 text-sm font-medium leading-5 group-hover:text-primary">
                            {list.name}
                          </span>
                          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                            {en ? `${list.item_count} ${list.item_count === 1 ? 'piece' : 'pieces'}` : `${list.item_count} 篇`}
                          </span>
                        </span>
                        {list.description ? (
                          <span className="mt-1.5 line-clamp-2 block text-xs leading-5 text-muted-foreground">
                            {list.description}
                          </span>
                        ) : null}
                        {list.preview_items?.length ? (
                          <span className="mt-2 block truncate text-[11px] text-muted-foreground">
                            {list.preview_items.map((item) => item.title).join(' / ')}
                          </span>
                        ) : null}
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : tab === 'works' ? (
            <Card>
              <CardContent className="pt-4 sm:pt-5">
                {profile.works.length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-9 text-center">
                    <BookOpen className="mx-auto h-5 w-5 text-muted-foreground" />
                    <p className="mt-2 text-sm font-medium">{en ? 'No public works yet' : '还没有公开作品'}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {profile.is_owner
                        ? en ? 'Once published, your works line up here by date.' : '发布之后，作品会按时间排在这里。'
                        : en ? 'Works will appear here once the author publishes them.' : '等作者发布之后，会出现在这里。'}
                    </p>
                    {profile.is_owner ? (
                      <Button size="sm" className="mt-3" asChild>
                        <Link to="/write">{en ? 'Write the first one' : '去写第一篇'}</Link>
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {profile.works.map((work, index) => (
                      <Reveal asChild key={work.id} index={index} step={80}>
                        <Link
                          className="group flex gap-3 rounded-lg border p-3 transition-colors hover:border-primary/40 hover:bg-muted/20"
                          to="/catalog/$resourceId"
                          params={{ resourceId: String(work.id) }}
                        >
                        {work.cover_image ? (
                          <img
                            src={work.cover_image}
                            srcSet={coverImageSrcSet(work.cover_image)}
                            sizes="56px"
                            alt=""
                            loading="lazy"
                            decoding="async"
                            width={56}
                            height={72}
                            className="h-[72px] w-14 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <span className="w-24 shrink-0 self-center"><WorkRing id={work.id} structure={shapes[work.id]} ready={ready} /></span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-sm font-medium leading-5 group-hover:text-primary">
                            {work.title}
                          </span>
                          <span className="mt-1 block text-[11px] text-muted-foreground">
                            <span data-i18n-allow>{typeLabel(work.type)}</span> · <span>{work.discipline}</span>
                          </span>
                          <span className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                            <span>
                              {work.published_at ? fmtDate(work.published_at) : en ? 'Unscheduled' : '未排期'}
                              {work.read_count > 0 ? (en ? ` · ${work.read_count} ${work.read_count === 1 ? 'read' : 'reads'}` : ` · ${work.read_count} 读`) : ''}
                              {work.discuss_count > 0 ? (en ? ` · ${work.discuss_count} ${work.discuss_count === 1 ? 'discussion' : 'discussions'}` : ` · ${work.discuss_count} 讨论`) : ''}
                            </span>
                            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
                          </span>
                        </span>
                        </Link>
                      </Reveal>
                    ))}
                  </div>
                )}
                {profile.stats.works > profile.works.length ? (
                  <div className="mt-3 flex justify-center border-t pt-3">
                    <Button variant="ghost" size="sm" asChild>
                      <Link to="/catalog" search={{ owner: user.username, sort: 'latest' }}>
                        {en ? (
                          <>See all · <CountUp value={profile.stats.works - profile.works.length} /> more</>
                        ) : (
                          <>还有 <CountUp value={profile.stats.works - profile.works.length} /> 篇，查看全部</>
                        )}
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {tab === 'qa' ? (
            <Card>
              <CardContent className="space-y-5 pt-4 sm:pt-5">
                <div>
                  <p className="mb-2 text-xs font-medium text-muted-foreground">{en ? `Questions asked (${profile.stats.questions ?? 0})` : `提过的问题（${profile.stats.questions ?? 0}）`}</p>
                  {(profile.questions ?? []).length === 0 ? (
                    <p className="rounded-lg border border-dashed bg-muted/20 px-4 py-5 text-center text-xs text-muted-foreground">{en ? 'No questions yet' : '还没有提过问题'}</p>
                  ) : (
                    <ul className="divide-y">
                      {(profile.questions ?? []).map((q) => (
                        <li key={q.id}>
                          <Link to="/forum/$topicId" params={{ topicId: String(q.id) }} className="flex items-start gap-3 py-2.5 text-sm hover:text-primary">
                            <span className="min-w-0 flex-1 line-clamp-2 font-medium leading-6">{q.title}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {en
                                ? `${q.accepted ? 'Solved · ' : ''}${q.answer_count} ${q.answer_count === 1 ? 'answer' : 'answers'}${q.bounty_points > 0 ? ` · bounty ${q.bounty_points}` : ''}`
                                : `${q.accepted ? '已解决 · ' : ''}${q.answer_count} 回答${q.bounty_points > 0 ? ` · 悬赏 ${q.bounty_points}` : ''}`}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium text-muted-foreground">{en ? `Answers written (${profile.stats.answers ?? 0})` : `写过的回答（${profile.stats.answers ?? 0}）`}</p>
                  {(profile.answers ?? []).length === 0 ? (
                    <p className="rounded-lg border border-dashed bg-muted/20 px-4 py-5 text-center text-xs text-muted-foreground">{en ? 'No answers yet' : '还没有写过回答'}</p>
                  ) : (
                    <ul className="divide-y">
                      {(profile.answers ?? []).map((a) => (
                        <li key={a.id}>
                          <Link to="/forum/$topicId" params={{ topicId: String(a.question_id) }} className="block py-2.5 hover:text-primary">
                            <span className="block text-sm font-medium line-clamp-1">{en ? 'A: ' : '答：'}<span>{a.question_title}</span></span>
                            <span className="mt-1 block text-xs leading-5 text-muted-foreground line-clamp-2">{a.body}</span>
                            {a.accepted ? <span className="mt-1 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">{en ? 'Accepted' : '已采纳'}</span> : null}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {tab === 'thoughts' ? (
            <Card>
              <CardContent className="pt-4 sm:pt-5">
                {(profile.thoughts ?? []).length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-9 text-center">
                    <p className="text-sm font-medium">{en ? 'No thoughts yet' : '还没有发过想法'}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{en ? 'Up to 200 characters and three pictures. Short can still be serious.' : '200 字以内，三张图，短也可以认真。'}</p>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {(profile.thoughts ?? []).map((t) => (
                      <li key={t.id} className="rounded-xl border border-border/70 bg-muted/10 p-3.5">
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{t.body}</p>
                        {t.images.length > 0 ? (
                          <div className="mt-2 flex gap-2">
                            {t.images.slice(0, 3).map((url) => (
                              <img key={url} src={url} alt="" className="h-16 w-16 rounded-lg object-cover" loading="lazy" />
                            ))}
                          </div>
                        ) : null}
                        <p className="mt-2 text-xs text-muted-foreground">
                          {en
                            ? `${fmtDate(t.created_at)} · ${t.like_count} ${t.like_count === 1 ? 'like' : 'likes'} · ${t.reply_count} ${t.reply_count === 1 ? 'comment' : 'comments'}`
                            : `${fmtDate(t.created_at)} · 赞同 ${t.like_count} · 评论 ${t.reply_count}`}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 text-right text-xs">
                  <Link to="/thoughts" className="text-primary hover:underline">{en ? 'Go to Thoughts →' : '去想法页 →'}</Link>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {tab === 'topics' ? (
            <Card>
              <CardContent className="pt-4 sm:pt-5">
                {profile.topics.length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-9 text-center">
                    <MessageSquareText className="mx-auto h-5 w-5 text-muted-foreground" />
                    <p className="mt-2 text-sm font-medium">{en ? 'Nothing in the Forum yet' : '还没有在讨论问答留下句子'}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {profile.is_owner
                        ? en ? 'A question or a look back is a fine start.' : '一个问题、一条复盘，都算开始。'
                        : en ? 'Threads will appear here once the author speaks up.' : '等作者开口之后，会出现在这里。'}
                    </p>
                    {profile.is_owner ? (
                      <Button size="sm" className="mt-3" asChild>
                        <Link to="/forum">{en ? 'Go to the Forum' : '去讨论问答'}</Link>
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <ul className="divide-y">
                    {profile.topics.map((topic, index) => (
                      <Reveal asChild key={topic.id} index={index} step={70}>
                        <li>
                        <Link
                          to="/forum/$topicId"
                          params={{ topicId: String(topic.id) }}
                          className="group flex items-start gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block line-clamp-2 text-sm font-medium leading-6 group-hover:text-primary">
                              {topic.title}
                            </span>
                            {topic.excerpt ? (
                              <span className="mt-1 line-clamp-2 text-[12px] leading-5 text-muted-foreground">
                                {topic.excerpt}
                              </span>
                            ) : null}
                            <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                              <span>{topic.board_name ?? (en ? 'Thread' : '主题帖')}</span>
                              <span aria-hidden>·</span>
                              <span>{en ? `${topic.reply_count} ${topic.reply_count === 1 ? 'reply' : 'replies'}` : `${topic.reply_count} 回应`}</span>
                              <span aria-hidden>·</span>
                              <span>{fmtDate(topic.last_activity_at ?? topic.created_at)}</span>
                            </span>
                          </span>
                          <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                        </Link>
                        </li>
                      </Reveal>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}

          {tab === 'about' ? (
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
              <Card>
                <CardContent className="space-y-4 pt-5 text-sm">
                  {subjectAreas.length > 0 ? (
                    <div className="border-b pb-4">
                      <h2 className="text-sm font-semibold">{en ? 'Subject areas' : '科目领域'}</h2>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {subjectAreas.map((area) => (
                          <Link
                            key={area.slug}
                            to="/fields/$slug"
                            params={{ slug: area.slug }}
                            className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            title={en ? `Open the ${area.name} field page` : `进入「${area.name}」领域页`}
                          >
                            <Badge
                              variant="secondary"
                              className="cursor-pointer text-[11px] font-normal transition-colors hover:bg-primary/10 hover:text-primary"
                            >
                              {area.name}
                            </Badge>
                          </Link>
                        ))}
                      </div>
                      <Link
                        to="/search"
                        search={{ type: 'people', discipline: subjectAreas[0]?.slug }}
                        className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary"
                      >
                        {en ? 'People in this field' : '看看同领域的人'} <ChevronRight className="h-3 w-3" />
                      </Link>
                    </div>
                  ) : profile.is_owner ? (
                    <div className="border-b pb-4">
                      <h2 className="text-sm font-semibold">{en ? 'Subject areas' : '科目领域'}</h2>
                      <p className="mt-1.5 text-muted-foreground">
                        {en ? 'No subject areas yet.' : '还没有选科目领域。'}
                        <Link
                          to="/me"
                          search={{ tab: 'settings', section: 'profile' }}
                          className="ml-1 text-primary hover:underline"
                        >
                          {en ? 'Add them on your profile page' : '去资料页补上'}
                        </Link>
                        {en ? '.' : '。'}
                      </p>
                    </div>
                  ) : null}
                  <div className="border-b pb-4">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                      <Award className="h-4 w-4 text-primary" />
                      {en ? 'Field certification' : '领域认证'}
                    </h2>
                    {(profile.certifications ?? []).length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(profile.certifications ?? []).map((name) => (
                          <span key={name} className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                            <Check className="h-3 w-3" /> {name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {profile.is_owner
                          ? en ? 'Not certified in a field yet. Name the field and describe your background; the site team reviews it.' : '尚未通过领域认证。写清领域与你的经历，提交给站务审核。'
                          : en ? 'Not certified in a field yet.' : '还没有通过领域认证。'}
                      </p>
                    )}
                    {profile.is_owner ? (
                      <form
                        className="mt-3 space-y-2"
                        onSubmit={async (e) => {
                          e.preventDefault()
                          if (certBusy) return
                          setCertBusy(true)
                          try {
                            await api.post('/certifications', { discipline: certField.trim(), statement: certStatement.trim() })
                            toast.success(en ? 'Request sent. The site team will review it.' : '认证申请已提交，等待站务审核')
                            setCertField('')
                            setCertStatement('')
                          } catch (err) {
                            toast.error(extractError(err, en ? 'Could not send the request' : '提交没成功'))
                          } finally {
                            setCertBusy(false)
                          }
                        }}
                      >
                        <div className="flex flex-wrap gap-2">
                          <input
                            value={certField}
                            onChange={(e) => setCertField(e.target.value)}
                            maxLength={40}
                            placeholder={en ? 'Field, e.g. bioinformatics' : '领域，例如：生物信息学'}
                            className="min-h-9 flex-1 rounded-lg border border-border/70 bg-muted/20 px-3 text-sm outline-none focus:border-primary/40 focus:bg-background"
                          />
                          <Button type="submit" size="sm" variant="outline" disabled={certBusy || certField.trim().length < 2 || certStatement.trim().length < 20}>
                            {en ? 'Request certification' : '申请认证'}
                          </Button>
                        </div>
                        <textarea
                          value={certStatement}
                          onChange={(e) => setCertStatement(e.target.value)}
                          maxLength={1000}
                          rows={2}
                          placeholder={en ? 'Why you belong to this field (at least 20 characters): research, works, projects or study.' : '说明你为什么属于这个领域（至少 20 字）：研究方向、作品、项目或学习经历。'}
                          className="w-full resize-y rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-sm outline-none focus:border-primary/40 focus:bg-background"
                        />
                      </form>
                    ) : null}
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold">{en ? 'Interests' : '关注方向'}</h2>
                    {user.research_interests ? (
                      <p className="mt-1.5 leading-7 text-muted-foreground">{user.research_interests}</p>
                    ) : (
                      <p className="mt-1.5 text-muted-foreground">
                        {profile.is_owner ? (
                          <>
                            {en ? 'No interests listed yet.' : '还没有留下关注方向。'}
                            <Link
                              to="/me"
                              search={{ tab: 'settings', section: 'profile' }}
                              className="ml-1 text-primary hover:underline"
                            >
                              {en ? 'Add them on your profile page' : '去资料页补上'}
                            </Link>
                            {en ? '.' : '。'}
                          </>
                        ) : en ? (
                          'No interests listed yet.'
                        ) : (
                          '还没有留下关注方向。'
                        )}
                      </p>
                    )}
                  </div>
                  {(user.affiliation || user.department || user.academic_title) && (
                    <div className="border-t pt-4">
                      <h2 className="text-sm font-semibold">{en ? 'Affiliation' : '机构'}</h2>
                      <p className="mt-1.5 text-muted-foreground">
                        {[user.affiliation, user.department, user.academic_title].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  )}
                  {user.location ? (
                    <div className="border-t pt-4">
                      <h2 className="text-sm font-semibold">{en ? 'Location' : '所在地'}</h2>
                      <p className="mt-1.5 text-muted-foreground">{user.location}</p>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-5">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <Award className="h-4 w-4 text-primary" /> {en ? 'Badges' : '勋章'}
                    <Badge variant="secondary">{profile.badges.length}</Badge>
                  </h2>
                  {profile.badges.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">{en ? 'No badges shown yet.' : '暂未展示勋章。'}</p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {profile.badges.map((badge) => (
                        <li
                          key={badge.key}
                          className={cn(
                            'flex items-start gap-2 rounded-lg border px-2.5 py-2',
                            badge.tier === 'gold'
                              ? 'border-amber-300/70 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                              : badge.tier === 'silver'
                                ? 'border-slate-300/70 bg-slate-50/80 dark:bg-slate-950/30 text-slate-700 dark:text-slate-300'
                                : 'border-emerald-200/70 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200',
                          )}
                        >
                          <span className="min-w-0">
                            <MedalButton medal={badge} primary={profile.primary_badge === badge.key} />
                            <span className="mt-0.5 block text-[10px] leading-4 opacity-80">{badge.description}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>
      </div>

      {/* Strata · web (round 11 · Me review): the participation figures follow the work, as on 我的. */}
      <ContributionRow counts={profile.contributions} />
    </div>
  )
}
