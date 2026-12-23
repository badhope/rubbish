/**
 * 「最近打开过」的功能页，只存在本机浏览器里。
 *
 * 只记站内的功能页（工具库、热榜、合集…），不记作品详情、合集详情这类
 * 内容页——否则最近访问会被同一类页面刷满，反而看不出你去过哪些入口。
 * 不上报、不进后端，清一次浏览器数据就没了。
 */

const KEY = 'rubbish.recent-pages'
const MAX = 5

export const RECENT_PAGE_LABELS: Record<string, string> = {
  '/books': '书库',
  '/toolbox': '工具库',
  '/toolbox/academic': '学术助手',
  '/practice': '刷题专项',
  '/clients': '下载与接入',
  '/appeals': '申诉',
  '/hot': '热榜',
  '/forum': '主题论坛',
  '/qa': '问答',
  '/thoughts': '想法',
  '/roundtables': '圆桌',
  '/dm': '私信',
  '/catalog': '作品',
  '/issues': '合集',
  '/tags': '标签与归档',
  '/search': '站内搜索',
  '/levels': '成长记录',
  '/invite': '邀请函',
  '/guide': '指南',
  '/explore': '发现',
  '/me': '我的',
  '/messages': '消息',
  '/studio': '工作台',
  '/studio/works': '我的稿件',
}

export interface RecentPage {
  path: string
  label: string
  at: number
}

export function recordRecentPage(path: string): void {
  const label = RECENT_PAGE_LABELS[path]
  if (!label) return
  try {
    const current = readRecentPages().filter((item) => item.path !== path)
    current.unshift({ path, label, at: Date.now() })
    window.localStorage.setItem(KEY, JSON.stringify(current.slice(0, MAX)))
  } catch {
    // 浏览器禁了存储就算了：这只是省一步，不是功能本体。
  }
}

export function readRecentPages(): RecentPage[] {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is RecentPage =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as RecentPage).path === 'string' &&
          typeof (item as RecentPage).label === 'string' &&
          typeof (item as RecentPage).at === 'number' &&
          Boolean(RECENT_PAGE_LABELS[(item as RecentPage).path]),
      )
      .slice(0, MAX)
  } catch {
    return []
  }
}
