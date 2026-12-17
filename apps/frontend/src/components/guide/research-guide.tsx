import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  MessageSquare,
  PenLine,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { RevealSection } from '@/components/common/reveal-section'
import { Button } from '@/components/ui/button'
import type { Lang } from '@/lib/i18n'

const ENTRY_POINTS = [
  {
    icon: MessageSquare,
    zh: {
      title: '选题与计划',
      body: '一个想讲清的问题、为什么值得写、打算怎么写、可能需要谁来补充。先列提纲，再动笔。',
      hint: '适合：找同伴、征求意见、把题目先立住',
    },
    en: {
      title: 'Topic and plan',
      body: 'A question you want to make clear, why it matters, how you plan to write it, and who might fill the gaps. Outline first, then write.',
      hint: 'Good for: finding collaborators, testing the question, fixing the premise.',
    },
  },
  {
    icon: FileText,
    zh: {
      title: '过程与现场记录',
      body: '做了什么、用了什么材料、过程卡在哪里、观察到了什么。阶段记录也能单独成文。',
      hint: '适合：写作日志、现场笔记、进度汇报',
    },
    en: {
      title: 'Process and field notes',
      body: 'What you did, what material you used, where the process stalled, what you observed. A stage note can stand as its own piece.',
      hint: 'Good for: writing logs, field notes, progress reports.',
    },
  },
  {
    icon: PenLine,
    zh: {
      title: '失败与复盘',
      body: '原计划是什么、实际发生了什么、偏差在哪、下一步怎么改。失败也是结果。',
      hint: '适合：踩坑、方法反思、没做成的尝试',
    },
    en: {
      title: 'Failure and retrospective',
      body: 'What you planned, what actually happened, where it diverged, what changes next. Failure is also a result.',
      hint: 'Good for: pitfalls, method reviews, attempts that did not land.',
    },
  },
]

const METHOD_POINTS = [
  {
    zh: ['问题压成一句话', '先写清楚“我想讲明白什么”。问题越具体，别人越能接得住。'],
    en: ['Compress the question into one sentence', 'First say what you want to make clear. The more specific the question, the easier it is for others to answer.'],
  },
  {
    zh: ['设定要能站住', '荒诞写作也要有清楚的设定：在什么条件下，这个结论才成立。'],
    en: ['Make the premise hold', 'Absurd writing still needs clear rules: under what conditions does this conclusion hold?'],
  },
  {
    zh: ['过程可以追踪', '材料、步骤、失败点尽量写出来；不需要漂亮，但要对得上。'],
    en: ['Keep the process traceable', 'Write down materials, steps, and failure points where you can. It need not look polished, but it must add up.'],
  },
  {
    zh: ['结论可以荒诞，引用不能伪造', '真实资料给得出处；自己编的参考资料，标注“虚构参考资料”。'],
    en: ['The conclusion may be absurd; citations may not be invented', 'Real sources get a citation. If you invent reference material, label it “fictional reference.”'],
  },
]

const CHECKS = [
  {
    zh: ['标题要说人话', '用一句人话说明你要讲的事，不用“论”“浅析”这类官腔开头。'],
    en: ['The title should speak plainly', 'Use one plain sentence for what you are discussing. Do not open with bureaucratic filler such as “On” or “A Brief Analysis of.”'],
  },
  {
    zh: ['虚构要标出来', '荒诞写作、讽刺写作、思想实验，在标题区或正文开头写明“虚构创作”。'],
    en: ['Mark fiction', 'Absurdist writing, satire, and thought experiments must be marked “fiction” in the title area or at the top of the body.'],
  },
  {
    zh: ['材料能对上', '引用的资料、数据、图片给得出处；无法核查的材料，说明它只是设定。'],
    en: ['Sources must add up', 'Cite sources for quoted material, data, and images. If material cannot be verified, say it is only a premise.'],
  },
  {
    zh: ['不碰真人隐私', '不点名真实个人、单位、病历、聊天记录；讽刺指向现象，不指向可识别的人。'],
    en: ['Do not touch real people\'s privacy', 'Do not name real individuals, employers, medical records, or chat logs. Satire should aim at phenomena, not identifiable people.'],
  },
]

