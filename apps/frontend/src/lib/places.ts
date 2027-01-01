import type { Hue } from '@/sec6/sections'
import { CHIEF_EDITOR_ROLES, EDITOR_ROLES } from '@/lib/editor-roles'

/**
 * One map of the site. Every page belongs to one place: the six sections are places with a colour of their own,
 * and the rest (archives, books, tools, account, studio, admin) stay in ink. The phone menu, the place row on each
 * title area and the section fronts are drawn from this one list, so a page cannot be in one map and missing
 * from another.
 *
 * Visibility here only decides what is shown. The route guards and the backend still decide access.
 */

export interface Viewer {
  isAuthenticated: boolean
  isAdmin: boolean
  roles: string[]
}

export interface PlacePage {
  to: string
  search?: Record<string, string>
  zh: string
  en: string
  /** One line on what you do there. */
  hint?: string
  enHint?: string
  show?: (viewer: Viewer) => boolean
  /** Extra paths that count as this page (detail pages). */
  also?: string[]
}

export type PlaceKey =
  | 'home' | 'advances' | 'perspectives' | 'community' | 'rubbish' | 'inquiry' | 'ailab'
  | 'works' | 'books' | 'tools' | 'me' | 'studio' | 'admin' | 'site'

export interface Place {
  key: PlaceKey
  /** Set for the six sections: the colour their pages are printed in. */
  hue?: Hue
  zh: string
  en: string
  to: string
  pages: PlacePage[]
  /** Path prefixes owned by this place, longest wins. */
  owns: string[]
  show?: (viewer: Viewer) => boolean
}

const signedIn = (v: Viewer) => v.isAuthenticated
const hasAny = (v: Viewer, roles: readonly string[]) => v.isAdmin || roles.some((role) => v.roles.includes(role))
export const canEdit = (v: Viewer) => v.isAuthenticated && hasAny(v, EDITOR_ROLES)
export const isChief = (v: Viewer) => v.isAuthenticated && hasAny(v, CHIEF_EDITOR_ROLES)
const canEconomy = (v: Viewer) => isChief(v) || (v.isAuthenticated && v.roles.includes('shop_manager'))

