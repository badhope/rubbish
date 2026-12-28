import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, MessageSquareText, Pin } from 'lucide-react'
import { QuestionBar } from '@/components/home/question-bar'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { api } from '@/lib/api'
import { formatRelativeTime } from '@/lib/time'
import { translateText, useLang } from '@/lib/i18n'
import { count, plainText } from '@/sec6/format'
import { SectionBoard } from '@/sec6/shell/section-board'
import { StoryLink } from '@/sec6/story'
import type { Topic } from '@/sec6/use-stories'

type View = 'talk' | 'questions' | 'ranked'
interface OpenSearch { view?: Exclude<View, 'talk'>; page?: number }

export const Route = createFileRoute('/open')({
  // The view and the page are in the address, so Back from a topic lands on the same list at the same place.
  validateSearch: (search: Record<string, unknown>): OpenSearch => {
    const page = Number(search.page)
    return {
      view: search.view === 'questions' || search.view === 'ranked' ? search.view : undefined,
      page: Number.isSafeInteger(page) && page > 1 ? page : undefined,
    }
  },
  component: OpenPage,
})

const PAGE = 15

function OpenPage() {
  const en = useLang() === 'en'
  const phone = useIsMobile()
  const { view: wanted, page = 1 } = Route.useSearch()
  // On a wide screen the ranking is always beside the list, so its own view only exists on a phone.
  const view: View = wanted === 'ranked' && !phone ? 'talk' : wanted ?? 'talk'
  const tabs: { key: View; label: string }[] = [
    { key: 'talk', label: en ? 'Discussions' : '讨论' },
    ...(phone ? [{ key: 'ranked' as const, label: en ? 'Ranked' : '热议榜' }] : []),
    { key: 'questions', label: en ? 'Q&A' : '问答' },
  ]
  return (
    <div className="open-page" data-i18n-skip>
      <SectionBoard section="open" actions={
        <>
          <Link to="/forum" search={{ compose: 1 }} className="act-solid"><MessageSquareText className="h-4 w-4" aria-hidden="true" />{en ? 'Start a discussion' : '发起讨论'}</Link>
          <Link to="/guidelines" search={{ section: 'open' }} hash="rules-open">{en ? 'How we talk here' : '这里怎么说话'}</Link>
        </>
      } />
      <div className="open-grid">
        <div className="open-main">
          <nav className="open-tabs" aria-label={en ? 'What to read in Open' : '开放平台的内容'}>
            {tabs.map((tab) => (
              <Link key={tab.key} to="/open" search={tab.key === 'talk' ? {} : { view: tab.key }} activeOptions={{ exact: true }}
                data-on={view === tab.key ? '' : undefined} aria-current={view === tab.key ? 'page' : undefined}>{tab.label}</Link>
            ))}
            <Link to="/forum" search={view === 'questions' ? { kind: 'question' } : {}} className="open-boards">{en ? 'Search and tags' : '搜索与标签'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </nav>
          {view === 'questions' && <QuestionBar className="open-ask small-questions-ask" />}
          {view === 'ranked' ? <Ranking /> : <Stream questions={view === 'questions'} page={page} />}
        </div>
        {!phone && <aside className="open-side"><Ranking /></aside>}
      </div>
    </div>
  )
}

function Stream({ questions, page }: { questions: boolean; page: number }) {
  const en = useLang() === 'en'
  const topics = useQuery({
    queryKey: ['sec6', 'open', questions ? 'question' : 'discussion', page],
    queryFn: async ({ signal }) =>
      (await api.get<{ data: Topic[]; meta?: { total?: number; total_pages?: number } }>('/forum/topics', {
        inlineTransientErrors: true, signal,
        params: { kind: questions ? 'question' : 'discussion', sort: 'latest', page, page_size: PAGE },
      })).data,
    staleTime: 20_000,
  })
  if (topics.isLoading) return <LoadingSkeleton rows={6} />
  if (topics.isError) return <ErrorState message={en ? 'The discussions did not load' : '讨论没加载出来'} onRetry={() => void topics.refetch()} />
  const list = topics.data?.data ?? []
  const view = questions ? { view: 'questions' as const } : {}
  const meta = topics.data?.meta
  const pages = meta?.total_pages ?? (meta?.total != null ? Math.ceil(meta.total / PAGE) : undefined)
  if (list.length === 0) {
    // A shared page may disappear after posts are moved or removed. Keep the selected tab.
    if (page > 1) return (
      <div className="front-empty">
        <p>{en ? 'There are no posts on this page.' : '这一页没有帖子。'}</p>
        <Link className="more-link" to="/open" search={view}>{en ? 'Back to the first page' : '回到第一页'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
      </div>
    )
    return <p className="front-empty">{questions ? (en ? 'No questions yet. Ask the first one above.' : '还没有问题。第一个可以在上面问。') : (en ? 'No discussions yet.' : '还没有讨论。')}</p>
  }
  return (
    <>
      <ol className="stream">
        {list.map((topic) => {
          const name = topic.anonymous ? (en ? 'Anonymous reader' : '匿名读者') : topic.author?.display_name || topic.author?.username || (en ? 'Former member' : '已注销用户')
          const replies = questions ? topic.answer_count ?? topic.reply_count : topic.reply_count
          return (
            <li key={topic.id}>
              <StoryLink item={{ kind: 'topic', id: String(topic.id) }}>
                {/* How much has been said comes first: it is what tells a conversation from a notice. */}
                <span className="stream-replies" data-quiet={replies ? undefined : ''}>
                  <b>{replies}</b>{' '}
                  <span>{questions ? (en ? (replies === 1 ? 'answer' : 'answers') : '个回答') : (en ? (replies === 1 ? 'reply' : 'replies') : '条回应')}</span>
                  {topic.accepted_reply_id ? <em><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />{en ? 'solved' : '已解决'}</em> : null}
                </span>
                <strong>{topic.is_pinned && <Pin className="h-4 w-4" aria-label={en ? 'Pinned' : '置顶'} />}{topic.title}</strong>
                <span className="stream-words">{plainText(topic.body, en ? 180 : 110)}</span>
                <span className="stream-meta">
                  <span>{name}</span>
                  {topic.board_name && <span>{en ? translateText(topic.board_name, 'en') : topic.board_name}</span>}
                  {topic.is_fictional && <span>{en ? 'Fiction' : '虚构'}</span>}
                  <time dateTime={topic.last_reply_at ?? topic.created_at}>{relative(topic.last_reply_at ?? topic.created_at, en)}</time>
                </span>
              </StoryLink>
            </li>
          )
        })}
      </ol>
      {(page > 1 || (pages ?? 0) > 1) && (
        <nav className="stream-pages" aria-label={en ? 'Pages' : '分页'}>
          {page > 1 ? <Link to="/open" search={{ ...view, ...(page > 2 ? { page: page - 1 } : {}) }}>{en ? 'Previous' : '上一页'}</Link> : <span />}
          <span>{pages && pages >= page ? (en ? `Page ${page} of ${pages}` : `第 ${page} / ${pages} 页`) : (en ? `Page ${page}` : `第 ${page} 页`)}</span>
          {page < (pages ?? 0) ? <Link to="/open" search={{ ...view, page: page + 1 }}>{en ? 'Next' : '下一页'}</Link> : <span />}
        </nav>
      )}
    </>
  )
}

const relative = (iso: string, en: boolean) => (en ? translateText(formatRelativeTime(iso), 'en') : formatRelativeTime(iso))

interface HotItem { rank: number; topic_id: number; title: string; kind: string; reply_count: number; agree_count: number; view_count: number }

/**
 * Ranked threads, with the measure said out loud. The week's list comes from /explore/hot; a quiet week falls
 * back to the forum's own order over all time and says that instead.
 */
function Ranking() {
  const en = useLang() === 'en'
  const ranking = useQuery({
    queryKey: ['sec6', 'open', 'ranking'],
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<{ week: boolean; items: HotItem[] }> => {
      const week = (await api.get<{ items: HotItem[] }>('/explore/hot', { params: { window: '7d', limit: 10 }, inlineTransientErrors: true, signal })).data.items
      if (week.length >= 5) return { week: true, items: week }
      let all: Topic[]
      try {
        const response = await api.get<{ data: Topic[] }>('/forum/topics', { params: { sort: 'hot', page: 1, page_size: 20 }, inlineTransientErrors: true, signal })
        // Pinned notices head the all-time list whatever their numbers.
        all = response.data.data.filter((topic) => !topic.is_pinned)
      } catch (error) {
        if (signal.aborted || !week.length) throw error
        return { week: true, items: week }
      }
      if (!all.length && week.length) return { week: true, items: week }
      return {
        week: false,
        items: all.slice(0, 10).map((topic, index) => ({
          rank: index + 1, topic_id: topic.id, title: topic.title, kind: topic.kind ?? 'discussion', reply_count: topic.reply_count, agree_count: 0, view_count: topic.view_count ?? 0,
        })),
      }
    },
  })
  const week = ranking.data?.week ?? true
  return (
    <section className="ranking" aria-labelledby="ranking-title">
      <h2 id="ranking-title">{en ? 'Ranked discussions' : '热议榜'}</h2>
      <p>{week
        ? en ? 'The past 7 days: replies count most, then agreements and views, and older activity fades.' : '近 7 天：回应权重最高，其次是赞同和浏览，越久的动静分量越轻。'
        : en ? 'All time: replies count double, plus views.' : '全部时间：回应算两分，加上浏览数。'}</p>
      {ranking.isLoading ? <LoadingSkeleton rows={4} /> : ranking.isError ? (
        <ErrorState message={en ? 'The ranking did not load' : '榜单没加载出来'} onRetry={() => void ranking.refetch()} />
      ) : !ranking.data?.items.length ? (
        <p>{en ? 'No discussions to rank yet.' : '还没有可上榜的讨论。'}</p>
      ) : (
        <ol>
          {ranking.data?.items.map((item) => (
            <li key={item.topic_id}>
              <StoryLink item={{ kind: 'topic', id: String(item.topic_id) }}>
                <b>{item.rank}</b>
                <span>{item.title}<small>{en ? count(item.reply_count, 'reply', 'replies') : `${item.reply_count} 条回应`} · {en ? count(item.view_count, 'view', 'views') : `${item.view_count} 次浏览`}</small></span>
              </StoryLink>
            </li>
          ))}
        </ol>
      )}
      <Link to="/explore" search={{ tab: 'hot' }} className="more-link">{en ? 'Full ranking' : '完整榜单'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
    </section>
  )
}
