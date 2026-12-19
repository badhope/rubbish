import type { ReferenceStatus, TaskStatus } from './types'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const REFERENCE_STATUS_LABELS: Record<ReferenceStatus, string> = {
  to_read: '待读',
  reading: '在读',
  read: '已读',
  cited: '已引用',
}

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: '待开始',
  doing: '进行中',
  done: '已完成',
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function todayString(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function currentMonthString(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`
}

export function formatMonthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match) return month
  return `${match[1]} 年 ${Number(match[2])} 月`
}

export function formatMonthShort(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  return match ? `${Number(match[2])} 月` : month
}

/** 只按日历日月做差，避免 UTC 解析把日期挪一天。 */
export function localDayNumber(date: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date)
  if (!match) return Number.NaN
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000
}

export function formatDateCN(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date)
  if (!match) return date
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${month} 月 ${day} 日 · 周${weekday}`
}

export function formatDateShort(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date)
  if (!match) return date
  return `${Number(match[2])} 月 ${Number(match[3])} 日`
}

export function formatNumber(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString('zh-CN')
}

export function formatMinutes(minutes: number): string {
  const value = Math.max(0, Math.round(minutes))
  if (value === 0) return '0 分钟'
  if (value < 60) return `${value} 分钟`
  const hours = Math.floor(value / 60)
  const rest = value % 60
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`
}

export function formatWords(words: number): string {
  return `${formatNumber(words)} 字`
}

export function formatRefs(refs: number): string {
  return `${formatNumber(refs)} 篇`
}

/** 截止日相对今天：超期、今天、还剩 N 天；没有日期返回 null。 */
export function formatDueLabel(
  dueDate: string | null,
  today = todayString(),
): { text: string; tone: 'danger' | 'warn' | 'normal' } | null {
  if (!dueDate) return null
  const diff = localDayNumber(dueDate) - localDayNumber(today)
  if (Number.isNaN(diff)) return { text: dueDate, tone: 'normal' }
  if (diff < 0) return { text: `已超期 ${Math.abs(diff)} 天`, tone: 'danger' }
  if (diff === 0) return { text: '今天截止', tone: 'warn' }
  if (diff <= 3) return { text: `还剩 ${diff} 天`, tone: 'warn' }
  return { text: `${formatDateShort(dueDate)} 截止`, tone: 'normal' }
}

export function referenceStatusLabel(status: ReferenceStatus | 'all'): string {
  if (status === 'all') return '全部'
  return REFERENCE_STATUS_LABELS[status] ?? status
}

export function taskStatusLabel(status: TaskStatus): string {
  return TASK_STATUS_LABELS[status] ?? status
}

export function priorityLabel(priority: 'high' | 'medium' | 'low'): string {
  if (priority === 'high') return '优先'
  if (priority === 'low') return '稍后'
  return '普通'
}

export function projectStageTone(stage: string): 'primary' | 'warn' | 'success' | 'muted' {
  if (stage === '已发表' || stage === '结项') return 'success'
  if (stage === '投稿' || stage === '修回') return 'warn'
  if (stage === '写作' || stage === '调研') return 'primary'
  return 'muted'
}