export const PLACES: Place[] = [
  {
    key: 'home', zh: '首页', en: 'Home', to: '/', owns: [],
    pages: [{ to: '/', zh: '首页', en: 'Home' }],
  },
  {
    key: 'advances', hue: 'advances', zh: '科学前沿', en: 'Advances', to: '/advances',
    owns: ['/advances'],
    pages: [
      { to: '/advances', zh: '栏目首页', en: 'Front page', hint: '研究前沿、论文解读与科学报道', enHint: 'Research frontiers, papers explained, science reporting' },
    ],
  },
  {
    key: 'perspectives', hue: 'perspectives', zh: '未来展望', en: 'Perspectives', to: '/perspectives',
    owns: ['/perspectives'],
    pages: [
      { to: '/perspectives', zh: '栏目首页', en: 'Front page', hint: '每日科研五条与前瞻文章', enHint: 'Daily five and forward-looking essays' },
      { to: '/perspectives/daily', zh: '每日科研五条', en: 'Daily five', hint: '按日期归档的每日科研五条', enHint: 'Daily five issues archived by date', also: ['/perspectives/daily/', '/perspectives/articles/'] },
    ],
  },
  {
    key: 'community', hue: 'open', zh: '开放平台', en: 'Open', to: '/open',
    owns: ['/open', '/forum', '/thoughts', '/explore'],
    pages: [
      { to: '/open', zh: '栏目首页', en: 'Front page', hint: '正在聊的，和热议榜', enHint: 'What people are discussing, and the ranking' },
      { to: '/forum', zh: '讨论问答', en: 'Discussions & Q&A', hint: '讨论、问答、复盘与组队，用标签区分', enHint: 'Discussions, questions, retrospectives and teams, separated by tags', also: ['/forum/'] },
      { to: '/thoughts', zh: '短想', en: 'Thoughts', hint: '一两句话的想法', enHint: 'A line or two' },
      { to: '/explore', zh: '动态与热榜', en: 'Activity & trending', hint: '热读、热榜、讨论、作者和关注动态', enHint: 'Popular work, trending threads, authors and people you follow' },
      { to: '/forum', search: { view: 'feedback' }, zh: '反馈墙', en: 'Feedback wall', hint: '站务、bug 与建议', enHint: 'Site issues, bugs, suggestions' },
    ],
  },
  {
    key: 'rubbish', hue: 'rubbish', zh: '荒诞科学', en: 'Rubbish', to: '/rubbish',
    owns: ['/rubbish', '/about/rubbish'],
    pages: [
      { to: '/rubbish', zh: '栏目首页', en: 'Front page', hint: '荒诞研究的头条与新作', enHint: 'The lead story and new work' },
      { to: '/about/rubbish', zh: '科情六处的来历', en: 'Where SI6 came from', hint: '荒诞写作从哪里开始', enHint: 'How the absurd archive began' },
    ],
  },
  {
    key: 'inquiry', hue: 'inquiry', zh: '质疑交锋', en: 'Inquiry', to: '/inquiry',
    owns: ['/inquiry'],
    pages: [
      { to: '/inquiry', zh: '栏目首页', en: 'Front page', hint: '论文、质疑、证据与更正', enHint: 'Papers, concerns, evidence and corrections', also: ['/inquiry/'] },
    ],
  },
  {
    key: 'ailab', hue: 'ailab', zh: 'AI 实验室', en: 'AI Lab', to: '/ai-lab',
    owns: ['/ai-lab', '/toolbox/academic'],
    pages: [
      { to: '/ai-lab', zh: '栏目首页', en: 'Front page', hint: '可以用的研究工具', enHint: 'Research tools you can use' },
      { to: '/toolbox/academic', zh: '奶龙的助手', en: 'Nailong’s Assistant', hint: '对话、研究日志、项目、待办、文献与学术工具', enHint: 'Chat, research log, projects, tasks, references and citation tools', also: ['/toolbox/academic/'] },
    ],
  },
  {
    key: 'works', zh: '档案馆', en: 'Archives', to: '/catalog',
    owns: ['/catalog', '/fields', '/tags', '/atlas', '/issues', '/collections', '/series', '/departments'],
    pages: [
      { to: '/catalog', zh: '作品档案库', en: 'Works archive', hint: '检索全部公开作品，或按栏目、话题和年份筛选', enHint: 'Search all works, or narrow them by section, topic and year', also: ['/catalog/'] },
      { to: '/tags', zh: '检索索引', en: 'Indexes', hint: '按标签、关键词和年份精确检索', enHint: 'Precise lookup by tag, keyword and year', also: ['/tags/', '/fields/'] },
      { to: '/atlas', zh: '主题图谱', en: 'Knowledge atlas', hint: '看部门、方向、标签和作品怎样连成一张图', enHint: 'See how departments, fields, tags and works connect' },
      { to: '/departments', zh: '下属机构', en: 'Institutions', hint: '六部一院：六个研究部门与特别科学院', enHint: 'Six departments and the Special Academy', also: ['/departments/'] },
      { to: '/issues', zh: '合集与书单', en: 'Collections & lists', hint: '编辑部合集、作者连载和读者书单', enHint: 'Editorial collections, series and reader lists', also: ['/collections/', '/series/'] },
    ],
  },
  {
    key: 'books', zh: '书库', en: 'Books', to: '/books', owns: ['/books', '/book-reader'],
    pages: [
      { to: '/books', zh: '书库', en: 'Books', hint: '站方编排的整本在线书', enHint: 'Whole books, edited by the site', also: ['/books/'] },
    ],
  },
  {
    key: 'tools', zh: '工具', en: 'Tools', to: '/toolbox', owns: ['/toolbox', '/clients', '/practice'],
    pages: [
      { to: '/toolbox', zh: '工具库', en: 'Toolbox', hint: '外部检索、写作和数据工具清单，另有站内工具入口', enHint: 'Curated search, writing and data tools, plus the site’s own apps', also: ['/toolbox/'] },
      { to: '/practice', zh: '刷题', en: 'Practice', hint: '32 个题库，641 道题，断网也能练', enHint: '32 banks, 641 questions, works offline', also: ['/practice/'] },
      { to: '/clients', zh: '下载与接入', en: 'Apps & access', hint: '客户端下载与 MCP 工具目录', enHint: 'Clients and the MCP catalogue' },
    ],
  },
  {
    key: 'me', zh: '我的', en: 'Me', to: '/me',
    owns: ['/me', '/messages', '/appeals', '/u'],
    pages: [
      { to: '/me', zh: '我的', en: 'My account', hint: '创作、阅读、成长和设置', enHint: 'Writing, reading, growth, settings' },
      { to: '/messages', zh: '消息', en: 'Messages', hint: '通知与私信，一对一的对话也在这里', enHint: 'Notifications and one-to-one direct messages', show: signedIn },
      { to: '/appeals', zh: '申诉与申请', en: 'Appeals', hint: '处理进度与申请', enHint: 'Cases and applications', show: signedIn },
    ],
  },
  {
    key: 'studio', zh: '工作台', en: 'Studio', to: '/studio', show: signedIn,
    owns: ['/studio', '/write', '/submissions'],
    pages: [
      { to: '/studio', zh: '概览', en: 'Overview', hint: '按你的角色排好的下一步', enHint: 'Next steps for your roles' },
      { to: '/studio/works', zh: '我的创作', en: 'My work', hint: '草稿、稿件状态和修改', enHint: 'Drafts, status, revisions', also: ['/submissions/'] },
      { to: '/write', zh: '写作品', en: 'Write', hint: '直接进入作品编辑器；短想、提问与讨论各有入口', enHint: 'Open the work editor directly; thoughts, questions and discussions have their own pages' },
      { to: '/studio/review', zh: '互评与审阅', en: 'Review', hint: '邀请、意见和进度', enHint: 'Invitations, reports, progress' },
      { to: '/studio/news', zh: '首页新闻', en: 'Homepage news', hint: '标题、正文、封面与顺序', enHint: 'Headline, body, cover and order', show: (v) => v.isAuthenticated && v.isAdmin },
      { to: '/studio/perspectives', zh: '未来展望', en: 'Future Outlook', hint: '每日科研五条、普通文章、草稿与版本历史', enHint: 'Daily five, articles, drafts and revisions', show: (v) => v.isAuthenticated && v.isAdmin },
      { to: '/studio/editorial', zh: '编辑工作台', en: 'Editorial desk', hint: '稿件队列、合集编排、互评校准、社区治理与运营', enHint: 'Queue, collections, calibration, moderation and community ops', show: canEdit },
    ],
  },
  {
    key: 'admin', zh: '站务', en: 'Admin', to: '/admin', show: (v) => canEdit(v) || canEconomy(v),
    owns: ['/admin', '/ops-print'],
    pages: [
      { to: '/admin', zh: '总览', en: 'Overview', hint: '今天要处理的', enHint: 'What needs handling today', show: isChief },
      { to: '/admin/content', zh: '内容', en: 'Content', hint: '公告、分区、工具库、书库、作者申诉、文档预览', enHint: 'Notices, boards, toolbox, books, author appeals, previews', show: isChief },
      { to: '/admin/people', zh: '成员', en: 'People', hint: '账号、认领与角色申请', enHint: 'Accounts, claims, role applications', show: isChief },
      { to: '/admin/economy', zh: '经验', en: 'Experience', hint: '贡献规则与奖励', enHint: 'Contribution rules and awards', show: canEconomy },
      { to: '/admin/system', zh: '系统', en: 'System', hint: '访问设置、健康与审计', enHint: 'Access, health, audit', show: canEdit },
    ],
  },
  {
    key: 'site', zh: '关于本站', en: 'About', to: '/about',
    owns: ['/about', '/guidelines', '/news', '/guide', '/status', '/accessibility', '/privacy', '/search'],
    pages: [
      { to: '/search', zh: '检索', en: 'Search', hint: '作品、讨论和工具一起找', enHint: 'Works, discussions and tools at once' },
      { to: '/about', zh: '关于我们', en: 'About us', hint: '从一个问题开始，和六个栏目', enHint: 'The question it began with, and the six sections' },
      { to: '/guidelines', zh: '平台指南', en: 'Platform guidelines', hint: '七条规则，和你那一栏的发布要求', enHint: 'Seven rules, and what your section asks for' },
      { to: '/guide', zh: '使用帮助', en: 'Help', hint: '怎么读、怎么写、怎么聊', enHint: 'How to read, write and talk' },
      { to: '/status', zh: '站点状态', en: 'Status', hint: '服务是否正常', enHint: 'Is everything working' },
      { to: '/accessibility', zh: '可访问性', en: 'Accessibility', hint: '键盘、对比度与阅读设置', enHint: 'Keyboard, contrast, reading' },
      { to: '/privacy', zh: '隐私与协议', en: 'Privacy & terms', hint: '隐私政策与用户协议', enHint: 'Privacy policy and user agreement' },
    ],
  },
]

