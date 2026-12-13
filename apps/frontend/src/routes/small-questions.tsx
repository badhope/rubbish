import { useState } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CircleHelp, FlaskConical, MessageSquare, PenLine, RefreshCw } from 'lucide-react'
import { api } from '@/lib/api'
import { useResources } from '@/hooks/api/use-modules'
import { useStructures } from '@/hooks/api/use-structures'
import { Masthead } from '@/components/layout/masthead'
import { CatalogIndexRow } from './catalog/-catalog-index-row'
import { RowPlaceholders } from '@/components/catalog/catalog-query'
import { EmptyState, ErrorState } from '@/components/common/state'
import { Pagination } from '@/components/common/pagination'
import { Button } from '@/components/ui/button'
import { QuestionBar } from '@/components/home/question-bar'
import { WantButton } from '@/components/forum/want-button'
import { ClaimButton } from '@/components/forum/claim-button'
import { useLang } from '@/lib/i18n'

export const Route = createFileRoute('/small-questions')({
  component: SmallQuestionsPage,
})

interface SmallQuestionTopic {
  id: number
  title: string
  body: string
  board_name?: string | null
  reply_count: number
  answer_count?: number
  view_count?: number
  created_at: string
  last_reply_at?: string | null
  anonymous?: boolean
  author?: { username: string; display_name?: string | null } | null
  reactions?: Record<string, number>
  viewer_reactions?: string[]
}

const TEMPLATE = [
  {
    zh: ['标题就是问题', '一句话，具体到能被回答。不要“聊聊……”，要“为什么……”。'],
    en: ['Title is the question', 'One sentence, specific enough to answer. Not “let’s talk about…”, but “why…”.'],
  },
  {
    zh: ['开头先给答案', '三段以内说清你的判断，别让读者猜到最后。'],
    en: ['Answer first', 'State your judgment within three paragraphs; do not make readers wait for the end.'],
  },
  {
    zh: ['三条证据', '数据、文献、亲测都行，标清是哪一种；至少两个能点开的来源。'],
    en: ['Three pieces of evidence', 'Data, literature, or first-hand tests — label which; at least two clickable sources.'],
  },
  {
    zh: ['哪里可能错', '写出反例、样本偏差或你没法验证的部分。这一节比结论更像本站。'],
    en: ['Where it may be wrong', 'Name the counterexample, sampling bias, or what you cannot verify. This section sounds more like this site than the conclusion.'],
  },
  {
    zh: ['怎么继续验证', '留一个别人能接手的动作：换样本、补数据、做一次小实验。'],
    en: ['How to continue', 'Leave an action someone else can pick up: another sample, more data, a small experiment.'],
  },
]

