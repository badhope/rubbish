import type { PageMeta } from '@/lib/page-meta'

/**
 * 路由级标题与描述，和后端 seo.py 的 PAGE_META 保持一致。
 * 后端只在首屏注入 meta；SPA 站内跳转时由 RouteMetaSync 用这张表更新，
 * 避免无论跳到哪儿浏览器标签和读屏都停在首页标题。
 */
const HOME: PageMeta = {
  title: 'Rubbish — 公开写作与讨论社区',
  description:
    'Rubbish 是一张公开的桌面。有人拆开一个问题，有人留下一次失败，也有人把不可能写得一本正经。长文在作品，短帖在主题论坛；打开就能读，写作与发帖需要账号。这里不做学术评价，也不出具任何证明。',
  titleEn: 'Rubbish — A public writing and discussion community',
  descriptionEn: 'Rubbish is a public desk. Someone takes a question apart, someone leaves a failed attempt, someone writes the impossible with a straight face. Long reads live in Works, short posts in the Forum. Reading is open; writing and posting need an account.',
}

const STATIC_META: Record<string, PageMeta> = {
  '': HOME,
  catalog: {
    title: '作品 · 长文、怪问题与随手写',
    description: '长文、怪问题、小说与随笔。按合集慢慢读，或随手翻开一篇。',
    titleEn: 'Works · Long reads, strange questions and occasional notes',
    descriptionEn: 'Long reads, odd questions, fiction and essays. Wander through a collection, or open a piece at random.',
  },
  forum: {
    title: '讨论问答 · 写法、复盘与组队',
    description: '讨论、问答、复盘与组队，用标签区分。登录即可发帖或提问，不必攒经验。',
    titleEn: 'Discussions & Q&A · Craft, retrospectives and collaborators',
    descriptionEn: 'Discussions, questions, retrospectives and collaborators, separated by tags. Sign in to post or ask; no experience needed.',
  },
  qa: {
    title: '问答 · 把真想问的问出来',
    description: '把真想问的问出来，把真知道的答清楚。被采纳的回答排在最前，提问可以悬赏积分。',
    titleEn: 'Questions · Ask what you really want to ask',
    descriptionEn: 'Ask what you really want to ask, and answer what you really know. Accepted answers come first; questions can carry a points bounty.',
  },
  thoughts: {
    title: '想法 · 一句话、一小段',
    description: '一句话、一小段，或者三张图。短也可以认真，这里不要求你写完整。',
    titleEn: 'Thoughts · A line, a paragraph',
    descriptionEn: 'A line, a paragraph, or three pictures. Short can still be serious; you do not need a finished piece here.',
  },
  practice: {
    title: 'Rubbish 刷题 · 学术助手专项',
    description:
      'Rubbish 刷题是 Rubbish 学术助手的一项专项：32 个题库、641 道题随站预置，支持导入题库、在线练习、错题复习与自带模型 AI 出题批改。',
    titleEn: 'Rubbish Practice · Assistant specialty',
    descriptionEn:
      'Rubbish Practice is a specialty of Rubbish Academic Assistant: 32 built-in banks and 641 questions, custom imports, practice, review and bring-your-own-model AI drills.',
  },
  'toolbox/academic': {
    title: 'Rubbish 学术助手 · 对话、项目、文献与学术工具',
    description:
      'Rubbish 学术助手把对话、研究日志、项目、待办、文献库与引用格式工具收在同一张书桌里；资料只属于你的账号。',
    titleEn: 'Rubbish Academic Assistant · Chat, projects, references and tools',
    descriptionEn:
      'Rubbish Academic Assistant brings chat, research logs, projects, tasks, references and citation tools onto one desk; your records stay in your account.',
  },
  toolbox: {
    title: '工具库 · 文献、AI、办公与刷题',
    description:
      '站点自己认账的一份清单：查文献、论文与科研、AI 工具、Word 转 PDF 等办公文档、导航页、刷题、数据、课程与合法免费资源，每条都写了代价。',
    titleEn: 'Toolbox · Literature, AI, office and practice',
    descriptionEn: 'An honest list kept by this site: literature search, research and writing, AI tools, office utilities like Word to PDF, directories, practice questions, data, courses and free resources — each with its trade-offs written down.',
  },
  books: {
    title: '书库 · 在线书籍',
    description: '整本放进来，坐下来读完。不是摘要，不是书单，是能在站内翻开的在线书：首册《永乐大典 · 数字重刊》已入藏。',
    titleEn: 'Books · Read online',
    descriptionEn: 'Full books, placed here to read through. Not summaries, not reading lists — books you can open on the site. The first title, the Yongle Encyclopedia, is already on the shelf.',
  },
  mcp: {
    title: 'MCP 工具目录 · 让 AI 接上站内论文与写作',
    description:
      'Rubbish MCP 的公开工具目录：49 个学术检索、阅读、引用、写作、论坛、想法、圆桌与审稿工具，每个都带可复制的 JSON-RPC 请求与真实返回示例；其中 13 个公开只读工具可在页面上用 Token 直接试跑，接客户端前先确认调得通。',
    titleEn: 'MCP Tool Catalog · Connect AI to the paper and writing tools here',
    descriptionEn: 'The public tool catalog of Rubbish MCP: 49 tools for scholarly search, reading, citation, writing, forum, thoughts, roundtables and review, each with copyable JSON-RPC requests and real example responses. 13 public read-only tools can be tried on the page with a token.',
  },
  issues: {
    title: '合集 · 一组一组地读',
    description: '合集只把内容放在一起，便于顺着读。编号用于定位，不是等级，也不是公开先后。',
    titleEn: 'Collections · Read them one group at a time',
    descriptionEn: 'Collections only put work together so it reads in sequence. Numbers are for finding things, not ranks or order of publication.',
  },
  levels: {
    title: '成长记录 · 称号、勋章与经验',
    description: '十档称号、整面勋章墙与可兑换的装扮。它记录参与，不换权限，所有人从第一档开始。',
    titleEn: 'Growth log · Titles, medals and experience',
    descriptionEn: 'Ten title tiers, a wall of medals and cosmetic rewards. It records participation, not permissions; everyone starts at the first tier.',
  },
  about: {
    title: '关于 Rubbish',
    description: '一张公开的桌面。问题可以怪，文字可以未竟，话要说明白。不做学术评价，也不出具公开证明。',
    titleEn: 'About Rubbish',
    descriptionEn: 'A public desk. Questions can be strange, writing can be unfinished, and words should be clear. No academic judgment, no public certification.',
  },
  guide: {
    title: '指南 · 第一次来，先走一遍',
    description: '四步上手、全站地图与边界。第一次来，照着走一遍，不必着急。',
    titleEn: 'Guide · First time here? Walk through it',
    descriptionEn: 'Four steps to get started, a map of the site and its boundaries. Take your time.',
  },
  tags: {
    title: '标签与归档 · 按词、栏目与年份翻作品',
    description: '从具体的词进去，看同一件事被不同人怎么写。标签按使用次数排序，年份与栏目可交叉筛选。',
    titleEn: 'Tags & archive · Browse works by word, section and year',
    descriptionEn: 'Start from a concrete word and see how different people write about the same thing. Tags sort by use; years and sections can be combined.',
  },
  explore: {
    title: '动态 · 站内热读、正在讨论与活跃作者',
    description: '阅读、下载与收藏累加出热读；顺序跟着阅读和回应走，不由算法替这里拿主意。',
    titleEn: 'Activity · What is being read and discussed, and who is active',
    descriptionEn: 'Reads, downloads and saves add up to what is popular; order follows reading and replies, with no algorithm making the call.',
  },
  search: {
    title: '检索 · 从一句话开始',
    description: '输入主题或作者，作品、讨论、标签一起找；不必先选图书馆还是论坛。',
    titleEn: 'Search · Start with a sentence',
    descriptionEn: 'Enter a topic or an author; works, discussions and tags are searched together. No need to pick a library or a forum first.',
  },
  hot: {
    title: '热榜 · 这阵子在烧什么',
    description: '近七天被反复打开、被回帖推高的长文与讨论。分数是窗口内的相对热度，不是评价。',
    titleEn: 'Hot · What is burning this week',
    descriptionEn: 'Long reads and discussions opened and replied to repeatedly over the past seven days. Scores are relative heat within the window, not a verdict.',
  },
  accessibility: {
    title: '可访问性 · 键盘、对比与阅读',
    description: '键盘操作、读屏语义、颜色对比、字号与窄屏排版的公开说明；发现障碍可以直接反馈。',
    titleEn: 'Accessibility · Keyboard, contrast and reading',
    descriptionEn: 'Public notes on keyboard use, screen-reader semantics, colour contrast, type size and narrow screens. Report barriers directly through feedback.',
  },
  status: {
    title: '站点状态 · 当前可用性',
    description: '数据库、限流与核心接口的实时探测结果；维护时会在这里标出受影响的部分。',
    titleEn: 'Site status · Current availability',
    descriptionEn: 'Live checks for the database, rate limits and core APIs; planned maintenance will mark the affected parts here.',
  },
  more: {
    title: '全部功能 · 站内入口目录',
    description: '按用途分组列出全站入口：写、读、论坛、书单、成长与站务。一级入口在顶栏，这一页是总目录。',
    titleEn: 'All features · Site directory',
    descriptionEn: 'Every entry on the site, grouped by purpose: writing, reading, forum, books, growth and site matters. Primary entries sit in the top bar; this page is the full index.',
  },
  roundtables: {
    title: '圆桌 · 把散落的问题收成一桌',
    description: '围绕一个话题，选 5～20 个问题，开放 7～14 天。把散落的问题收成一桌，等人来答。',
    titleEn: 'Roundtables · Gather scattered questions around one table',
    descriptionEn: 'Pick 5–20 questions around one topic and open it for 7–14 days. Bring scattered questions to one table and wait for answers.',
  },
  clients: {
    title: '下载与接入 — Rubbish',
    description: 'Rubbish 的统一接入入口：Web、Windows 桌面版、Android 客户端、CLI、MCP，安装步骤、下载地址与能力边界都在这一页。',
    titleEn: 'Download & connect — Rubbish',
    descriptionEn: 'One place for every way into Rubbish: Web, Windows desktop, Android, CLI and MCP, with install steps, downloads and limits.',
  },
  privacy: {
    title: '隐私政策',
    description: '只取社区运转所需之物，不做广告追踪，也不出售数据。',
    titleEn: 'Privacy policy',
    descriptionEn: 'Only what the community needs to run; no ad tracking and no selling data.',
  },
  login: {
    title: '登录 — Rubbish',
    description: '回到你的桌面：继续写、回帖，或看看别人最近留下什么。阅读不需要账号。',
    titleEn: 'Sign in — Rubbish',
    descriptionEn: 'Back to your desk: keep writing, reply, or see what others left recently. Reading needs no account.',
  },
  register: {
    title: '注册 — Rubbish',
    description: '注册一个账号，开始写作品、发主题帖和留下回应。阅读不需要账号。',
    titleEn: 'Join — Rubbish',
    descriptionEn: 'Create an account to write works, start threads and leave replies. Reading needs no account.',
  },
  'forgot-password': {
    title: '找回密码 — Rubbish',
    description: '填注册邮箱，收一封重置密码的信；邮件里不会告诉你这个地址是否注册过。',
    titleEn: 'Reset your password — Rubbish',
    descriptionEn: 'Enter your registered email and we will send a reset link; the email will not reveal whether the address is registered.',
  },
  'reset-password': {
    title: '重设密码 — Rubbish',
    description: '设置新密码。重置链接只用一次，过期后需要重新申请。',
    titleEn: 'Set a new password — Rubbish',
    descriptionEn: 'Choose a new password. Reset links work once and must be requested again after they expire.',
  },
  'verify-email': {
    title: '验证邮箱 — Rubbish',
    description: '验证邮箱地址，完成账号的最后一步；也可以在这里重新发送验证信。',
    titleEn: 'Verify email — Rubbish',
    descriptionEn: 'Verify your email to finish setting up the account, or resend the verification email here.',
  },
  fields: {
    title: '方向 · 按学科翻作品 — Rubbish',
    description: '按学科方向翻作品：从具体的问题进去，看看同一领域的人怎么写。',
    titleEn: 'Fields · Browse works by discipline — Rubbish',
    descriptionEn: 'Browse works by discipline: start from a concrete question and see how people in the same field write.',
  },
}

