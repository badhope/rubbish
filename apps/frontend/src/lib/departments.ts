/**
 * SI6 六部档案馆：全站内容的新分类体系。
 * 原本按「学科 / 严肃 / 荒诞 / 随笔」叙述的作品与讨论，统一收拢进六个部门，
 * 再由部门内的下属机构承接细分主题。
 */

export type DepartmentSlug = 'frontier' | 'strategy' | 'field' | 'paranormal' | 'special' | 'machines'

export interface DepartmentDef {
  slug: DepartmentSlug
  no: string
  name: string
  en: string
  tagline: string
  blurb: string
  /** 部门图景，用于部门页与目录卡。 */
  mission: string
  units: string[]
  art: string
  accent: string
  /** 部门内常设入口（原站功能在新体系中的落点）。 */
  functions: string[]
}

export const DEPARTMENTS: DepartmentDef[] = [
  {
    slug: 'frontier',
    no: '01',
    name: '前沿情报部',
    en: 'Frontier Intelligence',
    tagline: '感知 · 预警 · 未来',
    blurb: '未知事物与地外探索，追踪学科边缘的最新动静。',
    mission: '收集尚未被命名的现象，核对来自宇宙、地球与实验室边缘的情报。凡是现有知识体系还没来得及收编的问题，先送到这里立案。',
    units: ['未知事物研究中心', '地外事务研究部'],
    art: '/home/dept-01.webp',
    accent: '#254FA6',
    functions: ['前沿情报档案', '地外与未知议题', '研究长文入库'],
  },
  {
    slug: 'strategy',
    no: '02',
    name: '战略研判部',
    en: 'Strategic Analysis',
    tagline: '研判 · 建模 · 对策',
    blurb: '未来事务、科学边界与认知偏差，把争论摆上圆桌。',
    mission: '把分散的现象收束成判断：推演未来情境，审查科学边界，记录人类在判断中反复出现的偏差，形成可执行的对策备忘。',
    units: ['未来事务办公室', '科学边界委员会', '认知偏差监察室'],
    art: '/home/dept-02.webp',
    accent: '#876746',
    functions: ['战略研判专题', '圆桌讨论', '科学边界与伦理审查'],
  },
  {
    slug: 'field',
    no: '03',
    name: '外勤管理部',
    en: 'Field Operations',
    tagline: '行动 · 调度 · 记录',
    blurb: '人类行为观察与未解问题登记，把问题留在现场。',
    mission: '离开书桌，进入人群、城市与日常：记录行为样本，登记尚未解决的问题，把田野里带回来的材料整理成可追踪的观察报告。',
    units: ['人类行为观察站', '未解决问题登记处'],
    art: '/home/dept-03.webp',
    accent: '#42745C',
    functions: ['行为观察报告', '未解问题登记', '现场讨论'],
  },
  {
    slug: 'paranormal',
    no: '04',
    name: '超自然分部',
    en: 'Paranormal Studies',
    tagline: '异常 · 现象 · 解析',
    blurb: '异常研究、反常识实验与荒诞创作，让不可能先发生一遍。',
    mission: '这里是档案馆最宽敞也最不守规矩的一层：异常现象、非常规科学、无用知识、反常识实验、平行假设与荒诞事务，都从各自的门进来，再在走廊里相遇。',
    units: ['异常现象调查局', '非常规科学研究所', '无用知识管理局', '反常识实验室', '平行假设研究室', '荒诞事务办公室'],
    art: '/home/dept-04.webp',
    accent: '#9B6E17',
    functions: ['荒诞创作档案', '反常识实验', '异常现象调查'],
  },
  {
    slug: 'special',
    no: '05',
    name: '特别调查部',
    en: 'Case Files',
    tagline: '专案 · 取证 · 溯源',
    blurb: '学术档案、失效理论与失败项目复盘，替旧问题留档。',
    mission: '专查旧案：学术档案、第零号档案、被推翻的理论、没有做完的项目。失败不是终点，而是回执；这里负责把回执钉进卷宗。',
    units: ['学术档案管理局', '第零号档案室', '失效理论回收站', '失败项目管理处'],
    art: '/home/dept-05.webp',
    accent: '#576B80',
    functions: ['学术档案专案', '失效理论回收', '失败项目复盘'],
  },
  {
    slug: 'machines',
    no: '06',
    name: '机器智能部',
    en: 'Intelligence Machines',
    tagline: '算法 · 训练 · 应用',
    blurb: '非人类智能研究与学术助手，把工具带进档案馆。',
    mission: '观察非人类智能如何阅读、写作与推理，维护站内学术助手与工具，把模型输出连同它的来源、边界与疑问一并归档。',
    units: ['非人类智能研究所'],
    art: '/home/dept-06.webp',
    accent: '#68528D',
    functions: ['机器智能研究', '学术助手', '工具与提示词档案'],
  },
]

