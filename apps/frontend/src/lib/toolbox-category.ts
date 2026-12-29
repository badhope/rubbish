/**
 * 工具库的分类口径，首页板块、列表、详情页共用一份。
 *
 * 颜色不是装饰：分类决定卡片顶上那 2px。查文献蓝、论文与科研琥珀、AI 紫红、
 * 办公文档靛蓝、导航页黄绿、刷题青、数据水鸭、课程紫、免费玫瑰、客户端绿——
 * 一屏十几张卡，靠颜色分堆比读文字快，也不占位置。
 */

export const TOOLBOX_CATEGORY_LABELS: Record<string, string> = {
  finder: '查文献',
  tool: '论文与科研',
  ai: 'AI 工具',
  office: '办公与文档',
  nav: '导航页',
  practice: '刷题',
  data: '数据',
  course: '课程',
  free: '免费资源',
  client: '客户端',
}

export const TOOLBOX_CATEGORY_LABELS_EN: Record<string, string> = {
  finder: 'Finders',
  tool: 'Research tools',
  ai: 'AI tools',
  office: 'Office & docs',
  nav: 'Directories',
  practice: 'Practice',
  data: 'Data',
  course: 'Courses',
  free: 'Free resources',
  client: 'Client',
}

/** 书架上一格的一句话说明：不放卡片里，只在分类总览与当前分类上方出现。 */
export const TOOLBOX_CATEGORY_DESCRIPTIONS: Record<string, string> = {
  finder: '找文献、查专利与标准，先知道去哪儿下原文。',
  tool: '管引用、排版、统计与画图，把研究做完的那一摊。',
  ai: '能直接对话、检索和读长文的 AI 助手，优先收国内可用入口。',
  office: 'Word 转 PDF、PDF 处理、在线文档与办公套件，临时改文件从这里进。',
  nav: '按主题收好的网址导航，省得把常用入口塞满书签栏。',
  practice: '站内「Rubbish 刷题」离线题库打头，力扣、牛客、洛谷这些公开练习站排在后面；断网也能练自己的题。',
  data: '调查数据、开放数据与科研数据仓，写背景和复现都绕不开。',
  course: '公开课、写作规范与统计动画课，补概念不用先买课。',
  free: '只收合法免费：公版、开放许可、官方免费额度与开源软件。',
  client: 'Rubbish 自己的手机、桌面、命令行与 MCP 入口。',
}

export const TOOLBOX_CATEGORY_DESCRIPTIONS_EN: Record<string, string> = {
  finder: 'Where to find papers, patents and standards, and get the full text.',
  tool: 'Citations, typesetting, statistics and figures: the rest of the research bench.',
  ai: 'Assistants for chat, search and long-document reading, mainland-friendly entries first.',
  office: 'Word to PDF, PDF clean-up, online docs and office suites for quick edits.',
  nav: 'Curated link directories, so the bookmarks bar does not have to hold everything.',
  practice: "Rubbish Practice, the site's offline question bank, leads this shelf; LeetCode, Nowcoder and Luogu follow for online practice.",
  data: 'Surveys, open data and research repositories for background and replication.',
  course: 'Open courses, style guides and statistics explainers without paying first.',
  free: 'Legal free only: public domain, open licences, official free tiers and open source.',
  client: 'Rubbish apps for phone, desktop, terminal and MCP clients.',
}

/** 卡片顶线的颜色，与分类一一对应；不在册的分类回落主题主色。 */
export const TOOLBOX_CATEGORY_RULE: Record<string, string> = {
  finder: 'bg-sky-600/55',
  tool: 'bg-amber-600/55',
  ai: 'bg-fuchsia-600/55',
  office: 'bg-indigo-600/55',
  nav: 'bg-lime-700/50',
  practice: 'bg-cyan-600/55',
  data: 'bg-teal-600/55',
  course: 'bg-violet-600/50',
  free: 'bg-rose-600/55',
  client: 'bg-[#254fa6]/55',
}

/** 深色标题板上的同一条线：深绿底会把 600 压成脏色，提亮到 400。 */
export const TOOLBOX_CATEGORY_RULE_ON_DARK: Record<string, string> = {
  finder: 'bg-sky-400/85',
  tool: 'bg-amber-400/85',
  ai: 'bg-fuchsia-400/85',
  office: 'bg-indigo-400/85',
  nav: 'bg-lime-400/80',
  practice: 'bg-cyan-400/85',
  data: 'bg-teal-400/85',
  course: 'bg-violet-400/80',
  free: 'bg-rose-400/85',
  client: 'bg-[#9a8cff]/90',
}