// 单页组件与管理端共用同一份元信息，避免两处文案漂移或英文缺失。
export const MCP_CATALOG_META: PageMeta = STATIC_META.mcp
export const CLIENTS_PAGE_META: PageMeta = STATIC_META.clients

const PREFIX_META: Array<[string, PageMeta]> = [
  ['/collections/', STATIC_META.issues],
  [
    '/tags/',
    {
      title: '标签 · 按词翻作品 — Rubbish',
      description: '从具体的词进去，看同一件事被不同人怎么写。',
      titleEn: 'Tags · Browse works by word — Rubbish',
      descriptionEn: 'Start from a concrete word and see how different people write about the same thing.',
    },
  ],
  [
    '/fields/',
    {
      title: '方向 · 按学科翻作品 — Rubbish',
      description: '按学科方向翻作品：从具体的问题进去，看看同一领域的人怎么写。',
      titleEn: 'Fields · Browse works by discipline — Rubbish',
      descriptionEn: 'Browse works by discipline: start from a concrete question and see how people in the same field write.',
    },
  ],
]

/** 归一化 pathname 后查静态路由表；动态详情页返回 null，交给页面标题兜底。 */
export function resolveRouteMeta(pathname: string): PageMeta | null {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  if (normalized === '/') return STATIC_META['']
  const key = normalized.slice(1)
  if (Object.prototype.hasOwnProperty.call(STATIC_META, key)) {
    return STATIC_META[key]
  }
  for (const [prefix, meta] of PREFIX_META) {
    if (normalized.startsWith(prefix)) return meta
  }
  return null
}

export { HOME as HOME_PAGE_META }
