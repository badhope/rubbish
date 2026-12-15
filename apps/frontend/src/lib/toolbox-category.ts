/**
 * 工具库的分类口径，首页板块、列表、详情页共用一份。
 *
 * 颜色不是装饰：分类决定卡片顶上那 2px。查文献蓝、写作与工具琥珀、数据青、
 * 课程紫、免费玫瑰、客户端绿——一屏十几张卡，靠颜色分堆比读文字快，也不占位置。
 */

export const TOOLBOX_CATEGORY_LABELS: Record<string, string> = {
  finder: '查文献',
  tool: '写作与工具',
  data: '数据',
  course: '课程',
  free: '免费资源',
  client: '客户端',
}

export const TOOLBOX_CATEGORY_LABELS_EN: Record<string, string> = {
  finder: 'Finders',
  tool: 'Writing tools',
  data: 'Data',
  course: 'Courses',
  free: 'Free resources',
  client: 'Client',
}

/** 卡片顶线的颜色，与分类一一对应；不在册的分类回落站点绿。 */
export const TOOLBOX_CATEGORY_RULE: Record<string, string> = {
  finder: 'bg-sky-600/55',
  tool: 'bg-amber-600/55',
  data: 'bg-teal-600/55',
  course: 'bg-violet-600/50',
  free: 'bg-rose-600/55',
  client: 'bg-emerald-700/60',
}

/** 深色标题板上的同一条线：深绿底会把 600 压成脏色，提亮到 400。 */
export const TOOLBOX_CATEGORY_RULE_ON_DARK: Record<string, string> = {
  finder: 'bg-sky-400/85',
  tool: 'bg-amber-400/85',
  data: 'bg-teal-400/85',
  course: 'bg-violet-400/80',
  free: 'bg-rose-400/85',
  client: 'bg-emerald-300/90',
}

/** 分类胶囊的底色：和顶线同色系，压到很浅，只用来认堆。 */
export const TOOLBOX_CATEGORY_CHIP: Record<string, string> = {
  finder: 'border-sky-700/25 bg-sky-700/[0.07] text-sky-900',
  tool: 'border-amber-700/25 bg-amber-700/10 text-amber-900',
  data: 'border-teal-700/25 bg-teal-700/[0.07] text-teal-900',
  course: 'border-violet-700/25 bg-violet-700/10 text-violet-900',
  free: 'border-rose-700/25 bg-rose-700/[0.07] text-rose-900',
  client: 'border-emerald-700/30 bg-emerald-700/10 text-emerald-900',
}

/** 胶囊前那个 6px 的小点，颜色只取顶线的一半饱和。 */
export const TOOLBOX_CATEGORY_DOT: Record<string, string> = {
  finder: 'bg-sky-600',
  tool: 'bg-amber-600',
  data: 'bg-teal-600',
  course: 'bg-violet-600',
  free: 'bg-rose-600',
  client: 'bg-emerald-700',
}

export function toolboxCategoryLabel(category: string, en = false): string {
  const table = en ? TOOLBOX_CATEGORY_LABELS_EN : TOOLBOX_CATEGORY_LABELS
  return table[category] ?? (en ? category : '其他')
}


export function toolboxClient(slug: string) {
  if (slug === 'rubbish-cli') return { platform: 'CLI', format: 'PYZ' } as const
  if (slug === 'rubbish-mcp') return { platform: 'MCP', format: 'JSON' } as const
  if (slug === 'rubbish-android') return { platform: 'Android', format: 'APK' } as const
  if (slug === 'rubbish-windows') return { platform: 'Windows', format: 'set.exe' } as const
  return null
}

export const TOOLBOX_OFFICIAL_RULE = 'bg-emerald-700/60'
export const TOOLBOX_OFFICIAL_RULE_ON_DARK = 'bg-emerald-300/90'
export const TOOLBOX_OFFICIAL_CHIP =
  'border-emerald-700/30 bg-emerald-700/10 text-emerald-900'

export function toolboxItemLabel(slug: string, category: string, en = false): string {
  if (toolboxClient(slug)) return en ? 'Official app' : '官方客户端'
  return toolboxCategoryLabel(category, en)
}
