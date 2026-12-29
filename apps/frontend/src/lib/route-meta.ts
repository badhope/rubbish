import type { PageMeta } from '@/lib/page-meta'

/**
 * 路由级标题与描述，和后端 seo.py 的 PAGE_META 保持一致。
 * 后端只在首屏注入 meta；SPA 站内跳转时由 RouteMetaSync 用这张表更新，
 * 避免无论跳到哪儿浏览器标签和读屏都停在首页标题。
 */
const HOME: PageMeta = {
  title: '科情六处 — 开放科学传播与探索平台',
  description: '科情六处是一个面向人工智能时代的开放科学传播与探索平台：科学前沿、未来展望、开放平台、荒诞科学、质疑交锋和 AI 实验室。',
  titleEn: 'Scientific Intelligence Sec.6 — An open platform for exploring science',
  descriptionEn: 'Scientific Intelligence Sec.6 is an open platform for sharing and exploring science in the age of AI: Advances, Perspectives, Open, Rubbish, Inquiry and AI Lab.',
}

const STATIC_META: Record<string, PageMeta> = {
  '': HOME,
  advances: { title: '科学前沿 — 科情六处', description: '研究前沿、论文解读，和谁都能读懂的科学报道。', titleEn: 'Advances — Scientific Intelligence Sec.6', descriptionEn: 'Research frontiers, papers explained and accessible science reporting.' },
  perspectives: { title: '未来展望 — 科情六处', description: '关于科学往哪里去的长文与分析。', titleEn: 'Perspectives — Scientific Intelligence Sec.6', descriptionEn: 'Forward-looking essays and analysis.' },
  open: { title: '开放平台 — 科情六处', description: '提问、回答、交换经验、找人一起做。', titleEn: 'Open — Scientific Intelligence Sec.6', descriptionEn: 'Discuss, ask, compare notes and find collaborators.' },
  rubbish: { title: '荒诞科学 Rubbish — 科情六处', description: '于荒诞处，见同路人。荒诞研究的档案与新作。', titleEn: 'Rubbish — Scientific Intelligence Sec.6', descriptionEn: 'The archive of absurd research, and what is new in it.' },
  inquiry: { title: '质疑交锋 — 科情六处', description: '论文、针对它的质疑，以及可以自己核对的证据。', titleEn: 'Inquiry — Scientific Intelligence Sec.6', descriptionEn: 'A published paper, a concern about it, and evidence you can check.' },
  'ai-lab': { title: 'AI 实验室 — 科情六处', description: '奶龙的助手：论文、日志、待办与文献。', titleEn: 'AI Lab — Scientific Intelligence Sec.6', descriptionEn: 'Nailong’s Assistant for papers, notes, tasks and references.' },
  guidelines: { title: '平台指南 — 科情六处', description: '保持好奇，保持质疑，保持责任。七条规则和六个栏目的发布要求。', titleEn: 'Platform guidelines — Scientific Intelligence Sec.6', descriptionEn: 'Stay curious. Stay critical. Stay responsible.' },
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
  thoughts: {
    title: '想法 · 一句话、一小段',
    description: '一句话、一小段，或者三张图。短也可以认真，这里不要求你写完整。',
    titleEn: 'Thoughts · A line, a paragraph',
    descriptionEn: 'A line, a paragraph, or three pictures. Short can still be serious; you do not need a finished piece here.',
  },
  practice: {
    title: 'Rubbish 刷题 · 助手专项',
    description:
      'Rubbish 刷题是奶龙的助手的一项专项：32 个题库、641 道题随站预置，支持导入题库、在线练习、错题复习与自带模型 AI 出题批改。',
    titleEn: 'Rubbish Practice · Assistant specialty',
    descriptionEn:
      'Rubbish Practice is a specialty of Nailong’s Assistant: 32 built-in banks and 641 questions, custom imports, practice, review and bring-your-own-model AI drills.',
  },
  'toolbox/academic': {
    title: '奶龙的助手 · 对话、项目、文献与学术工具',
    description:
      '奶龙的助手把对话、研究日志、项目、待办、文献库与引用格式工具收在同一张书桌里；资料只属于你的账号。',
    titleEn: 'Nailong’s Assistant · Chat, projects, references and tools',
    descriptionEn:
      'Nailong’s Assistant brings chat, research logs, projects, tasks, references and citation tools onto one desk; your records stay in your account.',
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
  issues: {
    title: '合集 · 一组一组地读',
    description: '合集只把内容放在一起，便于顺着读。编号用于定位，不是等级，也不是公开先后。',
    titleEn: 'Collections · Read them one group at a time',
    descriptionEn: 'Collections only put work together so it reads in sequence. Numbers are for finding things, not ranks or order of publication.',
  },
  about: {
    title: '关于我们 — 科情六处',
    description: '当科学研究的方式发生改变，科学传播是否也应该拥有新的可能？科情六处由此而生。',
    titleEn: 'About us — Scientific Intelligence Sec.6',
    descriptionEn: 'As the way we do science changes, how else could we share it? That question led us to create Scientific Intelligence Sec.6.',
  },
  guide: {
    title: '指南 · 第一次来，先走一遍',
    description: '三步上手、怎么写与边界。第一次来，照着走一遍，不必着急。',
    titleEn: 'Guide · First time here? Walk through it',
    descriptionEn: 'Three steps to get started, how to write, and the boundaries. Take your time.',
  },
  tags: {
    title: '标签、方向与归档 · 按词、学科与年份翻作品',
    description: '从具体的词或学科方向进去，看同一件事被不同人怎么写。标签按使用次数排序，方向星丛与年份归档可以交叉浏览。',
    titleEn: 'Tags, fields & archive · Browse works by word, discipline and year',
    descriptionEn: 'Start from a concrete word or discipline and see how different people write about the same thing. Tags sort by use; the field atlas and year archive can be browsed together.',
  },
  atlas: {
    title: '主题图谱 · 六部、方向、标签与作品的关联',
    description: '把六部档案馆、学科方向、标签与作品铺成一张可拖动、可搜索的关系图，点节点直接进入作品、方向或部门。',
    titleEn: 'Knowledge atlas · Departments, fields, tags and works connected',
    descriptionEn: 'A pan-and-zoom, searchable map of the six archives, fields, tags and works; click a node to read the work or open its field and department.',
  },
  explore: {
    title: '动态 · 热读、热榜、讨论与活跃作者',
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
  clients: {
    title: '下载与接入 — 科情六处',
    description: '科情六处的统一接入入口：Web、Windows 桌面版、Android 客户端、CLI 与 MCP 工具目录，下载地址、接入步骤与能力边界都在这一页。',
    titleEn: 'Download & connect — Scientific Intelligence Sec.6',
    descriptionEn: 'One place for every way into Scientific Intelligence Sec.6: Web, Windows desktop, Android, CLI and the MCP catalogue, with downloads, setup steps and limits.',
  },
  privacy: {
    title: '隐私政策',
    description: '只取社区运转所需之物，不做广告追踪，也不出售数据。',
    titleEn: 'Privacy policy',
    descriptionEn: 'Only what the community needs to run; no ad tracking and no selling data.',
  },
  login: {
    title: '登录 — 科情六处',
    description: '回到你的桌面：继续写、回帖，或看看别人最近留下什么。阅读不需要账号。',
    titleEn: 'Sign in — Scientific Intelligence Sec.6',
    descriptionEn: 'Back to your desk: keep writing, reply, or see what others left recently. Reading needs no account.',
  },
  register: {
    title: '注册 — 科情六处',
    description: '注册一个账号，开始写作品、发主题帖和留下回应。阅读不需要账号。',
    titleEn: 'Join — Scientific Intelligence Sec.6',
    descriptionEn: 'Create an account to write works, start threads and leave replies. Reading needs no account.',
  },
  'forgot-password': {
    title: '找回密码 — 科情六处',
    description: '填注册邮箱，收一封重置密码的信；邮件里不会告诉你这个地址是否注册过。',
    titleEn: 'Reset your password — Scientific Intelligence Sec.6',
    descriptionEn: 'Enter your registered email and we will send a reset link; the email will not reveal whether the address is registered.',
  },
  'reset-password': {
    title: '重设密码 — 科情六处',
    description: '设置新密码。重置链接只用一次，过期后需要重新申请。',
    titleEn: 'Set a new password — Scientific Intelligence Sec.6',
    descriptionEn: 'Choose a new password. Reset links work once and must be requested again after they expire.',
  },
  'verify-email': {
    title: '验证邮箱 — 科情六处',
    description: '验证邮箱地址，完成账号的最后一步；也可以在这里重新发送验证信。',
    titleEn: 'Verify email — Scientific Intelligence Sec.6',
    descriptionEn: 'Verify your email to finish setting up the account, or resend the verification email here.',
  },
}

// 单页组件与管理端共用同一份元信息，避免两处文案漂移或英文缺失。
export const CLIENTS_PAGE_META: PageMeta = STATIC_META.clients

const PREFIX_META: Array<[string, PageMeta]> = [
  ['/collections/', STATIC_META.issues],
  [
    '/tags/',
    {
      title: '标签 · 按词翻作品 — 科情六处',
      description: '从具体的词进去，看同一件事被不同人怎么写。',
      titleEn: 'Tags · Browse works by word — Scientific Intelligence Sec.6',
      descriptionEn: 'Start from a concrete word and see how different people write about the same thing.',
    },
  ],
  [
    '/fields/',
    {
      title: '方向 · 按学科翻作品 — 科情六处',
      description: '按学科方向翻作品：从具体的问题进去，看看同一领域的人怎么写。',
      titleEn: 'Fields · Browse works by discipline — Scientific Intelligence Sec.6',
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
