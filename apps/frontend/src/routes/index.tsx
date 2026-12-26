import { HomeResume, useResumeEntry } from '@/components/home/home-resume'
import { useMemo, useState, type PointerEvent } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { useEditorialPicks, useResources } from '@/hooks/api/use-modules'
import { useFirstLines } from '@/hooks/api/use-first-lines'
import { useStructures } from '@/hooks/api/use-structures'
import { FirstLinesIndex } from '@/components/discovery/first-lines-index'
import { CatalogQuery, RowPlaceholders, scopeSearch, type Scope } from '@/components/catalog/catalog-query'
import { CatalogIndexRow } from './catalog/-catalog-index-row'
import { ErrorState } from '@/components/common/state'
import { PageOpening } from '@/components/common/page-opening'
import { HomeBoard } from '@/components/layers/home-board'
import { HomeImmersive } from '@/components/home/home-immersive'
import { QuestionBar } from '@/components/home/question-bar'
import { CommunityFeed } from '@/components/home/community-feed'
import { CommunityRail } from '@/components/home/community-rail'
import { HomeCheckin } from '@/components/home/home-checkin'
import { WorkShelf } from '@/components/layers/work-shelf'
import { translateText, useLang } from '@/lib/i18n'
import { dailyDateLabel, quoteForDay, topicForDay } from '@/lib/daily-home'
import { dailyQuotes } from '@/data/daily-quotes'
import { useFollowingFeed } from '@/hooks/api/use-explore'
import { worksFromToday } from '@/lib/layers'
import { AnnouncementChip, AnnouncementDialog, useAnnouncementPortal } from '@/components/common/announcement-dialog'
import { GuestCover } from '@/components/layout/guest-cover'
import { OnsiteTools } from '@/components/toolbox/onsite-tools'
import { ModuleHead } from '@/components/home/module-head'
import { ZipReveal } from '@/components/home/zip-reveal'
import { recordNumber } from '@/lib/evidence'
import { TOOLBOX_CATEGORY_RULE, isInternalToolUrl, toolboxCategoryLabel, toolboxInternal } from '@/lib/toolbox-category'
import { pickDailyToolbox } from '@/lib/toolbox-home'
import { Feather, FlaskConical, MessagesSquare, Quote, RefreshCw, Sparkles, Wrench } from 'lucide-react'

export const Route = createFileRoute('/')({
  component: HomePage,
})

interface HomeTopic {
  id: number
  title: string
  board_name: string | null
  paper_id?: number | null
  reply_count: number
  last_reply_at: string | null
  created_at: string
  author: { display_name?: string | null; username: string } | null
}

function HomeInlineError({
  title,
  detail,
  en,
  onRetry,
}: {
  title: string
  detail?: string
  en: boolean
  onRetry: () => void
}) {
  return (
    <div
      role="alert"
      className="flex animate-in flex-col gap-2 rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-3 fade-in-0 slide-in-from-top-1 motion-reduce:animate-none sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm text-foreground">
        <span className="font-medium">{title}</span>
        {detail && <span className="ml-2 text-muted-foreground">{detail}</span>}
      </p>
      <button
        type="button"
        onClick={onRetry}
        aria-label={en ? `Retry: ${title}` : `重试：${title}`}
        className="inline-flex shrink-0 items-center gap-1.5 self-start text-sm text-primary underline-offset-4 hover:underline sm:self-auto"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        {en ? 'Retry' : '重试'}
      </button>
    </div>
  )
}

function HomePage() {
  const { isAuthenticated, capabilities, canRead, wallKnown } = usePublicReadAccess()

  if (isAuthenticated) return <MemberHome />
  if (!wallKnown && capabilities.isLoading) return <PageOpening />
  if (!canRead) return <GuestCover />
  return <MemberHome publicViewer />
}