export const DEPARTMENT_BY_SLUG: Record<DepartmentSlug, DepartmentDef> = Object.fromEntries(
  DEPARTMENTS.map((dept) => [dept.slug, dept]),
) as Record<DepartmentSlug, DepartmentDef>

export function departmentBySlug(slug: string): DepartmentDef | undefined {
  return DEPARTMENT_BY_SLUG[slug as DepartmentSlug]
}



/** 直属研究院：不在六部序列内，也不参与作品六部分派。 */
export interface AcademyDef {
  slug: 'academy'
  no: string
  name: string
  en: string
  tagline: string
  blurb: string
  mission: string
  duties: string[]
}

export const SPECIAL_ACADEMY: AcademyDef = {
  slug: 'academy',
  no: '院',
  name: '特别科学院',
  en: 'Special Academy',
  tagline: '跨部门 · 专题 · 长期研究',
  blurb: '开展跨部门专题及长期研究项目。',
  mission: '特别科学院直属六部之外，负责组织跨越部门边界的专题研究、长期研究项目与联合课题。这里只登记真实立项与公开成果，不设虚构的研究人员名单或成果。',
  duties: ['跨部门专题研究', '长期研究项目', '联合课题与公开成果'],
}

export type InstitutionDef = DepartmentDef | AcademyDef

export function institutionBySlug(slug: string): InstitutionDef | undefined {
  if (slug === SPECIAL_ACADEMY.slug) return SPECIAL_ACADEMY
  return departmentBySlug(slug)
}

export function isDepartment(def: InstitutionDef | undefined): def is DepartmentDef {
  return Boolean(def && 'units' in def)
}

export type ClassifiableWork = {
  id: number
  title: string
  short_title?: string | null
  abstract?: string | null
  discipline?: string | null
  tags?: string[] | null
  track?: string | null
  content_track?: string | null
  content_genre?: string | null
}

export type ClassifiableTopic = {
  id: number
  title: string
  excerpt?: string | null
  board_name?: string | null
  tags?: string[] | null
}

function textOf(parts: Array<string | null | undefined>): string {
  return parts.filter(Boolean).join(' ').toLowerCase()
}

function hasAny(text: string, words: RegExp): boolean {
  return words.test(text)
}

const MACHINE_RE = /人工智能|大模型|语言模型|机器学习|深度学习|神经网络|计算机|信息科学|编程|代码|算法|机器人|芯片|量子计算|开源|软件|数据科学|语言模型|gpt|deepseek|claude|豆包|ai\b|智能体|提示词|prompt|nlp|llm|4090|显卡|电脑|网站|系统/
const PARANORMAL_RE = /超自然|灵异|怪谈|诡异|荒诞|魔法|修仙|穿越|平行世界|平行宇宙|反常识|异常|未解之谜|不可思议|脑洞|胡扯|离谱|玄学|外星/
const FRONTIER_RE = /宇宙|星系|地外|外星|天体|天文|物理|化学|生命|生物|物种|生态|地质|海洋|气候|数学|统计|实验|粒子|量子|星球|演化|医学|神经科学|脑科学/
const STRATEGY_RE = /战略|未来|趋势|政策|治理|经济|管理|组织|制度|决策|规划|博弈|模型|研判|预判|风险|地缘|商业|市场|金融|教育|传播|舆论|社会结构|产业/
const FIELD_RE = /心理|情绪|行为|观察|访谈|田野|调查|群体|习惯|生活|社区|现象|体验|城市|职场|就业|青年|研究生|大学生|关系|家庭|文化观察|日常|田野调查/
const SPECIAL_RE = /档案|调查|复盘|失败|历史|文学|评论|考据|溯源|机密|专案|旧闻|人物|翻译|语言|哲学|书评|重读|佚文|手稿|遗产/
const FRONTIER_DISCIPLINES = new Set(['物理与宇宙学', '地球科学', '化学', '生命科学', '数学与统计', '生态与环境科学', '医学', '临床医学', '神经科学', '生物学', '机械工程', '交通运输工程'])
const STRATEGY_DISCIPLINES = new Set(['管理学', '经济学', '社会科学', '新闻传播学', '教育学', '法学'])
const FIELD_DISCIPLINES = new Set(['心理学', '社会学', '人类学', '艺术学', '体育学'])
const SPECIAL_DISCIPLINES = new Set(['人文与文化研究', '中国语言文学', '哲学', '历史学', '语言学', '外国语言文学', '考古学'])
const MACHINE_DISCIPLINES = new Set(['计算机科学', '信息科学', '人工智能', '软件工程'])

function normalizedTrack(work: ClassifiableWork): string {
  return String(work.track ?? work.content_track ?? '').toLowerCase()
}

/**
 * 把作品归入六部之一：
 * - 荒诞随笔、虚构、笑谈与明确的超自然题材进入 04 超自然分部；
 * - 其余作品按学科归属为主、标题/标签关键词为辅，均匀分散进 01/02/03/05/06，
 *   避免所有「荒诞写作」都被堆到同一个部门。
 */
