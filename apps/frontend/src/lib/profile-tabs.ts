export const PROFILE_TABS = ['works', 'qa', 'thoughts', 'topics', 'collections', 'about'] as const
export type ProfileTab = (typeof PROFILE_TABS)[number]

export function isProfileTab(value: unknown): value is ProfileTab {
  return typeof value === 'string' && (PROFILE_TABS as readonly string[]).includes(value)
}
