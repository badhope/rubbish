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
}

const STATIC_META: Record<string, PageMeta> = {
  '': HOME,
  catalog: {
    title: '作品 · 长文、怪问题与随手写',
    description: '长文、怪问题、小说与随笔。按合集慢慢读，或随手翻开一篇。',
  },
  forum: {
    title: '主题论坛 · 写法、复盘与组队',
    description: '写法、复盘、组队，以及写作之外的生活。登录即可发帖，不必攒经验。',
  },
  qa: {
    title: '问答 · 把真想问的问出来',
    description: '把真想问的问出来，把真知道的答清楚。被采纳的回答排在最前，提问可以悬赏积分。',
  },
  thoughts: {
    title: '想法 · 一句话、一小段',
    description: '一句话、一小段，或者三张图。短也可以认真，这里不要求你写完整。',
  },
  toolbox: {
    title: '工具库 · 文献、AI、办公与刷题',
    description:
      '站点自己认账的一份清单：查文献、论文与科研、AI 工具、Word 转 PDF 等办公文档、导航页、刷题、数据、课程与合法免费资源，每条都写了代价。',
  },
  books: {
    title: '书库 · 在线书籍',
    description: '整本放进来，坐下来读完。不是摘要，不是书单，是能在站内翻开的在线书：首册《永乐大典 · 数字重刊》已入藏。',
  },
  mcp: {
    title: 'MCP 工具目录 · 让 AI 接上站内论文与写作',
    description:
      'Rubbish MCP 的公开工具目录：49 个学术检索、阅读、引用、写作、论坛、想法、圆桌与审稿工具，每个都带可复制的 JSON-RPC 请求与真实返回示例；其中 13 个公开只读工具可在页面上用 Token 直接试跑，接客户端前先确认调得通。',
  },
  issues: {
    title: '合集 · 一组一组地读',
    description: '合集只把内容放在一起，便于顺着读。编号用于定位，不是等级，也不是公开先后。',
  },
  levels: {
    title: '成长记录 · 称号、勋章与经验',
    description: '十档称号、整面勋章墙与可兑换的装扮。它记录参与，不换权限，所有人从第一档开始。',
  },
  about: {
    title: '关于 Rubbish',
    description: '一张公开的桌面。问题可以怪，文字可以未竟，话要说明白。不做学术评价，也不出具公开证明。',
  },
  guide: {
    title: '指南 · 第一次来，先走一遍',
    description: '四步上手、全站地图与边界。第一次来，照着走一遍，不必着急。',
  },
  tags: {
    title: '标签与归档 · 按词、栏目与年份翻作品',
    description: '从具体的词进去，看同一件事被不同人怎么写。标签按使用次数排序，年份与栏目可交叉筛选。',
  },
  explore: {
    title: '动态 · 站内热读、正在讨论与活跃作者',
    description: '阅读、下载与收藏累加出热读；顺序跟着阅读和回应走，不由算法替这里拿主意。',
  },
  search: {
    title: '检索 · 从一句话开始',
    description: '输入主题或作者，作品、讨论、标签一起找；不必先选图书馆还是论坛。',
  },
  hot: {
    title: '热榜 · 这阵子在烧什么',
    description: '近七天被反复打开、被回帖推高的长文与讨论。分数是窗口内的相对热度，不是评价。',
  },
  accessibility: {
    title: '可访问性 · 键盘、对比与阅读',
    description: '键盘操作、读屏语义、颜色对比、字号与窄屏排版的公开说明；发现障碍可以直接反馈。',
  },
  status: {
    title: '站点状态 · 当前可用性',
    description: '数据库、限流与核心接口的实时探测结果；维护时会在这里标出受影响的部分。',
  },
  more: {
    title: '全部功能 · 站内入口目录',
    description: '按用途分组列出全站入口：写、读、论坛、书单、成长与站务。一级入口在顶栏，这一页是总目录。',
  },
  roundtables: {
    title: '圆桌 · 把散落的问题收成一桌',
    description: '围绕一个话题，选 5～20 个问题，开放 7～14 天。把散落的问题收成一桌，等人来答。',
  },
  clients: {
    title: '下载与接入 — Rubbish',
    description: 'Rubbish 的统一接入入口：Web、Windows 桌面版、Android 客户端、CLI、MCP，安装步骤、下载地址与能力边界都在这一页。',
  },
  privacy: {
    title: '隐私政策',
    description: '只取社区运转所需之物，不做广告追踪，也不出售数据。',
  },
  login: {
    title: '登录 — Rubbish',
    description: '回到你的桌面：继续写、回帖，或看看别人最近留下什么。阅读不需要账号。',
  },
  register: {
    title: '注册 — Rubbish',
    description: '注册一个账号，开始写作品、发主题帖和留下回应。阅读不需要账号。',
  },
  'forgot-password': {
    title: '找回密码 — Rubbish',
    description: '填注册邮箱，收一封重置密码的信；邮件里不会告诉你这个地址是否注册过。',
  },
  'reset-password': {
    title: '重设密码 — Rubbish',
    description: '设置新密码。重置链接只用一次，过期后需要重新申请。',
  },
  'verify-email': {
    title: '验证邮箱 — Rubbish',
    description: '验证邮箱地址，完成账号的最后一步；也可以在这里重新发送验证信。',
  },
  fields: {
    title: '方向 · 按学科翻作品 — Rubbish',
    description: '按学科方向翻作品：从具体的问题进去，看看同一领域的人怎么写。',
  },
}

const PREFIX_META: Array<[string, PageMeta]> = [
  ['/collections/', STATIC_META.issues],
  [
    '/tags/',
    {
      title: '标签 · 按词翻作品 — Rubbish',
      description: '从具体的词进去，看同一件事被不同人怎么写。',
    },
  ],
  [
    '/fields/',
    {
      title: '方向 · 按学科翻作品 — Rubbish',
      description: '按学科方向翻作品：从具体的问题进去，看看同一领域的人怎么写。',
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
