/**
 * 作品主题配置。
 *
 * 研究长文、荒诞写作、自由创作只是作品的主题分类（决定版式与是否送评审），
 * 不是三条独立投稿线路；发布页只展示一个作品表单，主题在编辑区顶部直接选择。
 * `type` / `paperKind` 是后端现有的投稿协议字段，不要在界面里散写魔法值。
 */
export type WorkThemeTypeValue = 'paper' | 'tutorial' | 'book' | 'dataset'
export type WorkThemePaperKind = 'serious' | 'absurd'

export interface WorkTheme {
  id: string
  /** 作品主题名，同时作为内容分类与标签展示。 */
  label: string
  summary: string
  description: string
  type: WorkThemeTypeValue
  paperKind: WorkThemePaperKind
  /** 该主题直接公开，不进入编辑评审。 */
  direct: boolean
}

export const WORK_THEMES: WorkTheme[] = [
  {
    id: 'research',
    label: '研究长文',
    summary: '把真问题写实，材料能对上，论证走完',
    description:
      '适合论文、研究报告与方法复盘。按研究骨架排版，提交后进入编辑初审，并自动派给合格审稿人互评；命题与材料必须经得起追问。',
    type: 'paper',
    paperKind: 'serious',
    direct: false,
  },
  {
    id: 'absurd',
    label: '荒诞写作',
    summary: '用正经文章格式，论证一个荒诞命题',
    description:
      '适合以论文格式写荒诞命题、反讽或思想实验。格式与研究长文一致，同样进入编辑初审与互评；允许命题本身是荒诞的。',
    type: 'paper',
    paperKind: 'absurd',
    direct: false,
  },
  {
    id: 'free',
    label: '自由创作',
    summary: '小说、随笔、评论、指南、吐槽，不套研究骨架',
    description:
      '适合小说、散文、评论、教程、吐槽与实验性写作。不要求摘要、关键词或参考文献，按创作版式直接发布。',
    type: 'tutorial',
    paperKind: 'serious',
    direct: true,
  },
]

export function workThemeId(type: string, paperKind: string): string {
  if (type === 'tutorial') return 'free'
  return paperKind === 'absurd' ? 'absurd' : 'research'
}

export function findWorkTheme(id: string): WorkTheme {
  return WORK_THEMES.find((theme) => theme.id === id) ?? WORK_THEMES[0]
}

export function workThemeLabel(type: string, paperKind: string): string {
  return findWorkTheme(workThemeId(type, paperKind)).label
}