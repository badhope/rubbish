/** 社区参与足迹：公开主页与「我的空间」共用同一口径。 */
export interface ContributionCounts {
  asked: number
  wanted: number
  claimed: number
  supplemented: number
  written: number
}

export const CONTRIBUTION_ITEMS = [
  { key: 'asked', label: '问过', hint: '自己提出的问题' },
  { key: 'wanted', label: '同问', hint: '在问题上按过同问' },
  { key: 'claimed', label: '认领', hint: '认领过想写的问题' },
  { key: 'supplemented', label: '补过', hint: '给问题补过证据' },
  { key: 'written', label: '写过', hint: '已经公开的作品' },
] as const satisfies ReadonlyArray<{
  key: keyof ContributionCounts
  label: string
  hint: string
}>
