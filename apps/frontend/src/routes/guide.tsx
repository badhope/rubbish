import { useEffect } from 'react'
import { createFileRoute, Link, useSearch } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  Flag,
  Lock,
  MessageSquare,
  PenLine,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { parseInternalLink } from '@/lib/internal-link'
import { SectionHeading } from '@/components/common/section-heading'
import { Reveal } from '@/components/motion/reveal'
import { ResearchGuide } from '@/components/guide/research-guide'
import { CommunityGuide } from '@/components/guide/community-guide'
import { CommunityRules } from '@/components/guide/community-rules'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useLang } from '@/lib/i18n'

export const Route = createFileRoute('/guide')({
  validateSearch: (search: Record<string, unknown>) => ({
    tab:
      search.tab === 'help'
        ? 'help'
        : search.tab === 'policies'
          ? 'policies'
          : search.tab === 'authors'
            ? 'authors'
            : 'start',
  }),
  component: GuidePage,
})

const STEPS = [
  {
    no: '01',
    icon: BookOpen,
    to: '/catalog' as const,
    zh: {
      title: '读什么',
      body: '先翻作品、问题和讨论。受地区访问策略影响，匿名可见范围不同；登录后可读全部公开内容。',
      action: '去作品',
    },
    en: {
      title: 'What to read',
      body: 'Browse works, questions and discussions. Anonymous access depends on region; signing in opens all public content.',
      action: 'Browse works',
    },
  },
  {
    no: '02',
    icon: PenLine,
    to: '/write' as const,
    zh: {
      title: '怎么写',
      body: '长文写作品，先选研究长文、荒诞写作或自由创作，可以套模板；短话留在讨论问答。登录即可发布，不必先攒经验。',
      action: '写第一篇',
    },
    en: {
      title: 'How to write',
      body: 'Long pieces go to Works: choose research, absurd or free writing, and start from a template if useful. Short remarks stay in Discussions & Q&A. Sign in to publish — no experience required.',
      action: 'Write the first piece',
    },
  },
  {
    no: '03',
    icon: MessageSquare,
    to: '/forum' as const,
    zh: {
      title: '怎么聊',
      body: '读到想接的话，去讨论问答回答或留一句；提问、找同伴、约讨论、组队，也在那里。',
      action: '去讨论问答',
    },
    en: {
      title: 'How to talk',
      body: 'When a line asks for a reply, answer it in Discussions & Q&A. Questions, collaborators, planned discussions and team-ups live there too.',
      action: 'Open Discussions & Q&A',
    },
  },
]

const BOUNDARIES = [
  {
    icon: Sparkles,
    to: '/guide?tab=policies',
    zh: {
      title: '虚构要标注',
      body: '荒诞、讽刺、思想实验，在标题区或正文开头写清“虚构创作”。别让读者把设定当事实。',
      link: '看完整边界',
    },
    en: {
      title: 'Mark fiction as fiction',
      body: 'Absurdist, satirical, or thought-experiment writing must say “fiction” in the title area or at the top of the body. Do not let readers mistake a premise for fact.',
      link: 'Read the full boundaries',
    },
  },
  {
    icon: Lock,
    to: '/privacy',
    zh: {
      title: '隐私留在门外',
      body: '公开帖不写手机号、身份证、住址、病历和聊天记录。真实姓名与单位，都不是必填。',
      link: '读隐私政策',
    },
    en: {
      title: 'Keep private lives out',
      body: 'Do not put phone numbers, ID numbers, home addresses, medical records, or chat logs in public posts. Real names and employers are never required.',
      link: 'Read the privacy policy',
    },
  },
  {
    icon: Flag,
    to: '/appeals',
    zh: {
      title: '举报与申诉',
      body: '帖子、回答、评论、作品与成员主页都有举报入口；被处理的内容，可在 7 天内到「申诉」页提交一次，由未参与原判的站务复核。',
      link: '去申诉页',
    },
    en: {
      title: 'Reports and appeals',
      body: 'Threads, answers, comments, works and profiles all have a report entry. If content is acted on, the author may appeal once within seven days on the Appeals page; a moderator who took no part reviews it.',
      link: 'Go to Appeals',
    },
  },
  {
    icon: ShieldAlert,
    to: '/about',
    zh: {
      title: '这里不做什么',
      body: '不做学术评价，不出具职称、学分、学历或公开证明；站内编号只用于定位，不是正式凭证。',
      link: '看站点边界',
    },
    en: {
      title: 'What this place does not do',
      body: 'No academic evaluation; no titles, credits, degrees, or public certificates. Site numbers only locate things; they are not official credentials.',
      link: 'Read the site boundaries',
    },
  },
]

