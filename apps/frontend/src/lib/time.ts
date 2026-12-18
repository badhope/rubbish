/** 站内相对时间与短日期，统一口径，避免各页各写一份。 */

export interface RelativeTimeOptions {
  /** 超过多少天后改显示日期；默认 30 天。 */
  dayLimit?: number
  /** 日期回退时的 locale；默认 zh-CN。 */
  locale?: string
}

export function formatRelativeTime(
  iso?: string | null,
  { dayLimit = 30, locale = 'zh-CN' }: RelativeTimeOptions = {},
): string {
  if (!iso) return ''
  const date = new Date(iso)
  const t = date.getTime()
  if (Number.isNaN(t)) return ''
  const minutes = Math.floor((Date.now() - t) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < dayLimit) return `${days} 天前`
  return date.toLocaleDateString(locale)
}

export function formatShortDate(
  value?: string | null,
  locale = 'zh-CN',
  fallback = '—',
): string {
  if (!value) return fallback
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return fallback
  return date.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  })
}
