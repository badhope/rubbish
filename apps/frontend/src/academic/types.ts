export type AcademicView =
  | 'assistant'
  | 'overview'
  | 'log'
  | 'projects'
  | 'tasks'
  | 'library'
  | 'tools'
  | 'settings'

export type ActivityKind =
  | '阅读'
  | '写作'
  | '实验'
  | '调研'
  | '审稿'
  | '组会'
  | '投稿'
  | '其他'

export type ProjectKind = '论文' | '课题' | '著作' | '课程' | '其他'

export type ProjectStage = '选题' | '调研' | '写作' | '投稿' | '修回' | '已发表' | '结项'

export type TaskKind = '投稿' | '修回' | '阅读' | '写作' | '审稿' | '会议' | '答辩' | '其他'

export type TaskPriority = 'high' | 'medium' | 'low'

export type TaskStatus = 'todo' | 'doing' | 'done'

export type ReferenceStatus = 'to_read' | 'reading' | 'read' | 'cited'

export type CitationStyle = 'gbt7714' | 'apa' | 'mla'

export interface AcademicSummary {
  minutes: number
  words: number
  refs: number
  count: number
}

export interface AcademicActivity {
  id: number
  project_id: number | null
  date: string
  title: string
  kind: ActivityKind
  minutes: number
  words: number
  refs: number
  note: string | null
  created_at: string
  updated_at: string
}

export interface AcademicActivityDraft {
  date: string
  title: string
  kind: ActivityKind
  project_id: number | null
  minutes: number
  words: number
  refs: number
  note: string | null
}

export interface AcademicTrendPoint {
  month: string
  minutes: number
  words: number
  refs: number
  count: number
}

export interface AcademicKindSlice {
  kind: string
  minutes: number
  words: number
  count: number
  share: number
}

export interface AcademicProject {
  id: number
  title: string
  field: string
  kind: ProjectKind
  stage: ProjectStage
  progress: number
  due_date: string | null
  created_at: string
  updated_at: string
}

export interface AcademicProjectDraft {
  title: string
  field: string
  kind: ProjectKind
  stage: ProjectStage
  progress: number
  due_date: string | null
}

export interface AcademicTask {
  id: number
  project_id: number | null
  title: string
  kind: TaskKind
  due_date: string | null
  priority: TaskPriority
  status: TaskStatus
  note: string | null
  created_at: string
  updated_at: string
}

export interface AcademicTaskDraft {
  title: string
  kind: TaskKind
  project_id: number | null
  due_date: string | null
  priority: TaskPriority
  status: TaskStatus
  note: string | null
}

export interface TaskStats {
  todo: number
  doing: number
  done: number
  overdue: number
}

export interface AcademicReference {
  id: number
  project_id: number | null
  title: string
  authors: string
  venue: string
  year: number | null
  doi: string | null
  url: string | null
  status: ReferenceStatus
  rating: number | null
  notes: string | null
  tags: string | null
  created_at: string
  updated_at: string
}

export interface AcademicReferenceDraft {
  title: string
  authors: string
  venue: string
  year: number | null
  doi: string | null
  url: string | null
  status: ReferenceStatus
  project_id: number | null
  rating: number | null
  notes: string | null
  tags: string | null
}

export interface LibraryStats {
  total: number
  to_read: number
  reading: number
  read: number
  cited: number
}

export interface RhythmStats {
  streak_days: number
  week_minutes: number
  week_words: number
  week_count: number
  active_days: number
}

export interface AcademicOverview {
  month: string
  totals: AcademicSummary
  monthly: AcademicSummary
  trend: AcademicTrendPoint[]
  kinds: AcademicKindSlice[]
  projects: AcademicProject[]
  tasks: AcademicTask[]
  recent: AcademicActivity[]
  library: LibraryStats
  task_stats: TaskStats
  rhythm: RhythmStats
}

export interface AcademicActivityList {
  items: AcademicActivity[]
  total: number
  summary: AcademicSummary
}

export interface AcademicProjectList {
  items: AcademicProject[]
  total: number
}

export interface AcademicTaskList {
  items: AcademicTask[]
  total: number
  stats: TaskStats
}

export interface AcademicReferenceList {
  items: AcademicReference[]
  total: number
  stats: LibraryStats
}

export interface CitationDraft {
  style: CitationStyle
  title: string
  authors: string
  venue: string
  year: number | null
  doi: string
  url: string
}

export interface CitationResult {
  style: CitationStyle
  style_label: string
  citation: string
}