const FAQ = [
  {
    zh: {
      q: '发东西需要申请吗？',
      a: '不用。注册并登录就能发讨论、提问；写作品前确认当版《写作与发布规范》即可，已确认过不用重复。自由创作直接公开；研究长文与荒诞写作提交编辑初审与互评后公开。',
    },
    en: {
      q: 'Do I need to apply before posting?',
      a: 'No. Register and sign in to post discussions and questions. Before writing a work, confirm the current Writing and Publishing Rules once if you have not already. Free writing publishes directly; research papers and absurd writing go through initial editorial review and peer review before publishing.',
    },
  },
  {
    zh: {
      q: '不登录能看多少？',
      a: '受地区访问策略影响：境外匿名可读公开作品与讨论；大陆及港澳台匿名主要看到封面与摘要，登录后读全文。收藏、关注、发帖与写作需要登录。',
    },
    en: {
      q: 'How much can I read without signing in?',
      a: 'It depends on region: anonymous visitors abroad can read public works and discussions; in mainland China, Hong Kong, Macau and Taiwan, anonymous visitors mainly see covers and summaries until they sign in. Bookmarks, follows, posting and writing require signing in.',
    },
  },
  {
    zh: {
      q: '写完能改吗？',
      a: '草稿随时改；已公开作品可在「工作台 → 我的创作」提交修订，按站内规则留下版本记录并消耗积分。被退回的内容，按意见改完再交一次。',
    },
    en: {
      q: 'Can I edit a piece after publishing?',
      a: 'Drafts can be changed at any time. Published works can be revised from Workspace → My work; revisions keep a version record and cost points under site rules. If a piece is returned, revise it and submit again.',
    },
  },
  {
    zh: {
      q: '为什么有些内容看不到？',
      a: '审核中、已下架或仅作者与运营可见的内容不会出现在公开列表。遇到坏链，可以在反馈墙留一句。',
    },
    en: {
      q: 'Why can\'t I see some content?',
      a: 'Items under review, removed, or visible only to the author and operators do not appear in public lists. If you hit a broken link, leave a note on the feedback wall.',
    },
  },
]