/** 分类胶囊的底色：和顶线同色系，压到很浅，只用来认堆。 */
export const TOOLBOX_CATEGORY_CHIP: Record<string, string> = {
  finder: 'border-sky-700/25 bg-sky-700/[0.07] text-sky-900 dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-sky-200',
  tool: 'border-amber-700/25 bg-amber-700/10 text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200',
  ai: 'border-fuchsia-700/25 bg-fuchsia-700/[0.07] text-fuchsia-900 dark:border-fuchsia-400/30 dark:bg-fuchsia-400/10 dark:text-fuchsia-200',
  office: 'border-indigo-700/25 bg-indigo-700/[0.07] text-indigo-900 dark:border-indigo-400/30 dark:bg-indigo-400/10 dark:text-indigo-200',
  nav: 'border-lime-800/25 bg-lime-800/[0.07] text-lime-950 dark:border-lime-400/30 dark:bg-lime-400/10 dark:text-lime-300',
  practice: 'border-cyan-700/25 bg-cyan-700/[0.07] text-cyan-900 dark:border-cyan-400/30 dark:bg-cyan-400/10 dark:text-cyan-200',
  data: 'border-teal-700/25 bg-teal-700/[0.07] text-teal-900 dark:border-teal-400/30 dark:bg-teal-400/10 dark:text-teal-200',
  course: 'border-violet-700/25 bg-violet-700/10 text-violet-900 dark:border-violet-400/30 dark:bg-violet-400/10 dark:text-violet-200',
  free: 'border-rose-700/25 bg-rose-700/[0.07] text-rose-900 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-200',
  client: 'border-[#254fa6]/30 bg-[#254fa6]/10 text-[#254fa6] dark:border-[#9a8cff]/35 dark:bg-[#9a8cff]/12 dark:text-[#c7c0ff]',
}

/** 胶囊前那个 6px 的小点，颜色只取顶线的一半饱和。 */
export const TOOLBOX_CATEGORY_DOT: Record<string, string> = {
  finder: 'bg-sky-600',
  tool: 'bg-amber-600',
  ai: 'bg-fuchsia-600',
  office: 'bg-indigo-600',
  nav: 'bg-lime-700',
  practice: 'bg-cyan-600',
  data: 'bg-teal-600',
  course: 'bg-violet-600',
  free: 'bg-rose-600',
  client: 'bg-[#254fa6]',
}

export function toolboxCategoryLabel(category: string, en = false): string {
  const table = en ? TOOLBOX_CATEGORY_LABELS_EN : TOOLBOX_CATEGORY_LABELS
  return table[category] ?? (en ? category : '其他')
}

export function toolboxCategoryDescription(category: string, en = false): string {
  const table = en ? TOOLBOX_CATEGORY_DESCRIPTIONS_EN : TOOLBOX_CATEGORY_DESCRIPTIONS
  return table[category] ?? ''
}

/** 由 Rubbish 自己托管、不走外跳的工具：路径以单个 / 开头。 */
export function isInternalToolUrl(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//')
}

export function toolboxInternal(slug: string) {
  if (slug === 'tixing') return { url: '/practice/' } as const
  if (slug === 'academic') return { url: '/toolbox/academic' } as const
  return null
}

export function toolboxClient(slug: string) {
  if (slug === 'rubbish-cli') return { platform: 'CLI', format: 'PYZ' } as const
  if (slug === 'rubbish-mcp') return { platform: 'MCP', format: 'JSON' } as const
  if (slug === 'rubbish-android') return { platform: 'Android', format: 'APK' } as const
  if (slug === 'rubbish-windows') return { platform: 'Windows', format: 'set.exe' } as const
  return null
}

export const TOOLBOX_OFFICIAL_RULE = 'bg-[#254fa6]/55'
export const TOOLBOX_OFFICIAL_RULE_ON_DARK = 'bg-[#9a8cff]/90'
export const TOOLBOX_OFFICIAL_CHIP =
  'border-[#254fa6]/30 bg-[#254fa6]/10 text-[#254fa6] dark:border-[#9a8cff]/35 dark:bg-[#9a8cff]/12 dark:text-[#c7c0ff]'

export function toolboxItemLabel(slug: string, category: string, en = false): string {
  if (toolboxClient(slug)) return en ? 'Official app' : '官方客户端'
  if (toolboxInternal(slug)) return en ? 'On-site tool' : '站内工具'
  return toolboxCategoryLabel(category, en)
}