const SEED_QUESTIONS = [
  {
    zh: '为什么同一篇论文，白天读和半夜读的判断不一样？',
    en: 'Why does the same paper read differently at noon and at midnight?',
    zhWhy: '判断漂移，可能不是玄学，而是疲劳、光线与时间压力。',
    enWhy: 'A judgment shift may come from fatigue, light, and deadline pressure.',
  },
  {
    zh: '为什么很多实验方法在原作者实验室有效，换个人就复现不了？',
    en: 'Why do many methods work in the original lab but fail when someone else repeats them?',
    zhWhy: '把“没写下来的动作”找出来，比再跑一遍更有用。',
    enWhy: 'Finding the unwritten step is often more useful than another run.',
  },
  {
    zh: '为什么审稿意见里最常见“样本量不足”，却很少说该补多少？',
    en: 'Why do reviews often say “the sample is too small” without saying how large it should be?',
    zhWhy: '一句话背后可能是功效分析，也可能只是安全的反对。',
    enWhy: 'Behind it may be a power analysis, or just a safe objection.',
  },
  {
    zh: '为什么越赶截止日期，越容易把图注和正文写岔？',
    en: 'Why do captions and body text drift apart as the deadline gets closer?',
    zhWhy: '图注是最后被读、也最容易被当作“附属品”的部分。',
    enWhy: 'Captions are read last and treated as an accessory.',
  },
  {
    zh: '为什么我们记得住失败实验的细节，却记不住成功实验的步骤？',
    en: 'Why do we remember failed experiments in detail but forget the steps of successful ones?',
    zhWhy: '失败有情绪钩子，成功容易被归因成“本来就应该”。',
    enWhy: 'Failure has an emotional hook; success feels inevitable.',
  },
  {
    zh: '为什么“多读文献”有时会让问题变得更不清楚？',
    en: 'Why does “read more literature” sometimes make the question less clear?',
    zhWhy: '读得越多，越容易把别人的问题当成自己的问题。',
    enWhy: 'The more you read, the easier it is to adopt someone else’s question.',
  },
  {
    zh: '为什么预印本读起来总比正式发表版更“敢说”？',
    en: 'Why do preprints often sound bolder than the final published version?',
    zhWhy: '少了排版和审稿，语气、限定条件和结论都会变。',
    enWhy: 'Without typesetting and review, tone, caveats, and claims all shift.',
  },
  {
    zh: '为什么同一组数据换一种图，结论看起来会更强？',
    en: 'Why does the same data look more convincing after a change of chart?',
    zhWhy: '坐标轴、起点和配色都在替作者做一部分论证。',
    enWhy: 'Axes, baselines, and color do part of the arguing for the author.',
  },
  {
    zh: '为什么科普文章越确定，读者越容易记住错误的细节？',
    en: 'Why do confident popular-science pieces leave readers with wrong details?',
    zhWhy: '确定的语气像结论，细节却常常是转述时被补上的。',
    enWhy: 'A confident tone reads like a conclusion; details get filled in on retelling.',
  },
  {
    zh: '为什么“显著”在实验室里和新闻标题里不是同一个意思？',
    en: 'Why does “significant” mean one thing in a lab and another in a headline?',
    zhWhy: '统计显著、效应大小和“值得注意”被压成了同一个词。',
    enWhy: 'Statistical significance, effect size, and “worth noticing” collapse into one word.',
  },
  {
    zh: '为什么很多复现失败，最后都被归因成“操作不熟练”？',
    en: 'Why do many failed replications end up blamed on “not being skilled enough”?',
    zhWhy: '这是最容易说出口的解释，也最难被证伪。',
    enWhy: 'It is the easiest explanation to offer, and the hardest to falsify.',
  },
  {
    zh: '为什么越靠近应用的研究，越难说清自己的对照是什么？',
    en: 'Why is it harder to name the control as research gets closer to application?',
    zhWhy: '真实场景里没有干净的空白组，只有“照常进行”的人。',
    enWhy: 'Real settings rarely have a clean blank group, only people carrying on as usual.',
  },
]

/** 按 ISO 周取一批种子问题：每周自然轮换，读者也可以手动换一批。 */
function isoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

const SEED_BATCH_SIZE = 6
const SEED_BATCHES = Math.ceil(SEED_QUESTIONS.length / SEED_BATCH_SIZE)

function seedBatchForWeek(date = new Date()): number {
  return isoWeek(date) % SEED_BATCHES
}

function fmtAgo(iso: string, en: boolean): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const minutes = Math.floor((Date.now() - t) / 60000)
  if (minutes < 1) return en ? 'just now' : '刚刚'
  if (minutes < 60) return en ? `${minutes} min ago` : `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return en ? `${hours} h ago` : `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return en ? `${days} d ago` : `${days} 天前`
  return new Date(iso).toLocaleDateString(en ? 'en' : 'zh-CN')
}

