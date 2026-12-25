import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  FileText,
  PenLine,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { RevealSection } from '@/components/common/reveal-section'
import { Button } from '@/components/ui/button'
import type { Lang } from '@/lib/i18n'

const THEMES = [
  {
    icon: FileText,
    template: 'research' as const,
    zh: {
      title: '研究长文',
      body: '论文、研究报告、方法复盘、现场观察。把真问题写实：材料能对上，论证走完，结论收在证据能到的地方。',
      hint: '提交后进入编辑初审，自动派给合格审稿人互评；按研究骨架排版',
    },
    en: {
      title: 'Research paper',
      body: 'Papers, research reports, method reviews and field observation. Take a real question seriously: sources must check out, the argument must finish, and the conclusion stops where the evidence stops.',
      hint: 'Enters editorial triage and is automatically assigned to qualified reviewers; uses the research skeleton.',
    },
  },
  {
    icon: Sparkles,
    template: 'absurd' as const,
    zh: {
      title: '荒诞写作',
      body: '用正经文章格式论证一个荒诞命题、写反讽或思想实验。命题可以离谱，设定与推理必须自洽，虚构要明确标注。',
      hint: '提交后进入编辑初审与互评；格式与研究长文一致，开头注明“虚构创作”',
    },
    en: {
      title: 'Absurd writing',
      body: 'Argue an absurd proposition, write satire or run a thought experiment in a straight-faced article format. The premise may be wild, but the rules and reasoning must hold, and fiction must be labelled.',
      hint: 'Enters editorial triage and peer review; same format as a research paper, marked “fiction” up front.',
    },
  },
  {
    icon: PenLine,
    template: 'free' as const,
    zh: {
      title: '自由创作',
      body: '小说、散文、评论、科普、教程、指南、吐槽与实验性写作。不套研究骨架，按自己的结构把话说明白。',
      hint: '直接公开；不要求摘要、关键词或参考文献',
    },
    en: {
      title: 'Free writing',
      body: 'Fiction, essays, criticism, explainers, tutorials, guides, rants and experimental writing. No research skeleton required; give it whatever structure makes the piece clear.',
      hint: 'Publishes directly; no abstract, keywords or reference list required.',
    },
  },
]

const SKELETONS = [
  {
    zh: [
      '研究长文骨架',
      '摘要 → 关键词 → 1 引言 → 2 材料与方法 → 3 结果 → 4 讨论 → 5 结论与边界 → 参考文献',
    ],
    en: [
      'Research paper skeleton',
      'Abstract → Keywords → 1 Introduction → 2 Materials and methods → 3 Results → 4 Discussion → 5 Conclusion and limits → References',
    ],
  },
  {
    zh: [
      '荒诞写作骨架',
      '虚构创作声明 → 摘要 → 关键词 → 1 设定与规则 → 2 论证 → 3 反例与边界 → 4 结论 → 参考文献',
    ],
    en: [
      'Absurd writing skeleton',
      'Fiction notice → Abstract → Keywords → 1 Premise and rules → 2 Argument → 3 Counterexamples and limits → 4 Conclusion → References',
    ],
  },
  {
    zh: [
      '自由创作骨架',
      '开头一句 → 正文 → 结语（参考与说明按需添加，不必硬凑章节）',
    ],
    en: [
      'Free writing skeleton',
      'Opening line → Body → Closing (add notes or sources only if needed; no forced sections)',
    ],
  },
]

