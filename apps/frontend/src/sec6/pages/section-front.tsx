import { Link } from '@tanstack/react-router'
import { ArrowRight, BookMarked, PenLine } from 'lucide-react'
import { HomeResume } from '@/components/home/home-resume'
import { FirstLinesIndex } from '@/components/discovery/first-lines-index'
import { ErrorState } from '@/components/common/state'
import { useFirstLines } from '@/hooks/api/use-first-lines'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { count, formatDay, plainText } from '@/sec6/format'
import { KINDS, kindOf, type Kind } from '@/sec6/kinds'
import { RECOMMENDATION_WORTH, type Ranked } from '@/sec6/ranking'
import { sectionOf } from '@/sec6/sections'
import { SectionBoard } from '@/sec6/shell/section-board'
import { SampleNote } from '@/sec6/shell/sample-note'
import { StoryLink, StoryPicture } from '@/sec6/story'
import type { StorySection } from '@/sec6/membership'
import { PerspectiveFront } from '@/sec6/perspectives/views'
import { TopicIndex } from './section-topics'
import { useDeclared, useLatestStories, useRankedStories, type Story } from '@/sec6/use-stories'

const titleOf = (work: Story) => work.short_title?.trim() || work.title
const link = (work: Story) => ({ kind: 'work' as const, id: String(work.id) })

/** Clicks as they are; the recommendation is said beside them, never added to them. */
function Signals({ story }: { story: Ranked<Story> }) {
  const en = useLang() === 'en'
  const kind = kindOf(story.item)
  return (
    <span className="signals">
      <span>{en ? kind.en : kind.zh}</span>
      <span>{en ? count(story.clicks, 'click', 'clicks') : `${story.clicks} 次点击`}</span>
      {story.recommended && <span className="picked"><BookMarked className="h-3.5 w-3.5" aria-hidden="true" />{en ? 'Editors recommend' : '编辑推荐'}</span>}
    </span>
  )
}

/** The rule, worked through with the numbers on this page. */
function WhyThisLeads({ lead, next }: { lead: Ranked<Story>; next?: Ranked<Story> }) {
  const en = useLang() === 'en'
  const sum = (story: Ranked<Story>) => (story.recommended ? `${story.clicks} + ${RECOMMENDATION_WORTH} = ${story.score}` : `${story.score}`)
  return (
    <details className="why-lead">
      <summary>{en ? 'Why this story leads' : '为什么是这一篇'}</summary>
      <div>
        <p>{en
          ? `Stories are ranked by clicks inside the section. An editorial recommendation is worth ${RECOMMENDATION_WORTH} clicks.`
          : `按栏目内的点击排序，编辑推荐折合 ${RECOMMENDATION_WORTH} 次点击。`}</p>
        <table>
          <tbody>
            <tr><th scope="row">{titleOf(lead.item)}</th><td>{sum(lead)}</td></tr>
            {next && <tr><th scope="row">{titleOf(next.item)}</th><td>{sum(next)}</td></tr>}
          </tbody>
        </table>
        <p>{en
          ? 'The count on the page is always the real one. Several recommendations still count once. A tie goes to the story more people opened, then to the newer one.'
          : '页面上显示的始终是真实点击数。多位编辑推荐也只算一次。分数相同时，点击多的在前；仍相同，新的在前。'}</p>
      </div>
    </details>
  )
}

function FrontWaiting() {
  const en = useLang() === 'en'
  return <div className="front-waiting" role="status" aria-busy="true"><span className="sr-only">{en ? 'Loading' : '加载中'}</span><i /><div><i /><i /><i /><i /></div></div>
}

/**
 * A section's front page. The most-read story leads at full size with others still in view, and the newest
 * list stands beside it, so "most read" and "newest" are never confused.
 */
