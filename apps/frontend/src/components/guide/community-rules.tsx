import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  Copyright,
  EyeOff,
  FileWarning,
  Gavel,
  HeartHandshake,
  Lock,
  MessagesSquare,
  PenLine,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { RevealSection } from '@/components/common/reveal-section'
import { Card, CardContent } from '@/components/ui/card'
import type { Lang } from '@/lib/i18n'

// 社区规则：问答讨论、作品评审、虚构边界、版权、真人隐私、处罚与申诉。
// 中文为站点原始文本；英文为逐条人工翻译，不改变中文条款的含义。
const SECTIONS = [
  {
    icon: Sparkles,
    zh: {
      title: '这是一个社区',
      body: [
        '科情六处是一个以学术与知识氛围为主的高质量内容社区：提问、回答、讨论、关注是主体；作品（研究长文、荒诞写作、自由创作）是沉淀下来的内容模块。',
        '短话去讨论问答，长文写一篇；登录即可使用，不必先攒经验。',
        '认真、可核查、讲出处；允许荒诞与失败，但不按学校、头衔或关系排队，不做学术评价，也不出具任何证明。',
      ],
    },
    en: {
      title: 'This is a community',
      body: [
        'Scientific Intelligence Sec.6 is a high-quality community with an academic and knowledge-oriented atmosphere. Questions, answers, discussion and following are the main body; works (research papers, absurd writing and free writing) are the content module that settles out of them.',
        'Short remarks go to Discussions & Q&A; long pieces go to Works. Sign in and use it — no experience needed first.',
        'Be serious, checkable and clear about sources. Absurdity and failure are welcome, but schools, titles and connections buy no rank here. We do not grade scholarship or issue certificates.',
      ],
    },
  },
  {
    icon: MessagesSquare,
    zh: {
      title: '问答与讨论',
      body: [
        '提问写清背景、已经试过什么、卡在哪里；标题尽量具体，不把整段话塞进标题。',
        '回答给理由、依据或可复核的过程；不复制粘贴、不刷屏、不用 AI 批量灌水。',
        '采纳说明理由；不贿选、不互刷赞同或采纳、不恶意点踩。批评针对内容，不针对个人。',
        '论坛分区用来承接讨论、组队、复盘、招生与站务；想问一个能被回答的问题，走问答。',
      ],
    },
    en: {
      title: 'Questions, answers and discussion',
      body: [
        'When asking, state the background, what you have tried, and where you are stuck. Keep titles concrete; do not stuff a paragraph into a title.',
        'When answering, give reasons, evidence or a process others can check. No copy-paste flooding, spam, or bulk AI-generated filler.',
        'Explain why an answer is accepted. Do not buy votes, trade upvotes or acceptances, or downvote maliciously. Critique the content, not the person.',
        'Forum sections host discussion, team-ups, retrospectives, admissions and site matters. If you have a question that can be answered, use Q&A.',
      ],
    },
  },
  {
    icon: PenLine,
    zh: {
      title: '作品与评审',
      body: [
        '作品分研究长文、荒诞写作、自由创作三种主题，共用同一个发布表单；主题决定正文骨架与流程，不是三条互不相通的投稿线路。',
        '研究长文、荒诞写作提交后进入编辑初审，并自动派给全部合格且无利益冲突的审稿人互评，通过后公开；自由创作直接公开。',
        '互评默认匿名，审稿人可自愿署名，署名只在作品刊出后公开；作者可逐条回应，编辑给出终决，但不替作者改正文，也不替作者署名。',
        '已公开作品可提交修订，按站内规则留下版本记录并消耗积分；被退回的内容按意见修改后可再交一次。',
      ],
    },
    en: {
      title: 'Works and review',
      body: [
        'Works have three themes — research paper, absurd writing and free writing — and share one publishing form. The theme decides the skeleton and process; these are not three separate submission tracks.',
        'Research papers and absurd writing enter editorial triage and are automatically assigned to every qualified, conflict-free reviewer for peer review before publishing. Free writing publishes directly.',
        'Peer review is anonymous by default; reviewers may choose to sign, with names shown only after publication. Authors may respond point by point. Editors make the final decision but do not rewrite or sign an author’s work.',
        'Published works can be revised under site rules; each revision keeps a version record and costs points. Returned pieces may be revised and submitted once more.',
      ],
    },
  },
  {
    icon: FileWarning,
    zh: {
      title: '虚构标注与内容边界',
      body: [
        '荒诞写作、讽刺写作、思想实验必须在标题区或正文开头明确标注“虚构创作 / 讽刺文学”。',
        '虚构内容不得冒充真实研究、真实调查、真实诊疗或真实实验；不得伪造数据、机构公章、审批文件或冒充真实项目。',
        '不点名真实人物、机构、学校、医院、公司；如确需引用公开事实，只做中性描述，不做人身攻击或影射。',
        '不发布违法内容、暴力煽动、仇恨言论、色情内容、未成年人不宜内容，也不提供医疗、法律、金融等专业建议。',
      ],
    },
    en: {
      title: 'Fiction labels and content boundaries',
      body: [
        'Absurdist writing, satire, and thought experiments must be explicitly labelled “fiction / satirical literature” in the title area or at the top of the body.',
        'Fictional content must not impersonate real research, investigations, diagnosis, or experiments; it must not fabricate data, institutional seals, approval documents, or real projects.',
        'Do not name real people, institutions, schools, hospitals, or companies. When a public fact must be cited, describe it neutrally; no personal attacks or insinuation.',
        'Do not post illegal content, incitement to violence, hate speech, pornography, or content unsuitable for minors; do not offer medical, legal, or financial advice.',
      ],
    },
  },
  {
    icon: Copyright,
    zh: {
      title: '版权与引用',
      body: [
        '作者保留作品著作权；发布即授予社区非独占的展示、存储、索引与备份许可，作者可随时申请删除或更正。',
        '转载、翻译、改编他人作品必须获得授权并注明来源；图片、表格、长段引用不得超过合理使用范围。',
        '引用真实资料可以，但不得把虚构出处伪装成真实出处；出处只作为写作道具时，请在文末统一注明“虚构出处”。',
        '发现抄袭、洗稿、盗图或未经授权的搬运，社区会下架内容并保留处理记录。',
      ],
    },
    en: {
      title: 'Copyright and citation',
      body: [
        'Authors retain copyright. Publishing grants the community a non-exclusive licence to display, store, index, and back up the work; authors may request removal or correction at any time.',
        'Republishing, translating, or adapting another person\'s work requires permission and attribution. Images, tables, and long quotations must stay within fair use.',
        'Real sources may be cited, but fictional sources must not be passed off as real. If a source is only a literary device, label it “fictional source” at the end.',
        'Plagiarism, rewritten plagiarism, stolen images, or unauthorised reposting will be removed, with a record kept.',
      ],
    },
  },
  {
    icon: EyeOff,
    zh: {
      title: '真人、隐私与名誉',
      body: [
        '不披露他人真实姓名、联系方式、住址、单位、病历、聊天记录或其他可识别信息。',
        '不捏造事实贬损真实人物或群体；讽刺应指向观点、现象与结构，不指向可被识别的个人。',
        '涉及真实事件时，只讨论公开信息；不鼓励人肉、围观、骚扰或跨平台围攻。',
        '收到隐私或名誉投诉后，社区可先隐藏内容再核查；作者可在站内申诉页提交一次申诉，或发邮件到 info@rubbishasci.cn。',
      ],
    },
    en: {
      title: 'Real people, privacy, and reputation',
      body: [
        'Do not disclose another person\'s real name, contact details, address, employer, medical records, chat logs, or other identifying information.',
        'Do not invent facts to demean a real person or group. Satire should aim at ideas, phenomena, and structures, not identifiable individuals.',
        'When a real event is involved, discuss public information only. Do not encourage doxxing, pile-ons, harassment, or cross-platform brigading.',
        'On a privacy or defamation complaint, the community may hide the content first and investigate afterwards. Authors may appeal once through the on-site appeals page or email info@rubbishasci.cn.',
      ],
    },
  },
  {
    icon: Gavel,
    zh: {
      title: '社区行为与处罚',
      body: [
        '尊重每一位参与者：不人身攻击、不地域歧视、不骚扰、不恶意引战；批评针对作品，不针对作者。',
        '账户不得出售、转让或冒用他人身份；用户名不得含侮辱性、冒充官方或误导性词汇。',
        '不刷屏、不批量灌水、不发布广告或引流内容；重复主题帖会被合并或移除。',
        '违规按情节分档：轻微（广告引流、灌水刷屏、跑题）移除或折叠并警告，同月再犯禁言 1～3 天；一般（人身攻击、抄袭未注明、恶意扰错）删内容并禁言 7 天；严重（隐私泄露、违法内容、批量作弊、持续骚扰）永久禁言或封禁。每次处罚写明理由与期限并进审计，到期自动解除。',
      ],
    },
    en: {
      title: 'Conduct and enforcement',
      body: [
        'Respect every participant: no personal attacks, regional discrimination, harassment, or malicious baiting. Critique the work, not the author.',
        'Accounts may not be sold, transferred, or used to impersonate others. Usernames may not contain insults, official impersonation, or misleading terms.',
        'No flooding, bulk low-value posts, advertising, or traffic bait. Duplicate threads will be merged or removed.',
        'Violations scale by severity: minor (advertising, flooding, derailing) means removal or folding plus a warning, with a 1–3 day mute for repeat offences in the same month; general (personal attacks, unattributed copying, malicious disruption) means removal plus a 7-day mute; serious (privacy leaks, illegal content, bulk cheating, sustained harassment) means a permanent mute or ban. Every sanction states a reason and term, is logged for audit, and lifts automatically on expiry.',
      ],
    },
  },
  {
    icon: ShieldAlert,
    zh: {
      title: '举报与申诉',
      body: [
        '帖子、回答、评论、作品、短想、私信与成员主页都有举报入口；举报时请选择类型并写清理由，恶意举报也会被处理。',
        '站务 24 小时内查看举报，简单举报 48 小时内处理，复杂争议通常在 7 个工作日内给出结果；版权、隐私、名誉与违法内容优先。',
        '被处理内容的作者可在 7 天内到「申诉」页提交一次申诉，由未参与原判的站务复核；申诉期间不重复发布同一内容。',
        '涉及司法机关、监管机构或平台投诉的，社区会按法律要求配合并提供必要记录。',
      ],
    },
    en: {
      title: 'Reports and appeals',
      body: [
        'Posts, answers, comments, works, thoughts, private messages and member profiles all have a report entry. Choose a type and state the reason; malicious reports are also handled.',
        'Moderators review reports within 24 hours, handle simple reports within 48 hours, and normally resolve complex disputes within seven working days. Copyright, privacy, defamation and illegal content come first.',
        'An author whose content was acted on may appeal once within seven days on the Appeals page; a moderator who took no part in the original decision reviews it. Do not repost the same content while the appeal is pending.',
        'Where judicial authorities, regulators, or platform complaints are involved, the community cooperates as required by law and provides necessary records.',
      ],
    },
  },
  {
    icon: Lock,
    zh: {
      title: '数据与隐私',
      body: [
        '社区只收集账号运行所必需的数据：邮箱、登录记录、说话与互动内容。',
        '不出售用户数据，不投放第三方跟踪广告；阅读记录仅用于进度与推荐，可在「我的收藏 → 最近阅读」逐条移除。',
        '服务器与域名位于香港；跨境访问与数据存储按实际服务区域处理。',
        '完整隐私条款以站内隐私页为准；数据删除请求可发邮件到 info@rubbishasci.cn。',
      ],
    },
    en: {
      title: 'Data and privacy',
      body: [
        'The community collects only data needed to run accounts: email, sign-in records, and posts and interactions.',
        'We do not sell user data or run third-party tracking ads. Reading records serve progress and recommendations only and can be removed item by item under “My bookmarks → Recent reading.”',
        'Servers and domains are located in Hong Kong; cross-border access and data storage follow the actual service region.',
        'The privacy page on this site is the full privacy terms. Data-deletion requests may be sent to info@rubbishasci.cn.',
      ],
    },
  },
  {
    icon: Trash2,
    zh: {
      title: '删除、更正与退出',
      body: [
        '作者可随时删除自己的作品；被删除后，站内链接失效，搜索引擎缓存由各搜索引擎自行更新。',
        '发现事实错误时优先更正；涉及侵权或隐私的内容可直接下架。',
        '账号可申请注销；注销后公开内容会去标识化，法律要求保留的记录除外。',
      ],
    },
    en: {
      title: 'Deletion, correction, and leaving',
      body: [
        'Authors may delete their works at any time. After deletion, site links stop working; search-engine caches update on each engine\'s own schedule.',
        'Correct factual errors first; infringing or private content may be removed immediately.',
        'Accounts may be closed. After closure, public content is de-identified except records the law requires us to keep.',
      ],
    },
  },
  {
    icon: HeartHandshake,
    zh: {
      title: '不承诺什么',
      body: [
        '本站是内容社区，不做学术评价，也不出具职称、学分、学历或公开证明。',
        '不承诺任何机构认证、职称认定、学分、奖项或官方背书；站内记录不能替代正式学历或执业证明。',
        '不承诺内容永久在线；社区会做备份，但不对第三方存档、搜索引擎快照或转载负责。',
        '不承诺“零风险”：所有内容由作者与社区共同维护，最终以适用法律与社区规则为准。',
      ],
    },
    en: {
      title: 'What we do not promise',
      body: [
        'This is a content community. It does not perform academic evaluation or issue titles, credits, degrees, or public certificates.',
        'It does not promise institutional accreditation, title recognition, credits, awards, or official endorsement. Site records cannot replace formal degrees or professional licences.',
        'It does not promise content will stay online forever. The community keeps backups but is not responsible for third-party archives, search-engine snapshots, or reposts.',
        'It does not promise “zero risk.” Authors and the community maintain all content together; applicable law and community rules govern in the end.',
      ],
    },
  },
]