/** The place a path belongs to (longest owned prefix wins). Account pages and unknown paths belong to none. */
export function placeOf(pathname: string): Place | undefined {
  if (pathname === '/' || pathname === '') return PLACES[0]
  let best: { place: Place; len: number } | undefined
  for (const place of PLACES) {
    for (const prefix of place.owns) {
      if (pathname === prefix || pathname.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)) {
        if (!best || prefix.length > best.len) best = { place, len: prefix.length }
      }
    }
  }
  return best?.place
}

/** The page of a place that a path sits on (exact first, then the longest `also` prefix). */
export function pageOf(place: Place, pathname: string, search?: Record<string, unknown>): PlacePage | undefined {
  const matchesSearch = (page: PlacePage) =>
    !page.search || Object.entries(page.search).every(([k, v]) => String(search?.[k] ?? '') === v)
  const exact =
    place.pages.find((page) => page.to === pathname && page.search && matchesSearch(page)) ??
    place.pages.find((page) => page.to === pathname && !page.search)
  if (exact) return exact
  let best: { page: PlacePage; len: number } | undefined
  for (const page of place.pages) {
    for (const prefix of [page.to, ...(page.also ?? [])]) {
      const p = prefix.endsWith('/') ? prefix : `${prefix}/`
      if (prefix !== '/' && pathname.startsWith(p) && (!best || p.length > best.len)) best = { page, len: p.length }
    }
  }
  return best?.page
}