export function SectionFront({ section, kind }: { section: StorySection; kind?: Kind }) {
  const en = useLang() === 'en'
  const { isAuthenticated } = useAuth()
  const { ranked, isLoading, isError, refetch } = useRankedStories(section)
  const latest = useLatestStories(section)
  const about = sectionOf(section)
  const lead = ranked[0]
  const second = ranked[1]
  // Perspectives gives pictures to one more story, to stand beside its longer list.
  const pictured = ranked.slice(1, section === 'perspectives' ? 4 : 3)
  const more = ranked.slice(1 + pictured.length)
  const newest = latest.works.slice(0, 7)

  return (
    <div className="front" data-front={section} data-i18n-skip>
      <SectionBoard section={section} actions={
        <>
          <Link to="/write" className="act-solid"><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Write for this section' : '给这一栏投稿'}</Link>
          <Link to="/guidelines" search={{ section, from: '/write' }} hash={`rules-${section}`}>{en ? 'What we look for' : '投稿要求'}</Link>
        </>
      } />

      {section === 'perspectives' && <PerspectiveFront />}
      {section === 'rubbish' && isAuthenticated && <HomeResume />}

      {isLoading ? <FrontWaiting /> : isError ? (
        <ErrorState message={en ? 'This section did not load' : '这一栏没加载出来'} onRetry={refetch} />
      ) : !lead ? (
        section === 'perspectives' ? null : (
          <p className="front-empty">{en ? 'Nothing public here yet. The first piece could be yours.' : '这一栏还没有公开的内容。第一篇可以是你的。'}</p>
        )
      ) : (
        <>
          <div className="front-grid">
            <article className="front-lead">
              <StoryLink item={link(lead.item)}>
                <StoryPicture src={lead.item.cover_image} section={section} sizes="(max-width: 1023px) 100vw, 820px" priority />
                <span className="lead-words">
                  <Signals story={lead} />
                  <strong>{titleOf(lead.item)}</strong>
                  <span className="lead-dek">{plainText(lead.item.abstract ?? '', en ? 170 : 90)}</span>
                </span>
              </StoryLink>
              <WhyThisLeads lead={lead} next={second} />
            </article>

            <section className="front-latest" aria-labelledby="front-latest">
              <h2 id="front-latest">{en ? 'Newest' : '最新发布'}</h2>
              <ol>
                {newest.map((work) => (
                  <li key={work.id}><StoryLink item={link(work)}><time dateTime={work.created_at}>{formatDay(work.created_at, en)}</time>{titleOf(work)}</StoryLink></li>
                ))}
              </ol>
              {section === 'rubbish' && <Link to="/catalog" className="more-link">{en ? 'The whole archive' : '全部档案'}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
            </section>

            <ul className="front-second">
              {pictured.map((story) => (
                <li key={story.item.id}>
                  <StoryLink item={link(story.item)}>
                    <StoryPicture src={story.item.cover_image} section={section} sizes="(max-width: 767px) 40vw, 400px" />
                    <span><strong>{titleOf(story.item)}</strong><Signals story={story} /></span>
                  </StoryLink>
                </li>
              ))}
            </ul>
          </div>

          <TopicIndex section={section} works={latest.works} />

          {more.length > 0 && (
            <section className="front-more" aria-labelledby="front-more">
              <h2 id="front-more">{en ? 'More people are reading' : '大家也在读'}</h2>
              <ul>
                {more.slice(0, 6).map((story) => (
                  <li key={story.item.id}>
                    <StoryLink item={link(story.item)}>
                      <strong>{titleOf(story.item)}</strong>
                      <p>{plainText(story.item.abstract ?? '', en ? 130 : 64)}</p>
                      <Signals story={story} />
                    </StoryLink>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {section === 'rubbish' ? <RubbishArchive kind={kind} /> : section === 'perspectives' && !lead ? null : (
        <SampleNote
          zh={`文章还没有“所属栏目”和“话题”这两个字段。这里按作者选的类型和学科自动归入${about.zh}，话题由标题、学科和标签里的词判断，编辑还不能改；点击数和编辑推荐来自现有接口。`}
          en={`Articles have no section or topic field yet. These are placed in ${about.en} by the type and subject their authors chose, and in a topic by the words in their title, subject and tags. Editors cannot change either yet. Clicks and recommendations come from the existing API.`}
        />
      )}
    </div>
  )
}

/** What the archive has that the other fronts do not: kinds, first lines, and the ways into every work. */
function RubbishArchive({ kind }: { kind?: Kind }) {
  const en = useLang() === 'en'
  const firstLines = useFirstLines(6)
  const items = firstLines.data?.data ?? []
  return (
    <>
      <section className="archive-kinds" aria-labelledby="archive-kinds">
        <h2 id="archive-kinds">{en ? 'Know what you are reading' : '先看清是哪一种'}</h2>
        <p>{en ? 'Real, made up, meant as satire, or only reasoned through. The mark repeats what the author says.' : '是真的、编的、讽刺的，还是只在脑子里推演过。标记照作者自己的说明来。'}</p>
        <ul>
          {(Object.keys(KINDS) as Kind[]).map((key) => (
            <li key={key}>
              {key === 'research'
                ? <Link to="/catalog" search={{ track: 'paper', kind: 'serious' } as never}><strong>{en ? KINDS[key].en : KINDS[key].zh}</strong><small>{en ? KINDS[key].enMeans : KINDS[key].zhMeans}</small></Link>
                : <Link to="/rubbish" search={kind === key ? {} : { kind: key }} resetScroll={false} activeOptions={{ exact: true }} aria-current={kind === key ? 'true' : undefined}><strong>{en ? KINDS[key].en : KINDS[key].zh}</strong><small>{en ? KINDS[key].enMeans : KINDS[key].zhMeans}</small></Link>}
            </li>
          ))}
        </ul>
        {kind && kind !== 'research' && <DeclaredList kind={kind} />}
        <nav aria-label={en ? 'Ways into the archive' : '进入档案的几条路'}>
          <Link to="/catalog">{en ? 'All works' : '全部作品'}</Link>
          <Link to="/tags">{en ? 'Tags, fields and years' : '标签、方向与归档'}</Link>
          <Link to="/issues">{en ? 'Collections and lists' : '合集与书单'}</Link>
          <Link to="/about/rubbish">{en ? 'Where SI6 came from' : '科情六处的来历'}</Link>
        </nav>
        <SampleNote
          zh="作品还没有这四种标记的字段。虚构、讽刺和思想实验取自作者在文中的说明，是本次评审的示例；没有说明的作品保留原来的类型。"
          en="Works have no field for these four marks yet. Fiction, satire and thought experiments repeat what authors say in the text, as an example for this review. Works that say nothing keep their existing type."
        />
      </section>
      {firstLines.isError && !firstLines.data && (
        <section className="archive-openings">
          <button type="button" className="min-h-11 text-sm underline underline-offset-4"
            disabled={firstLines.isFetching} onClick={() => void firstLines.refetch()}>
            {en ? 'Retry loading opening lines' : '重新加载作品摘录'}
          </button>
        </section>
      )}
      {items.length > 0 && (
        <section className="archive-openings">
          <FirstLinesIndex items={items} from="home" variant="home" totalWorks={firstLines.data?.total_works ?? 0} showsOpenings={firstLines.data?.shows_openings ?? false} threadCount={0} />
        </section>
      )}
    </>
  )
}

function DeclaredList({ kind }: { kind: Exclude<Kind, 'research'> }) {
  const en = useLang() === 'en'
  const declared = useDeclared(kind)
  if (declared.isLoading) return <p role="status">{en ? 'Loading…' : '加载中…'}</p>
  if (declared.isError) return <ErrorState message={en ? 'This list did not load' : '这个列表没加载出来'} onRetry={declared.refetch} />
  return (
    <ol className="declared">
      {declared.works.map((work) => <li key={work.id}><StoryLink item={link(work)}><time dateTime={work.created_at}>{formatDay(work.created_at, en)}</time>{titleOf(work)}</StoryLink></li>)}
    </ol>
  )
}
