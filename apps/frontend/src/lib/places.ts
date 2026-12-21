import { CHIEF_EDITOR_ROLES, EDITOR_ROLES } from '@/lib/editor-roles'

/**
 * Strata: the site read as one cross-section. Every page belongs to one place, and every place
 * has a depth number, a name and the pages that live in it. The header, the phone dock, the drawer,
 * the place row on each board, the work rail and /more are all drawn from this one list,
 * so a page cannot appear in one map and be missing from another.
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
  /** One line on what you do there, for /more and the drawer. */
  hint?: string
  enHint?: string
  show?: (viewer: Viewer) => boolean
  /** Extra paths that count as this page (detail pages). */
  also?: string[]
  /** Group inside the work rail. */
  group?: 'write' | 'review' | 'desk' | 'house'
}

export type PlaceKey = 'home' | 'works' | 'community' | 'books' | 'academic' | 'practice' | 'tools' | 'me' | 'studio' | 'admin' | 'site'

export interface Place {
  key: PlaceKey
  no: string
  zh: string
  en: string
  to: string
  /** Shown in the header and the drawer's first list. */
  primary?: boolean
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
const canCalibrate = (v: Viewer) =>
  v.isAuthenticated && hasAny(v, ['editor', 'section_editor', 'editor_in_chief'])

export const PLACES: Place[] = [
  {
    key: 'home', no: '00', zh: '首页', en: 'Home', to: '/', owns: [], primary: true,
    pages: [{ to: '/', zh: '首页', en: 'Home' }],
  },
  {
    key: 'works', no: '01', zh: '作品', en: 'Works', to: '/catalog', primary: true,
    owns: ['/catalog', '/fields', '/tags', '/issues', '/collections', '/series', '/library'],
    pages: [
      { to: '/catalog', zh: '全部作品', en: 'All works', hint: '按类型、方向和关键词找一篇', enHint: 'Find a piece by type, field or word', also: ['/catalog/'] },
      { to: '/fields', zh: '方向', en: 'Fields', hint: '按学科进入', enHint: 'Enter by discipline', also: ['/fields/'] },
      { to: '/tags', zh: '标签与归档', en: 'Tags & archive', hint: '按话题和时间翻', enHint: 'Browse by topic and time', also: ['/tags/'] },
      { to: '/issues', zh: '合集与书单', en: 'Collections & lists', hint: '编辑部合集、作者连载和读者书单', enHint: 'Editorial collections, series and reader lists', also: ['/collections/', '/series/', '/library/'] },
    ],
  },
  {
    key: 'community', no: '02', zh: '社区', en: 'Community', to: '/forum', primary: true,
    owns: ['/forum', '/qa', '/thoughts', '/roundtables', '/conjectures', '/academic-verification', '/hot', '/explore'],
    pages: [
      { to: '/forum', zh: '讨论', en: 'Discussions', hint: '主题帖、复盘、组队', enHint: 'Topics, retrospectives, teams', also: ['/forum/'] },
      { to: '/qa', zh: '问答', en: 'Q&A', hint: '问一句，等人接', enHint: 'Ask, and wait for an answer', also: ['/qa/'] },
      { to: '/thoughts', zh: '短想', en: 'Thoughts', hint: '一两句话的想法', enHint: 'A line or two' },
      { to: '/roundtables', zh: '圆桌', en: 'Roundtables', hint: '约定时间一起聊', enHint: 'Scheduled conversations', also: ['/roundtables/'] },
      { to: '/conjectures', zh: '猜想链', en: 'Conjectures', hint: '一个想法接着往下推', enHint: 'An idea, carried forward' },
      { to: '/academic-verification', zh: '学术核验', en: 'Verification', hint: '证据、回应与更正', enHint: 'Evidence, responses, corrections' },
      { to: '/hot', zh: '热榜', en: 'Trending', hint: '这阵子有动静的', enHint: 'What moved lately' },
      { to: '/explore', zh: '动态', en: 'Activity', hint: '热门作品、作者和关注的人', enHint: 'Popular work, authors, people you follow' },
      { to: '/forum', search: { view: 'feedback' }, zh: '反馈墙', en: 'Feedback wall', hint: '站务、bug 与建议', enHint: 'Site issues, bugs, suggestions' },
    ],
  },
  {
    key: 'books', no: '03', zh: '书库', en: 'Books', to: '/books', primary: true, owns: ['/books', '/book-reader'],
    pages: [
      { to: '/books', zh: '书库', en: 'Books', hint: '站方编排的整本在线书', enHint: 'Whole books, edited by the site', also: ['/books/'] },
    ],
  },
  {
    key: 'academic', no: '04', zh: '学术助手', en: 'Assistant', to: '/toolbox/academic', primary: true,
    owns: ['/toolbox/academic'],
    pages: [
      { to: '/toolbox/academic', zh: '学术助手', en: 'Assistant', hint: '对话、研究日志、项目、待办、文献与学术工具', enHint: 'Chat, research log, projects, tasks, references and citation tools' },
    ],
  },
  {
    key: 'practice', no: '05', zh: '刷题', en: 'Practice', to: '/practice', primary: true,
    owns: ['/practice'],
    pages: [
      { to: '/practice', zh: '刷题', en: 'Practice', hint: 'Rubbish 刷题 · 32 个题库，641 道题，断网也能练', enHint: 'Rubbish Practice · 32 banks, 641 questions, works offline' },
    ],
  },
  {
    key: 'tools', no: '06', zh: '工具', en: 'Tools', to: '/toolbox', primary: true, owns: ['/toolbox', '/clients', '/mcp'],
    pages: [
      { to: '/toolbox', zh: '工具库', en: 'Toolbox', hint: '外部检索、写作和数据工具清单，另有站内工具入口', enHint: 'Curated search, writing and data tools, plus the site’s own apps', also: ['/toolbox/'] },
      { to: '/clients', zh: '下载与接入', en: 'Apps & access', hint: 'Android、Windows、命令行、MCP', enHint: 'Android, Windows, CLI, MCP' },
      { to: '/mcp', zh: 'MCP 目录', en: 'MCP catalogue', hint: '让 AI 助手接上本站', enHint: 'Connect an AI assistant' },
    ],
  },
  {
    key: 'me', no: '07', zh: '我的', en: 'Me', to: '/me', primary: true,
    owns: ['/me', '/messages', '/dm', '/levels', '/appeals', '/u', '/claim'],
    pages: [
      { to: '/me', zh: '我的', en: 'My account', hint: '创作、收藏、经验和设置', enHint: 'Writing, saved, experience, settings' },
      { to: '/messages', zh: '消息', en: 'Notifications', hint: '回复、提到和稿件进度', enHint: 'Replies, mentions, manuscript news', show: signedIn },
      { to: '/dm', zh: '私信', en: 'Messages', hint: '一对一的对话', enHint: 'One-to-one conversations', show: signedIn },
      { to: '/levels', zh: '成长', en: 'Growth', hint: '等级、称号与徽章', enHint: 'Levels, titles, badges' },
      { to: '/appeals', zh: '申诉与申请', en: 'Appeals', hint: '处理进度与申请', enHint: 'Cases and applications', show: signedIn },
    ],
  },
  {
    key: 'studio', no: '08', zh: '工作台', en: 'Studio', to: '/studio', show: signedIn,
    owns: ['/studio', '/write', '/submissions', '/editor'],
    pages: [
      { to: '/studio', zh: '概览', en: 'Overview', hint: '按你的角色排好的下一步', enHint: 'Next steps for your roles', group: 'write' },
      { to: '/studio/works', zh: '我的创作', en: 'My work', hint: '草稿、稿件状态和修改', enHint: 'Drafts, status, revisions', group: 'write', also: ['/submissions/'] },
      { to: '/write', zh: '写一篇', en: 'Write', hint: '作品、短想、提问、讨论', enHint: 'A work, thought, question or topic', group: 'write' },
      { to: '/studio/review', zh: '互评与审阅', en: 'Review', hint: '邀请、意见和进度', enHint: 'Invitations, reports, progress', group: 'review' },
      { to: '/studio/editorial', zh: '编辑队列', en: 'Editorial queue', hint: '初审、分派、催审和决定', enHint: 'Triage, assignment, reminders, decisions', group: 'desk', show: canEdit },
      { to: '/studio/moderation', zh: '社区治理', en: 'Moderation', hint: '审核与举报队列', enHint: 'Review and report queues', group: 'desk', show: canEdit },
      { to: '/editor/issue-plan', zh: '合集编排', en: 'Collection plan', hint: '排期、顺序与发布前检查', enHint: 'Order, preflight, schedule', group: 'desk', show: canEdit },
      { to: '/editor/calibration', zh: '互评校准', en: 'Calibration', hint: '季度对比与偏差标记', enHint: 'Quarterly comparisons and flags', group: 'desk', show: canCalibrate },
    ],
  },
  {
    key: 'admin', no: '09', zh: '站务', en: 'Admin', to: '/admin', show: (v) => canEdit(v) || canEconomy(v),
    owns: ['/admin', '/ops-print'],
    pages: [
      { to: '/admin', zh: '总览', en: 'Overview', hint: '今天要处理的', enHint: 'What needs handling today', group: 'house', show: isChief },
      { to: '/admin/content', zh: '内容', en: 'Content', hint: '核验、举报、评论、申诉、公告、板块、工具、书', enHint: 'Checks, reports, comments, appeals, notices', group: 'house', show: isChief },
      { to: '/admin/people', zh: '成员', en: 'People', hint: '账号、认领与角色申请', enHint: 'Accounts, claims, role applications', group: 'house', show: isChief },
      { to: '/admin/economy', zh: '经验', en: 'Experience', hint: '贡献规则与奖励', enHint: 'Contribution rules and awards', group: 'house', show: canEconomy },
      { to: '/admin/community-ops', zh: '社区运营', en: 'Community ops', hint: '处罚、申诉、核验与发布记录', enHint: 'Sanctions, appeals, verification, releases', group: 'house', show: canEdit },
      { to: '/admin/system', zh: '系统', en: 'System', hint: '访问设置、健康与审计', enHint: 'Access, health, audit', group: 'house', show: canEdit },
    ],
  },
  {
    key: 'site', no: '··', zh: '关于本站', en: 'About', to: '/about',
    owns: ['/about', '/guide', '/status', '/accessibility', '/privacy', '/more', '/invite', '/search'],
    pages: [
      { to: '/search', zh: '检索', en: 'Search', hint: '作品、讨论和工具一起找', enHint: 'Works, discussions and tools at once' },
      { to: '/guide', zh: '指南', en: 'Guide', hint: '怎么读、怎么写、怎么聊', enHint: 'How to read, write and talk' },
      { to: '/about', zh: '关于此处', en: 'About', hint: '这里是什么', enHint: 'What this place is' },
      { to: '/status', zh: '站点状态', en: 'Status', hint: '服务是否正常', enHint: 'Is everything working' },
      { to: '/accessibility', zh: '可访问性', en: 'Accessibility', hint: '键盘、对比度与阅读设置', enHint: 'Keyboard, contrast, reading' },
      { to: '/privacy', zh: '隐私与协议', en: 'Privacy & terms', hint: '隐私政策与用户协议', enHint: 'Privacy policy and user agreement' },
      { to: '/more', zh: '全部功能', en: 'Everything', hint: '整站地图', enHint: 'The whole map' },
      { to: '/invite', zh: '邀请函', en: 'Invitations', show: signedIn },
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

/** Pages where people do work rather than browse: they get the work rail on desktop. */
export function isWorkPlace(place: Place | undefined) {
  return place?.key === 'studio' || place?.key === 'admin'
}