export function CommunityRules({ lang }: { lang: Lang }) {
  const en = lang === 'en'
  return (
    <div className="mx-auto max-w-4xl">
      <Link
        to="/forum"
        className="mb-4 inline-flex items-center text-sm text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="mr-1 h-4 w-4" />
        {en ? 'Back to the Forum' : '返回讨论问答'}
      </Link>

      <PageHeader
        headingLevel={2}
        title={en ? 'Boundaries and enforcement' : '边界与处理'}
        description={en ? 'What may be written, what may not, and how problems are handled — all here.' : '什么能写，什么不能写，出了事怎么处理，都写在这里。'}
      />

      <p className="-mt-3 mb-5 text-xs text-muted-foreground">
        {en ? 'Updated 2026-12-25 · aligns with Writing and Publishing Rules 2.2' : '更新于 2026-12-25 · 对应《写作与发布规范》2.2'}
      </p>

      <div className="space-y-6">
        {SECTIONS.map(({ icon: Icon, zh, en: copyEn }) => {
          const copy = en ? copyEn : zh
          return (
            <RevealSection key={copy.title}>
              <Card>
                <CardContent className="p-5">
                  <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                    <Icon className="h-5 w-5 text-primary" />
                    {copy.title}
                  </h2>
                  <ul className="mt-2.5 space-y-2">
                    {copy.body.map((para) => (
                      <li key={para} className="flex gap-2.5 text-sm leading-relaxed text-muted-foreground">
                        <span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-primary/50" />
                        {para}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </RevealSection>
          )
        })}

        <RevealSection as="p" className="border-t pt-6 text-xs leading-relaxed text-muted-foreground">
          {en
            ? 'Convention updates are dated on this page and in site announcements; after a revision, authors reconfirm the current Writing and Publishing Rules. Full privacy terms: '
            : '规则与规范更新会在本页与站内公告注明日期；改版后作者需重新确认当版《写作与发布规范》。完整隐私条款见'}
          <Link to="/privacy" className="mx-1 text-primary underline underline-offset-2 hover:underline">
            {en ? 'Privacy policy' : '隐私政策'}
          </Link>
          {en ? '.' : '。'}
        </RevealSection>
      </div>
    </div>
  )
}