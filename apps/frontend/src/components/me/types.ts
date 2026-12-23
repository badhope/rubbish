export const ME_TABS = [
  { key: 'creator', label: '创作' },
  { key: 'library', label: '阅读' },
  { key: 'points', label: '成长' },
  { key: 'settings', label: '设置' },
] as const

export type MeTabKey = (typeof ME_TABS)[number]['key']

export const ME_TAB_KEYS = ME_TABS.map((tab) => tab.key)

export function normalizeMeTab(value: unknown): MeTabKey | undefined {
  return typeof value === 'string' && ME_TAB_KEYS.includes(value as MeTabKey)
    ? (value as MeTabKey)
    : undefined
}

export function isMeTab(value: unknown): value is MeTabKey {
  return normalizeMeTab(value) !== undefined
}