export function visiblePages(place: Place, viewer: Viewer): PlacePage[] {
  return place.pages.filter((page) => !page.show || page.show(viewer))
}

export function visiblePlaces(viewer: Viewer): Place[] {
  return PLACES.filter((place) => (!place.show || place.show(viewer)) && visiblePages(place, viewer).length > 0)
}

/** A stable key for a page link (two pages may share a path and differ by search). */
export const pageKey = (page: PlacePage) => page.to + (page.search ? `?${new URLSearchParams(page.search).toString()}` : '')

export const placeLabel = (item: { zh: string; en: string }, lang: string) => (lang === 'en' ? item.en : item.zh)

/**
 * Where a place's name should lead for this viewer: its own front page when they may open it,
 * otherwise their first visible page there (an editor's 站务 starts at 社区运营, a shop manager's at 经验).
 * Undefined means there is nowhere to go, and the name is drawn as a label.
 * Round 11 review: the name linked to /admin for everyone, which is a 403 for editors and shop managers.
 */
export function placeHome(place: Place, viewer: Viewer): string | undefined {
  const pages = visiblePages(place, viewer).filter((page) => !page.search)
  if (pages.some((page) => page.to === place.to)) return place.to
  return pages[0]?.to
}

/** A page's label for this viewer: editors without final say see 访问设置 where chiefs see 系统. */
export function pageLabel(page: PlacePage, viewer: Viewer, lang: string): string {
  if (page.to === '/admin/system' && !isChief(viewer)) return lang === 'en' ? 'Access settings' : '访问设置'
  return placeLabel(page, lang)
}

/** Pages where people do work rather than browse. */
export function isWorkPlace(place: Place | undefined) {
  return place?.key === 'studio' || place?.key === 'admin'
}
