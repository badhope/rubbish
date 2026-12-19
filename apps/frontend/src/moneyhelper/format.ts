export const EXPENSE_CATEGORIES = [
  '餐饮',
  '交通',
  '购物',
  '居住',
  '学习',
  '订阅',
  '娱乐',
  '医疗',
  '其他',
] as const

export const INCOME_CATEGORIES = ['工资', '奖金', '兼职', '理财', '其他'] as const

export function categoriesFor(kind: 'expense' | 'income'): readonly string[] {
  return kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
}

export function defaultCategory(kind: 'expense' | 'income'): string {
  return kind === 'income' ? '工资' : '餐饮'
}

export function localDateString(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function currentMonthString(now = new Date()): string {
  return localDateString(now).slice(0, 7)
}

export function formatMoney(value: number, digits = 2): string {
  const n = Number.isFinite(value) ? value : 0
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: 'CNY',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n)
}

export function formatSignedMoney(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${formatMoney(Math.abs(value))}`
}

export function formatMonthLabel(month: string): string {
  const [year, m] = month.split('-')
  if (!year || !m) return month
  return `${Number(m)} 月`
}

export function formatDateShort(value: string): string {
  const parts = value.split('-')
  if (parts.length !== 3) return value
  return `${Number(parts[1])} 月 ${Number(parts[2])} 日`
}