const CHECKS = [
  {
    zh: ['标题要说人话', '用一句具体的话说明你要讲的事，不用“论”“浅析”这类官腔开头。'],
    en: ['The title should speak plainly', 'Use one concrete sentence for what you are writing about. Do not open with bureaucratic filler such as “On” or “A Brief Analysis of.”'],
  },
  {
    zh: ['虚构要标出来', '荒诞写作、讽刺写作、思想实验，在标题区或正文开头写明“虚构创作”。'],
    en: ['Mark fiction', 'Absurdist writing, satire and thought experiments must be marked “fiction” in the title area or at the top of the body.'],
  },
  {
    zh: ['材料能对上', '引用的资料、数据、图片给得出处；无法核查的材料，说明它只是设定。'],
    en: ['Sources must add up', 'Cite sources for quoted material, data and images. If material cannot be verified, say it is only a premise.'],
  },
  {
    zh: ['引用不能伪造', '真实资料给真实出处；自己编的参考资料，逐条标注“虚构出处”。'],
    en: ['Never fake a citation', 'Give real sources for real material. Label invented references “fictional source,” entry by entry.'],
  },
  {
    zh: ['不碰真人隐私', '不点名真实个人、单位、病历、聊天记录；讽刺指向现象，不指向可识别的人。'],
    en: ['Leave real people out of it', 'Do not name real individuals, employers, medical records or chat logs. Aim satire at phenomena, not identifiable people.'],
  },
  {
    zh: ['用了 AI 就说明', '不禁止 AI 辅助，但要写明工具与用途，并对发出的每个字负责；引用与数据必须核实。'],
    en: ['Disclose AI help', 'AI assistance is allowed, but state the tool and its use, and stand behind every word you publish. Verify all citations and data.'],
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
            ? 'Choose a theme, start from a skeleton, then write what you can stand behind.'
            : '先选主题，再套骨架。写你能负责的那部分；写不完，也可以先放一段上来。'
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
            <BookOpen className="h-5 w-5 text-primary" />
            {en ? 'Pick a theme' : '先选一种主题'}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {en
              ? 'All three are works in the same publishing form. Theme decides the skeleton and whether it goes to editorial review; it is not a separate submission track.'
              : '三种主题共用同一个发布表单。主题只决定正文骨架和是否进入编辑评审，不是三条互不相通的投稿线路。'}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {THEMES.map(({ icon: Icon, template, zh, en: copyEn }) => {
              const copy = en ? copyEn : zh
              return (
                <div key={copy.title} className="flex flex-col border-t pt-4">
                  <Icon className="h-5 w-5 text-primary" />
                  <p className="mt-2 font-medium">{copy.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{copy.body}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{copy.hint}</p>
                  <Button variant="outline" size="sm" className="mt-4 self-start" asChild>
                    <Link to="/write" search={{ template }}>
                      {en ? 'Use this template' : '用这个模板开始'}
                      <ArrowRight className="ml-1 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              )
            })}
          </div>
        </RevealSection>

        <RevealSection>
          <h2 className="text-xl font-medium">{en ? 'Three skeletons you can fill in' : '三种骨架，照着填也行'}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {en
              ? 'Clicking “Use this template” puts the skeleton into the editor. Delete or rename sections as the piece requires; the structure is a tool, not a gate.'
              : '点「用这个模板开始」会把骨架填进编辑器。按内容需要删改章节；结构是工具，不是门槛。'}
          </p>
          <div className="mt-4 divide-y border-y">
            {SKELETONS.map(({ zh, en: copyEn }) => {
              const [title, body] = en ? copyEn : zh
              return (
                <div key={title} className="grid gap-1 py-3.5 sm:grid-cols-[8rem_1fr] sm:gap-4">
                  <p className="text-sm font-medium">{title}</p>
                  <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              )
            })}
          </div>
        </RevealSection>

        <RevealSection>
          <h2 className="flex items-center gap-2 text-xl font-medium">
            <ShieldCheck className="h-5 w-5 text-primary" />
            {en ? 'Before you publish, check six things' : '放上来前，检查这六件事'}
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
            {en ? 'For the full copyright, privacy and enforcement rules, see ' : '更完整的版权、隐私与处理规则见 '}
            <Link to="/guide" search={{ tab: 'policies' }} className="mx-1 text-primary underline underline-offset-2 hover:underline">
              {en ? 'Boundaries and enforcement' : '边界与处理'}
            </Link>
            {en ? '. For short questions and replies, go to ' : '；只想问一句，去 '}
            <Link to="/forum" search={{ compose: 1 }} className="mx-1 text-primary underline underline-offset-2 hover:underline">
              {en ? 'Discussions & Q&A' : '讨论问答'}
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