function MemberHome({ publicViewer = false }: { publicViewer?: boolean }) {
  const lang = useLang()
  const en = lang === 'en'
  const notice = useAnnouncementPortal()
  const editorialQuery = useEditorialPicks(4)
  const navigate = useNavigate()
  const [recentOpen, setRecentOpen] = useState(false)
  const research = useResources({ track: 'paper', paper_kind: 'serious', sort: 'created_at', order: 'desc', page_size: 4 }, true, false)
  const recent = useResources({ sort: 'created_at', order: 'desc', page_size: 8 }, true, false)
  // Three candidates, so a day whose work has no online text still has a drawing.
  // Round 11 review: a returning reader saw the half-read work twice (接着读, then as today's feature).
  // The feature now skips the work the 接着读 ticket already offers.
  const resumeEntry = useResumeEntry(!publicViewer)
  const resumeId = resumeEntry?.resource_id
  const candidates = useMemo(
    () => worksFromToday((recent.data?.data ?? []).filter((item) => item.id !== resumeId), 3),
    [recent.data, resumeId],
  )
  const { shapes, ready } = useStructures(candidates.map((work) => work.id))
  const work = candidates.find((item) => (shapes[item.id]?.sections.length ?? 0) > 2) ?? (ready ? candidates[0] : undefined)
  const absurdQ = useResources({ track: 'paper', paper_kind: 'absurd', sort: 'created_at', order: 'desc', page_size: 4 }, true, false)
  const absurd = absurdQ.data?.data ?? []
  const firstLinesQ = useFirstLines(8)
  const openings = firstLinesQ.data?.data.filter((item) => item.content_track === 'essay').slice(0, 3) ?? []
  // 指针倾斜只在桌面：移动端没有 hover，硬套会在下滑时抖。
  function tiltCard(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse') return
    const cell = (event.target as HTMLElement).closest('.deck-cell, [data-tilt-cell]') as HTMLElement | null
    if (!cell) return
    const rect = cell.getBoundingClientRect()
    cell.style.setProperty('--ry', `${(((event.clientX - rect.left) / rect.width - 0.5) * 9).toFixed(2)}deg`)
    cell.style.setProperty('--rx', `${(((event.clientY - rect.top) / rect.height - 0.5) * -6).toFixed(2)}deg`)
  }
  function resetTilt(event: PointerEvent<HTMLDivElement>) {
    const cell = (event.target as HTMLElement).closest('.deck-cell, [data-tilt-cell]') as HTMLElement | null
    cell?.style.removeProperty('--rx')
    cell?.style.removeProperty('--ry')
  }

  function searchWorks(q: string, next: Scope) {
    void navigate({ to: '/catalog', search: { q: q || undefined, ...scopeSearch(next) } })
  }
  // 工具库首页每天每类轮一条，固定四格；免费资源另在工具库页单独成类。
  const toolboxQ = useQuery({
    queryKey: ['home', 'toolbox'],
    queryFn: async () => (await api.get('/toolbox')).data,
    staleTime: 5 * 60_000,
  })
  const freeToolCount =
    (toolboxQ.data?.categories as { key: string; count: number }[] | undefined)?.find(
      (category) => category.key === 'free',
    )?.count ?? 0
  const forumQ = useQuery({
    queryKey: ['home', 'forum-latest'],
    queryFn: async () =>
      (
        await api.get('/forum/topics', {
          params: { page: 1, page_size: 8, sort: 'latest' },
        })
      ).data,
    // 首页回访不重复拉同一批话题；一分钟内视为新鲜，切回首页先显示缓存。
    staleTime: 60_000,
  })

  // 编辑精选只在真的有精选时出现；没有精选的日子不摆一个“正在整理”的空架子。
  const picks = editorialQuery.data?.data ?? []
  const topics: HomeTopic[] = forumQ.data?.data ?? []
  const following = useFollowingFeed(!publicViewer)
  const followedResources = following.data?.resources.slice(0, 2) ?? []
  const followedTopics = following.data?.topics.slice(0, 1) ?? []
  const followedSeries = following.data?.series.slice(0, 1) ?? []
  const hasFollowing =
    !publicViewer &&
    (followedResources.length > 0 ||
      followedTopics.length > 0 ||
      followedSeries.length > 0)
  const today = new Date()
  const quote = quoteForDay(dailyQuotes, today)
  const quoteDate = dailyDateLabel(today, en)
  const todayTopic = topicForDay(topics, today)
  const otherTopics = todayTopic ? topics.filter((topic) => topic.id !== todayTopic.id).slice(0, 3) : topics.slice(0, 3)

  return (
    <>
      {notice.announcement && (
        <AnnouncementDialog
          announcement={notice.announcement}
          open={notice.open}
          onOpenChange={notice.onOpenChange}
        />
      )}
      <div className="home-immersive-page">
        <div className="home-immersive-stage">
          <HomeImmersive works={recent.data?.data ?? []} />
        </div>
        <div className="home-legacy-flow">
      <HomeBoard embedded work={work} structure={work && shapes[work.id]} ready={ready} picks={picks}
        workError={recent.isError} onRetryWork={() => void recent.refetch()}
        questionBar={<QuestionBar />}
        resume={publicViewer ? undefined : <HomeResume />}
        notice={notice.announcement && <AnnouncementChip announcement={notice.announcement} seen={notice.seen} onOpen={() => notice.setOpen(true)} />}>
        <CatalogQuery scope="all" onSearch={searchWorks} onRecentChange={setRecentOpen} />
      </HomeBoard>

      <OnsiteTools />

      <CommunityFeed works={recent.data?.data ?? []} worksLoading={recent.isLoading} />

      <CommunityRail works={recent.data?.data ?? []} worksLoading={recent.isLoading} />

      {!publicViewer && <HomeCheckin />}

      {!publicViewer && following.isError && <div className="px-1 pb-4">
        <HomeInlineError en={en} title={en ? 'Following did not load.' : '关注动态没加载出来。'}
          detail={en ? 'The rest of the home page is unaffected.' : '首页其余内容不受影响。'} onRetry={() => void following.refetch()} />
      </div>}
      {hasFollowing && <section className="home-follow" aria-label={en ? 'Following' : '关注动态'}>
        <div className="home-follow-head">
          <span className="home-follow-kicker">{en ? 'Following' : '关注动态'}</span>
          <Link to="/explore" search={{ tab: 'following' }}>{en ? 'See all' : '全部'} →</Link>
        </div>
        <div className="home-follow-list">
          {followedResources.map((resource) => (
            <Link
              className="home-follow-item"
              key={`r-${resource.id}`}
              to="/catalog/$resourceId"
              params={{ resourceId: String(resource.id) }}
            >
              <span className="home-follow-type">{en ? 'Work' : '作品'}</span>
              <span className="home-follow-title" data-i18n-skip>{resource.short_title?.trim() || resource.title}</span>
              <small data-i18n-skip>{resource.author_name}</small>
            </Link>
          ))}
          {followedTopics.map((topic) => (
            <Link
              className="home-follow-item"
              key={`t-${topic.id}`}
              to="/forum/$topicId"
              params={{ topicId: String(topic.id) }}
            >
              <span className="home-follow-type">
                {topic.viewer_unread && <span className="home-follow-dot" aria-label={en ? 'Unread' : '未读'} />}
                {en ? 'Discussion' : '讨论'}
              </span>
              <span className="home-follow-title" data-i18n-skip>{topic.title}</span>
              <small>{en ? `${topic.reply_count} ${topic.reply_count === 1 ? 'reply' : 'replies'}` : `${topic.reply_count} 条回应`}</small>
            </Link>
          ))}
          {!followedTopics.length && followedSeries.map((series) => (
            <Link
              className="home-follow-item"
              key={`s-${series.id}`}
              to="/series/$listId"
              params={{ listId: String(series.id) }}
            >
              <span className="home-follow-type">{en ? 'Series' : '系列'}</span>
              <span className="home-follow-title" data-i18n-skip>{series.name}</span>
              <small>{en ? `${series.item_count} ${series.item_count === 1 ? 'work' : 'works'}` : `${series.item_count} 篇`}</small>
            </Link>
          ))}
        </div>
      </section>}

      {editorialQuery.isError && <div className="px-1 pb-4">
        <HomeInlineError en={en} title={en ? 'Editor’s picks did not load.' : '编辑精选没加载出来。'}
          detail={en ? 'The pinned shelf still works.' : '置顶的编辑精选入口还在。'} onRetry={() => void editorialQuery.refetch()} />
      </div>}
      {!recentOpen && <section className="sheet home-module" data-module="research">
        <ModuleHead
          index="02"
          kicker={en ? 'Empirical research' : '实证研究'}
          title={en ? 'Newest research on the site' : '最近公开的研究'}
          note={en ? 'Each paper opens with its structure, not a teaser.' : '每篇都以可复现的结构公开，不是一张封面。'}
          icon={FlaskConical}
          action={<Link to="/catalog" search={scopeSearch('serious')}>{en ? 'All research' : '全部实证研究'} →</Link>}
        />
        {research.isLoading ? <RowPlaceholders /> : research.isError ? <ErrorState message="研究列表没加载出来" onRetry={() => void research.refetch()} />
          : research.data?.data.length ? (
            <div className="home-deck" onPointerMove={tiltCard} onPointerLeave={resetTilt}>
              {research.data.data.map((item, index) => (
                <div className="deck-cell" key={item.id}>
                  <CatalogIndexRow index={index} priority={index < 2} resource={item} structure={shapes[item.id]} ready={ready} />
                </div>
              ))}
            </div>
          ) : <p className="locator-missing">{en ? 'No public research yet.' : '暂时还没有公开的研究。'}</p>}
      </section>}
      <section className="home-quote home-module" data-module="quote" aria-label={en ? 'A line for today' : '今日一句'}>
        <ModuleHead
          index="03"
          kicker={en ? 'Daily' : '每日'}
          title={en ? 'A line for today' : '今日一句'}
          note={quoteDate}
          icon={Quote}
        />
        <blockquote className="home-quote-text" data-i18n-skip>{quote.text}</blockquote>
        <cite className="home-quote-source" data-i18n-skip>
          —— {quote.author}《{quote.source}》
        </cite>
      </section>
      {forumQ.isError && <section className="sheet home-module home-talk" data-module="talk">
        <ModuleHead index="04" kicker={en ? 'In discussion' : '正在讨论'} title={en ? 'What people are talking about' : '论坛里正在聊什么'}
          icon={MessagesSquare} action={<Link to="/forum">{en ? 'Forum' : '讨论问答'} →</Link>} />
        <HomeInlineError en={en} title={en ? 'Discussion topics did not load.' : '论坛话题没加载出来。'}
          detail={en ? 'Open the Forum to read the latest threads.' : '可以直接去论坛看最新帖子。'} onRetry={() => void forumQ.refetch()} />
      </section>}
      {topics.length > 0 && <section className="sheet home-module home-talk" data-module="talk">
        <ModuleHead
          index="04"
          kicker={en ? 'In discussion' : '正在讨论'}
          title={en ? 'What people are talking about' : '论坛里正在聊什么'}
          icon={MessagesSquare}
          action={
            <>
              {publicViewer && (
                <Link
                  to="/forum"
                  search={{ compose: 1 }}
                  className="home-talk-cta"
                >
                  {en ? 'Say a line, no signup' : '说一句，不用注册'} →
                </Link>
              )}
              <Link to="/forum">{en ? 'Forum' : '讨论问答'} →</Link>
            </>
          }
        />
        {todayTopic && (
          <Link className="home-talk-today" to="/forum/$topicId" params={{ topicId: String(todayTopic.id) }}>
            <span className="home-talk-kicker">{en ? 'Today’s topic' : '今日话题'}</span>
            <span className="home-talk-today-body">
              <span className="home-talk-today-title" data-i18n-skip>{todayTopic.title}</span>
              <small data-i18n-skip>{[todayTopic.board_name && translateText(todayTopic.board_name, lang), en ? `${todayTopic.reply_count} ${todayTopic.reply_count === 1 ? 'reply' : 'replies'}` : `${todayTopic.reply_count} 条回应`].filter(Boolean).join(' · ')}</small>
            </span>
          </Link>
        )}
        {otherTopics.length > 0 && <div className="home-talk-list">{otherTopics.map((topic) => (
          <Link to="/forum/$topicId" params={{ topicId: String(topic.id) }} key={topic.id}>
            <span data-i18n-skip>{topic.title}</span>
            <small data-i18n-skip>{[topic.board_name && translateText(topic.board_name, lang), en ? `${topic.reply_count} ${topic.reply_count === 1 ? 'reply' : 'replies'}` : `${topic.reply_count} 条回应`].filter(Boolean).join(' · ')}</small>
          </Link>))}</div>}
      </section>}
      {absurdQ.isError && <section className="sheet home-module" data-module="absurd">
        <ModuleHead index="05" kicker={en ? 'Absurd writing' : '荒诞写作'} title={en ? 'New absurd writing' : '最近的荒诞写作'}
          icon={Feather} action={<Link to="/catalog" search={scopeSearch('absurd')}>{en ? 'All' : '全部'} →</Link>} />
        <HomeInlineError en={en} title={en ? 'Absurd writing did not load.' : '荒诞写作没加载出来。'}
          detail={en ? 'You can still browse the full catalogue.' : '还可以去目录看全部作品。'} onRetry={() => void absurdQ.refetch()} />
      </section>}
      {absurd.length > 0 && <section className="sheet home-module" data-module="absurd">
        <ModuleHead
          index="05"
          kicker={en ? 'Absurd writing' : '荒诞写作'}
          title={en ? 'New absurd writing' : '最近的荒诞写作'}
          note={en ? 'Serious form, unserious subject.' : '一本正经地写不正经的事。'}
          icon={Feather}
          action={<Link to="/catalog" search={scopeSearch('absurd')}>{en ? 'All' : '全部'} →</Link>}
        />
        <ZipReveal><WorkShelf works={absurd} tilt /></ZipReveal>
      </section>}
      {firstLinesQ.isError && <section className="sheet home-openings">
        <HomeInlineError en={en} title={en ? 'Opening lines did not load.' : '开篇摘录没加载出来。'}
          detail={en ? 'The works themselves are still available.' : '作品本身仍然可以读。'} onRetry={() => void firstLinesQ.refetch()} />
      </section>}
      {openings.length > 0 && <section className="sheet home-openings">
        <FirstLinesIndex items={openings} from={publicViewer ? null : 'home'} variant={publicViewer ? 'cover' : 'home'}
          totalWorks={firstLinesQ.data?.total_works ?? 0} showsOpenings={firstLinesQ.data?.shows_openings ?? false}
          threadCount={forumQ.data?.meta?.total ?? topics.length} />
      </section>}
      {picks.length > 1 && <section className="sheet home-module" data-module="picks">
        <ModuleHead
          index="06"
          kicker={en ? 'Editorial picks' : '编辑精选'}
          title={en ? 'More editorial picks' : '更多编辑精选'}
          icon={Sparkles}
        />
        <ol className="home-picks">
          {picks.slice(1).map((item) => (
            <li key={item.id}>
              <Link to="/catalog/$resourceId" params={{ resourceId: String(item.id) }}>
                <span className="pick-id">{recordNumber(item.id)}</span>
                <span className="pick-title" data-i18n-skip>{item.title}</span>
                <span className="pick-meta" data-i18n-skip>{[item.discipline && translateText(item.discipline, lang), item.year].filter(Boolean).join(' · ')}</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>}
      {toolboxQ.isError && <section className="sheet home-module" data-module="toolbox">
        <ModuleHead index="07" kicker={en ? 'Toolbox' : '工具库'} title={en ? 'A short shelf of useful tools' : '常用工具与资源清单'}
          icon={Wrench} action={<Link to="/toolbox">{en ? 'Open toolbox' : '打开工具库'} →</Link>} />
        <HomeInlineError en={en} title={en ? 'The toolbox shelf did not load.' : '工具库没加载出来。'}
          detail={en ? 'Open the full toolbox instead.' : '可以直接打开完整工具库。'} onRetry={() => void toolboxQ.refetch()} />
      </section>}
      {toolboxQ.data?.items?.length ? <section className="sheet home-module" data-module="toolbox">
        <ModuleHead
          index="07"
          kicker={en ? 'Toolbox' : '工具库'}
          title={en ? 'A short shelf of useful tools' : '常用工具与资源清单'}
          note={en ? `A short hand-kept shelf: finders, research tools, data, courses, plus ${freeToolCount} legal free resources. One per shelf, rotated daily.` : `站点自己维护的一小张清单：找文献、论文科研、数据、课程；另收 ${freeToolCount} 条合法免费资源。每天每类换一条。`}
          icon={Wrench}
          action={<Link to="/toolbox">{en ? `All ${toolboxQ.data.items.length} tools` : `全部 ${toolboxQ.data.items.length} 个`} →</Link>}
        />
        <ol className="home-tools">
          {pickDailyToolbox(
            toolboxQ.data.items as { id: number; slug: string; url: string; name: string; summary: string; category: string; sort_order: number }[],
          ).map((tool) => {
            const internal =
              toolboxInternal(tool.slug)?.url ??
              (isInternalToolUrl(tool.url) ? tool.url : null)
            const ariaLabel = en ? `Open ${tool.name}` : `打开 ${tool.name}`
            return (
              <li key={tool.id} className="relative">
                <span
                  aria-hidden
                  className={`absolute inset-x-0 top-0 h-[2px] ${TOOLBOX_CATEGORY_RULE[tool.category] ?? 'bg-emerald-600/40'}`}
                />
                <span className="tool-name" data-i18n-skip>{tool.name}</span>
                <span className="tool-note" data-i18n-skip>{tool.summary}</span>
                <span className="tool-cat">
                  {en
                    ? toolboxCategoryLabel(tool.category, true)
                    : ((toolboxQ.data.categories as { key: string; label: string }[]).find((c) => c.key === tool.category)?.label ?? tool.category)}
                </span>
                {internal ? (
                  <Link to={internal as never} aria-label={ariaLabel} className="home-tool-hit" />
                ) : (
                  <a
                    href={tool.url}
                    target="_blank"
                    rel="nofollow ugc noopener noreferrer"
                    aria-label={ariaLabel}
                    className="home-tool-hit"
                  />
                )}
              </li>
            )
          })}
        </ol>
      </section> : null}
        </div>
      </div>
    </>
  )
}