export function departmentOfWork(work: ClassifiableWork): DepartmentSlug {
  const title = String(work.title ?? '')
  const titleText = textOf([title, work.short_title, work.discipline, ...(work.tags ?? [])])
  const titleAndGenre = textOf([titleText, work.content_genre])
  const track = normalizedTrack(work)
  const contentTrack = String(work.content_track ?? '').toLowerCase()
  const genre = String(work.content_genre ?? '').toLowerCase()
  const discipline = String(work.discipline ?? '').trim()

  const paranormalForm =
    genre === 'joke' ||
    genre === 'fiction' ||
    (track === 'essay' && contentTrack === 'absurd') ||
    hasAny(titleText, PARANORMAL_RE)
  if (paranormalForm) return 'paranormal'

  if (MACHINE_DISCIPLINES.has(discipline) || hasAny(titleAndGenre, MACHINE_RE)) return 'machines'
  if (FRONTIER_DISCIPLINES.has(discipline)) return 'frontier'
  if (STRATEGY_DISCIPLINES.has(discipline)) return 'strategy'
  if (FIELD_DISCIPLINES.has(discipline)) return 'field'
  if (SPECIAL_DISCIPLINES.has(discipline)) return 'special'

  if (hasAny(titleText, FRONTIER_RE)) return 'frontier'
  if (hasAny(titleText, STRATEGY_RE)) return 'strategy'
  if (hasAny(titleText, FIELD_RE)) return 'field'
  if (hasAny(titleText, SPECIAL_RE)) return 'special'
  if (track === 'absurd') return 'paranormal'
  // 兜底：未知材料送特别调查部建档，保证六部之外没有悬空内容。
  return 'special'
}

/** 按下属机构的职责关键词分派，确保同一部门里也能看出每条档案的落点。 */
export function unitOfWork(work: ClassifiableWork, department: DepartmentSlug = departmentOfWork(work)): string {
  const text = textOf([work.title, work.short_title, work.abstract, work.discipline, ...(work.tags ?? []), work.content_genre])
  switch (department) {
    case 'frontier':
      return hasAny(text, /地外|外星|宇宙|星球|天文|星系|外星人|飞碟|ufo/) ? '地外事务研究部' : '未知事物研究中心'
    case 'strategy':
      if (hasAny(text, /未来|趋势|预测|推演|规划|情景/)) return '未来事务办公室'
      if (hasAny(text, /边界|伦理|风险|审查|科技|规范/)) return '科学边界委员会'
      return '认知偏差监察室'
    case 'field':
      return hasAny(text, /未解|悬案|疑问|谜题|登记|问题清单/) ? '未解决问题登记处' : '人类行为观察站'
    case 'paranormal':
      if (hasAny(text, /无用|冷知识|百科|琐碎|杂学/)) return '无用知识管理局'
      if (hasAny(text, /反常识|悖论|反直觉|逆向/)) return '反常识实验室'
      if (hasAny(text, /平行|假设|假如|如果|另一种可能/)) return '平行假设研究室'
      if (hasAny(text, /异常|灵异|诡异|调查局|怪谈/)) return '异常现象调查局'
      if (hasAny(text, /非常规|不可能|奇想|异想/)) return '非常规科学研究所'
      return '荒诞事务办公室'
    case 'special':
      if (hasAny(text, /失败|复盘|项目|教训|中止/)) return '失败项目管理处'
      if (hasAny(text, /失效|理论|推翻|证伪|过时|回收/)) return '失效理论回收站'
      if (hasAny(text, /零号|佚名|旧档|残卷|手稿|尘封/)) return '第零号档案室'
      return '学术档案管理局'
    case 'machines':
      return '非人类智能研究所'
  }
}

/** 讨论区话题同样按部门分派；没有作品字段可依时，用标题、摘要与分区名判定。 */
export function departmentOfTopic(topic: ClassifiableTopic): DepartmentSlug {
  const text = textOf([topic.title, topic.excerpt, topic.board_name, ...(topic.tags ?? [])])
  if (hasAny(text, MACHINE_RE)) return 'machines'
  if (hasAny(text, PARANORMAL_RE) || hasAny(text, /荒诞|小说|故事|连载|虚构/)) return 'paranormal'
  if (hasAny(text, FRONTIER_RE)) return 'frontier'
  if (hasAny(text, STRATEGY_RE)) return 'strategy'
  if (hasAny(text, FIELD_RE)) return 'field'
  return 'special'
}

export function unitOfTopic(topic: ClassifiableTopic, department: DepartmentSlug = departmentOfTopic(topic)): string {
  return unitOfWork({ id: topic.id, title: topic.title, abstract: topic.excerpt, tags: topic.tags ?? [] }, department)
}