function GuidePage() {
  const { tab } = useSearch({ from: '/guide' })
  const lang = useLang()
  const en = lang === 'en'

  useEffect(() => {
    const suffix = en ? 'Guide — Scientific Intelligence Sec.6' : '怎么用 — 科情六处'
    document.title =
      tab === 'authors'
        ? en
          ? `Writing · ${suffix}`
          : `写一篇 · ${suffix}`
        : tab === 'help'
          ? en
            ? `Speaking · ${suffix}`
            : `说话 · ${suffix}`
          : tab === 'policies'
            ? en
              ? `Boundaries · ${suffix}`
              : `边界与处理 · ${suffix}`
            : suffix
  }, [tab, en])

  const detail =
    tab === 'authors' ? (
      <ResearchGuide lang={lang} />
    ) : tab === 'help' ? (
      <CommunityGuide lang={lang} />
    ) : tab === 'policies' ? (
      <CommunityRules lang={lang} />
    ) : null

  return (
    <div className="guide-page">
      <div>
        <PageHeader
          title={en ? 'Guide' : '指南'}
          description={
            en
              ? 'First visit? Walk the three paths once — read, write, talk. The rest of the rules can wait until you need them.'
              : '第一次来，先把读、写、聊三条路走一遍；其余规则，遇到再看。'
          }
        />

        <section className="sheet" aria-label={en ? 'Three steps to start' : '三步上手'}>
          <SectionHeading
            title={en ? 'Start with three steps' : '先走这三步'}
            description={
              en
                ? 'Reading, writing, and talking each have a shortest path. Walk them once, then decide where to begin.'
                : '读、写、聊，各有一条最短路径；先走一遍，再决定从哪篇开始。'
            }
          />
          <div className="mt-6 grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3">
            {STEPS.map(({ no, icon: Icon, to, zh, en: copyEn }, index) => {
              const copy = en ? copyEn : zh
              return (
                <Reveal key={no} index={index} data-motion="guide-step" className="flex flex-col bg-card p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-3">
                    <span className="guide-step-no text-[2.5rem] leading-none tracking-tight text-primary">{no}</span>
                    <Icon className="mt-1 h-5 w-5 text-muted-foreground" />
                  </div>
                  <h2 className="mt-4 text-[1.35rem] tracking-tight">{copy.title}</h2>
                  <p className="mt-2 flex-1 text-[14px] leading-6 text-muted-foreground sm:text-[15px] sm:leading-7">{copy.body}</p>
                  <Button variant="outline" size="sm" className="mt-5 self-start" asChild data-motion="cta-arrow">
                    <Link to={to}>
                      {copy.action}
                      <ArrowRight className="guide-step-arrow h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </Reveal>
              )
            })}
          </div>
        </section>

        <section className="sheet" aria-label={en ? 'Four boundaries before writing' : '写之前，先看四条边界'}>
          <SectionHeading
            title={en ? 'Before you write: four boundaries' : '写之前，先看四条边界'}
            description={
              en
                ? 'Fiction, privacy, reporting, and the site\'s limits — four things settled up front. Come back when a real case appears.'
                : '虚构、隐私、举报和站方边界，四件事先说清楚；遇到具体问题再回来查。'
            }
          />
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {BOUNDARIES.map(({ icon: Icon, to, zh, en: copyEn }) => {
              const copy = en ? copyEn : zh
              return (
                <div key={copy.title} className="rounded-lg border bg-muted/15 p-4 sm:p-5">
                  <h3 className="flex items-center gap-1.5 text-[15px] font-medium">
                    <Icon className="h-4 w-4 text-primary" />
                    {copy.title}
                  </h3>
                  <p className="mt-2 text-[13px] leading-6 text-muted-foreground">{copy.body}</p>
                  <Link {...parseInternalLink(to)} className="mt-3 inline-flex items-center gap-0.5 text-[12px] text-primary hover:underline">
                    {copy.link}
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              )
            })}
          </div>
        </section>

        <section className="sheet" aria-label={en ? 'Common questions' : '常见问题'}>
          <SectionHeading
            title={en ? 'Common questions' : '常见问题'}
            description={
              en
                ? 'The four questions asked most often before entering. Short answers, enough to start.'
                : '进门之前最常被问到的四件事；答案短，够用。'
            }
          />
          <div className="mt-2 divide-y">
            {FAQ.map(({ zh, en: copyEn }) => {
              const copy = en ? copyEn : zh
              return (
                <details key={copy.q} className="group py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium">
                    {copy.q}
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                  </summary>
                  <p className="mt-2 text-[13px] leading-6 text-muted-foreground">{copy.a}</p>
                </details>
              )
            })}
          </div>
        </section>

        <section className="tool flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{en ? 'Go deeper' : '再走深一点'}</span>
          <Link
            to="/guide"
            search={{ tab: 'authors' }}
            className={cn('hover:text-primary', tab === 'authors' && 'text-primary')}
          >
            {en ? 'How to write a piece' : '写一篇的流程'}
          </Link>
          <Link
            to="/guide"
            search={{ tab: 'help' }}
            className={cn('hover:text-primary', tab === 'help' && 'text-primary')}
          >
            {en ? 'How to speak' : '说话的流程'}
          </Link>
          <Link
            to="/guide"
            search={{ tab: 'policies' }}
            className={cn('hover:text-primary', tab === 'policies' && 'text-primary')}
          >
            {en ? 'Boundaries and enforcement' : '边界与处理'}
          </Link>
        </section>

        {detail ? (
          <div className="mt-12 border-t pt-6">
            <Link to="/guide" search={{ tab: 'start' }} className="mb-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary">
              {en ? '← Back to the three steps' : '← 回到三步'}
            </Link>
            {detail}
          </div>
        ) : null}
      </div>
    </div>
  )
}
