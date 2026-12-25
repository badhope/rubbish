export const MODERATION_TABS = ['desk', 'queue', 'reports', 'inspection', 'comments'] as const
export type ModerationTab = (typeof MODERATION_TABS)[number]

export function isModerationTab(value: unknown): value is ModerationTab {
  return typeof value === 'string' && (MODERATION_TABS as readonly string[]).includes(value)
}

/** 社区治理子页签写入编辑工作台 URL；深链主题只跟队列页走。 */
export function moderationSearch(tab: ModerationTab, topic?: number): Record<string, unknown> {
  return {
    tab: 'moderation',
    ...(tab === 'desk' ? {} : { sub: tab }),
    ...(tab === 'queue' && topic ? { topic } : {}),
  }
}