function SmallQuestionsPage() {
  const en = useLang() === 'en'
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as { page?: number }
  const page = Math.max(1, Number(search.page) || 1)
  const [seedBatch, setSeedBatch] = useState(() => seedBatchForWeek())
  const week = isoWeek(new Date())
  const seeds = Array.from({ length: SEED_BATCH_SIZE }, (_, offset) =>
    SEED_QUESTIONS[(seedBatch * SEED_BATCH_SIZE + offset) % SEED_QUESTIONS.length],
  )

  const { data, isLoading, isError, refetch } = useResources({
    tag: '小问题',
    page,
    page_size: 12,
    sort: 'created_at',
    order: 'desc',
  })
  const { shapes, ready } = useStructures((data?.data ?? []).map((item) => item.id))

  const questionsQ = useQuery({
    queryKey: ['small-questions', 'unanswered'],
    queryFn: async () =>
      (
        await api.get('/forum/topics', {
          params: { kind: 'question', sort: 'unanswered', page: 1, page_size: 6 },
        })
      ).data,
    staleTime: 60_000,
  })
  const questions: SmallQuestionTopic[] = questionsQ.data?.data ?? []
  const total = data?.meta.total ?? 0

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <Masthead
        className="small-questions-board"
        title={en ? 'Small questions' : '小问题'}
        note={
          en
            ? 'Not worth a thesis, but worth asking clearly. A question can be one line; an answer can be three sentences; a piece can grow out of either.'
            : '不值得开题，但值得问清楚。问题可以只有一句，回答可以只有三句，一篇小问题也可以从任何一边长出来。'
        }
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <Link to="/forum" search={{ kind: 'question' }}>
                <MessageSquare className="mr-1 h-3.5 w-3.5" />
                {en ? 'All questions' : '全部问题'}
              </Link>
            </Button>
          </>
        }
      >
        <p className="mt-4 max-w-2xl text-sm leading-7 text-muted-foreground">
          {en
            ? 'Science writing here is not a separate channel. It is a way to ask one concrete question, show the evidence, and say where it might be wrong.'
            : '这里的小问题不是另开一个科普频道。它只做一件事：把一个具体问题问清楚，把证据摊开，再说明哪里可能错。'}
        </p>
      </Masthead>

      <QuestionBar className="small-questions-ask" showLink={false} />

      <section className="sheet" aria-labelledby="small-questions-template">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="small-questions-template" className="flex items-center gap-2 text-lg font-semibold">
            <FlaskConical className="h-4 w-4 text-primary" />
            {en ? 'How to write one' : '一篇小问题怎么写'}
          </h2>
          <Link to="/submissions/new" className="text-sm text-muted-foreground hover:text-primary">
            {en ? 'Write a piece' : '写一篇'} <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
          </Link>
        </div>
        <ol className="mt-4 grid gap-4 sm:grid-cols-5">
          {TEMPLATE.map((item, index) => {
            const [title, body] = en ? item.en : item.zh
            return (
              <li key={title} className="border-t pt-3">
                <span className="font-mono text-[11px] text-primary">{String(index + 1).padStart(2, '0')}</span>
                <p className="mt-1 text-sm font-medium">{title}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{body}</p>
              </li>
            )
          })}
        </ol>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">
          {en
            ? 'On any question, choose “Write it up” to carry its title, five-part skeleton, and the “小问题” tag into the submission wizard. Tag a published piece with “小问题” to file it here.'
            : '在问题页点「写成一篇」，标题、五段骨架和「小问题」标签会自动带进投稿向导。发布作品时加上「小问题」标签，也会归到这里。'}
        </p>
      </section>

      <section className="sheet" aria-labelledby="small-questions-stall">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="small-questions-stall" className="flex items-center gap-2 text-lg font-semibold">
            <MessageSquare className="h-4 w-4 text-primary" />
            {en ? 'Question stall' : '问题摊'}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {en ? `Week ${week} · not articles` : `第 ${week} 周 · 不是文章`}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-[11px]"
              onClick={() => setSeedBatch((value) => (value + 1) % SEED_BATCHES)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {en ? 'Shuffle' : '换一批'}
            </Button>
          </div>
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">
          {en
            ? 'Six questions nobody has asked yet. Take one, change it, or ask it as it is. A question does not need a conclusion before it is posted.'
            : '六个还没人问出口的问题。可以原样拿走，也可以改得更像你自己的处境。问题不必先有结论才能发。'}
        </p>
        <div key={seedBatch} className="seed-batch mt-4 grid gap-2 sm:grid-cols-2">
          {seeds.map((item, index) => {
            const title = en ? item.en : item.zh
            const why = en ? item.enWhy : item.zhWhy
            return (
              <Link
                key={title}
                to="/forum"
                search={{ compose: 1, kind: 'question', ask: title }}
                className="group flex items-start gap-3 rounded-lg border border-border/70 bg-background/60 p-3 transition-colors hover:border-primary/35 hover:bg-muted/40"
              >
                <span className="font-mono text-[11px] text-primary">{String(index + 1).padStart(2, '0')}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-6 group-hover:underline group-hover:underline-offset-2">
                    {title}
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{why}</span>
                </span>
                <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            )
          })}
        </div>
      </section>

      <section className="sheet" aria-labelledby="small-questions-recent">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="small-questions-recent" className="text-lg font-semibold">
            {en ? 'Recently answered' : '最近写出来的'}
          </h2>
          <span className="text-xs text-muted-foreground">
            {isLoading ? (en ? 'Counting…' : '正在数…') : en ? `${total} pieces` : `${total} 篇`}
          </span>
        </div>
        <div className="mt-3">
          {isLoading ? (
            <RowPlaceholders />
          ) : isError ? (
            <ErrorState
              message={en ? 'Small questions did not load' : '小问题没加载出来'}
              onRetry={() => void refetch()}
            />
          ) : data?.data.length ? (
            <>
              <div className="result-list" data-testid="small-question-list">
                {data.data.map((item, index) => (
                  <CatalogIndexRow
                    key={item.id}
                    index={index}
                    priority={index < 2}
                    resource={item}
                    structure={shapes[item.id]}
                    ready={ready}
                  />
                ))}
              </div>
              <Pagination
                page={data.meta.page}
                totalPages={data.meta.total_pages}
                onPageChange={(next) =>
                  void navigate({ to: '/small-questions', search: { page: next } })
                }
              />
            </>
          ) : (
            <EmptyState
              compact
              title={en ? 'No small questions yet' : '还没有小问题'}
              description={
                en
                  ? 'Write the first one, or ask a question and let someone else pick it up.'
                  : '写下第一篇，或者先问一句，等别人接棒。'
              }
              action={
                <Button asChild size="sm">
                  <Link to="/submissions/new">
                    <PenLine className="mr-1 h-3.5 w-3.5" />
                    {en ? 'Write the first piece' : '写第一篇'}
                  </Link>
                </Button>
              }
            />
          )}
        </div>
      </section>

      <section className="sheet" aria-labelledby="small-questions-open">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="small-questions-open" className="flex items-center gap-2 text-lg font-semibold">
            <CircleHelp className="h-4 w-4 text-primary" />
            {en ? 'Still waiting for an answer' : '还没人回答'}
          </h2>
          <Link to="/forum" search={{ kind: 'question', sort: 'unanswered' }} className="text-sm text-muted-foreground hover:text-primary">
            {en ? 'All open questions' : '全部待回答'} <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="mt-3">
          {questionsQ.isLoading ? (
            <RowPlaceholders />
          ) : questionsQ.isError ? (
            <ErrorState
              message={en ? 'Open questions did not load' : '待回答问题没加载出来'}
              onRetry={() => void questionsQ.refetch()}
            />
          ) : questions.length ? (
            <div className="divide-y" data-testid="small-question-open-list">
              {questions.map((question) => {
                const want = question.reactions?.want ?? 0
                const claim = question.reactions?.claim ?? 0
                return (
                  <div key={question.id} className="flex items-start gap-2 py-3.5">
                    <Link
                      to="/forum/$topicId"
                      params={{ topicId: String(question.id) }}
                      className="group flex min-w-0 flex-1 items-start gap-3"
                    >
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/10 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                        问
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold leading-6 group-hover:underline group-hover:underline-offset-2">
                          {question.title}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                          <span>{question.board_name || (en ? 'Question' : '问题')}</span>
                          <span aria-hidden>·</span>
                          <span>{fmtAgo(question.created_at, en)}</span>
                          {want > 0 && (
                            <>
                              <span aria-hidden>·</span>
                              <span>{en ? `${want} also wonder` : `${want} 人同问`}</span>
                            </>
                          )}
                          {claim > 0 && (
                            <>
                              <span aria-hidden>·</span>
                              <span>{en ? `${claim} want to write` : `${claim} 人想写`}</span>
                            </>
                          )}
                          {(question.answer_count ?? 0) > 0 && (
                            <>
                              <span aria-hidden>·</span>
                              <span>{en ? `${question.answer_count} answers` : `${question.answer_count} 个回答`}</span>
                            </>
                          )}
                        </span>
                      </span>
                      <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </Link>
                    <div className="mt-0.5 flex shrink-0 flex-col items-end gap-1">
                      <WantButton
                        topicId={question.id}
                        count={want}
                        active={question.viewer_reactions?.includes('want') ?? false}
                      />
                      <ClaimButton
                        topicId={question.id}
                        count={claim}
                        active={question.viewer_reactions?.includes('claim') ?? false}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <EmptyState
              compact
              title={en ? 'No open questions' : '暂时没有待回答的问题'}
              description={
                en
                  ? 'Ask the first one. One sentence is enough.'
                  : '问第一个。一句话就够。'
              }
              action={
                <Button asChild size="sm">
                  <Link to="/forum" search={{ compose: 1, kind: 'question' }}>
                    <CircleHelp className="mr-1 h-3.5 w-3.5" />
                    {en ? 'Ask a question' : '问一个'}
                  </Link>
                </Button>
              }
            />
          )}
        </div>
      </section>
    </div>
  )
}
