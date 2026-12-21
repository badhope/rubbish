/**
 * 首页「工具库」模块轮换的四张卡。
 *
 * 站点自己维护的清单，但首页不能永远只推每类排序最前那一条——到 84 条之后，
 * 后面的条目一次也上不了首页。改成每天从每一类里轮一条：当天固定，第二天换，
 * 全量参与，不挑肥拣瘦。客户端是站点自己的入口，免费资源在工具库页单独成类，
 * 两者都不占这四个研究格子。
 */

export const TOOLBOX_HOME_ORDER = ['finder', 'tool', 'data', 'course'] as const

export interface HomeToolboxItem {
  id: number
  category: string
  sort_order: number
}

/** 本地日历日序号：按本地零点切，不用 UTC，免得中国时区早上八点才换。 */
export function localDayIndex(date: Date = new Date()): number {
  const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  return Math.floor(midnight.getTime() / 86_400_000)
}

export function pickDailyToolbox<T extends HomeToolboxItem>(
  items: T[],
  dayIndex: number = localDayIndex(),
): T[] {
  const picks: T[] = []
  TOOLBOX_HOME_ORDER.forEach((category, categoryIndex) => {
    const shelf = items
      .filter((item) => item.category === category)
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
    if (!shelf.length) return
    // 每类错开一格，四张卡不会整齐划一地从头往后挪。
    picks.push(shelf[(dayIndex + categoryIndex) % shelf.length])
  })
  return picks
}
