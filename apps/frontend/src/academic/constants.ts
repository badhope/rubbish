import type {
  ActivityKind,
  CitationStyle,
  ProjectKind,
  ProjectStage,
  ReferenceStatus,
  TaskKind,
  TaskPriority,
  TaskStatus,
} from './types'

export const ACTIVITY_KINDS: ActivityKind[] = [
  '阅读',
  '写作',
  '实验',
  '调研',
  '审稿',
  '组会',
  '投稿',
  '其他',
]

export const PROJECT_KINDS: ProjectKind[] = ['论文', '课题', '著作', '课程', '其他']

export const PROJECT_STAGES: ProjectStage[] = [
  '选题',
  '调研',
  '写作',
  '投稿',
  '修回',
  '已发表',
  '结项',
]

export const TASK_KINDS: TaskKind[] = [
  '投稿',
  '修回',
  '阅读',
  '写作',
  '审稿',
  '会议',
  '答辩',
  '其他',
]

export const TASK_PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: 'high', label: '优先' },
  { value: 'medium', label: '普通' },
  { value: 'low', label: '稍后' },
]

export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: 'todo', label: '待开始' },
  { value: 'doing', label: '进行中' },
  { value: 'done', label: '已完成' },
]

export const REFERENCE_STATUSES: { value: ReferenceStatus; label: string }[] = [
  { value: 'to_read', label: '待读' },
  { value: 'reading', label: '在读' },
  { value: 'read', label: '已读' },
  { value: 'cited', label: '已引用' },
]

export const CITATION_STYLES: { value: CitationStyle; label: string }[] = [
  { value: 'gbt7714', label: 'GB/T 7714' },
  { value: 'apa', label: 'APA 7' },
  { value: 'mla', label: 'MLA 9' },
]

export const SUBMISSION_CHECKLIST = [
  '研究问题、方法与结论在摘要和引言里前后一致',
  '图表编号、题注与正文引述一一对应，数据来源可追溯',
  '参考文献逐条核对，正文引用与文末列表没有缺漏',
  '伦理声明、利益冲突与基金信息按期刊要求填写',
  '数据与代码可用性声明写清楚获取方式或限制',
  '匿名审稿稿件已清除姓名、单位和致谢线索',
  '篇幅、格式、行号与补充材料符合投稿指南',
  '投稿信说明了研究贡献，并列出推荐或回避审稿人',
] as const