export function ResearchGuide({ lang }: { lang: Lang }) {
  const en = lang === 'en'
  return (
    <div className="mx-auto max-w-4xl">
      <Link
        to="/catalog"
        className="mb-4 inline-flex items-center text-sm text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="mr-1 h-4 w-4" />
        {en ? 'Back to Works' : '返回作品库'}
      </Link>

      <PageHeader
        headingLevel={2}
        title={en ? 'Write a piece' : '写一篇'}
        description={
          en
            ? 'Start with a question; you do not need an answer first. Say plainly what you want to explain — and if you cannot finish, publish a fragment.'
            : '从一个问题开始，不必先有答案。写清楚你想讲什么；写不完，也可以先放一段上来。'
        }
        actions={
          <Button asChild>
            <Link to="/write">
              {en ? 'Start writing' : '开始写'}
              <ArrowRight className="ml-1 h-4 w-4" />
            </Link>
          </Button>
        }
      />

      <div className="space-y-10">
        <RevealSection>
          <h2 className="flex items-center gap-2 text-xl font-medium">
            <Sparkles className="h-5 w-5 text-primary" />
            {en ? 'Pick an entry point' : '先选一个入口'}
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {ENTRY_POINTS.map(({ icon: Icon, zh, en: copyEn }) => {
              const copy = en ? copyEn : zh
              return (
                <div key={copy.title} className="border-t pt-4">
                  <Icon className="h-5 w-5 text-primary" />
                  <p className="mt-2 font-medium">{copy.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{copy.body}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{copy.hint}</p>
                </div>
              )
            })}
          </div>
        </RevealSection>

        <RevealSection>
          <h2 className="text-xl font-medium">{en ? 'Absurd writing, done properly' : '荒诞写作，怎么做得像样'}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {METHOD_POINTS.map(({ zh, en: copyEn }) => {
              const [title, body] = en ? copyEn : zh
              return (
                <div key={title} className="border-t pt-3">
                  <p className="text-sm font-medium">{title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              )
            })}
          </div>
        </RevealSection>

        <RevealSection>
          <h2 className="flex items-center gap-2 text-xl font-medium">
            <ShieldCheck className="h-5 w-5 text-primary" />
            {en ? 'Before you publish, check four things' : '放上来前，检查这四件事'}
          </h2>
          <div className="mt-4 divide-y border-y">
            {CHECKS.map(({ zh, en: copyEn }, index) => {
              const [title, body] = en ? copyEn : zh
              return (
                <div key={title} className="flex gap-4 py-3.5">
                  <span className="font-mono text-xs text-muted-foreground">0{index + 1}</span>
                  <div>
                    <p className="text-sm font-medium">{title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
                  </div>
                </div>
              )
            })}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            {en ? 'For the fuller copyright, privacy, and enforcement rules, see ' : '更完整的版权、隐私与处理规则见 '}
            <Link to="/guide" search={{ tab: 'policies' }} className="mx-1 text-primary underline underline-offset-2 hover:underline">
              {en ? 'Boundaries and enforcement' : '边界与处理'}
            </Link>
            {en ? '.' : '。'}
          </p>
        </RevealSection>

        <RevealSection className="border-t pt-6">
          <p className="text-xl">{en ? 'When you cannot push further, write a short piece first.' : '做不动的时候，先写一篇短文。'}</p>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {en
              ? 'The community does not require finishing in one go. A question, a process note, a failure — publish one part first. If someone picks it up, keep writing.'
              : '社区不要求一次写完。一个问题、一段过程、一次失败，都可以先放上来；有人接，再继续写。'}
          </p>
        </RevealSection>
      </div>
    </div>
  )
}
