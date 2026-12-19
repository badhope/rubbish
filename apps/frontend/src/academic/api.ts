import { api } from '@/lib/api'
import type {
  AcademicActivity,
  AcademicActivityDraft,
  AcademicActivityList,
  AcademicOverview,
  AcademicProject,
  AcademicProjectDraft,
  AcademicProjectList,
  AcademicReference,
  AcademicReferenceDraft,
  AcademicReferenceList,
  AcademicTask,
  AcademicTaskDraft,
  AcademicTaskList,
  CitationDraft,
  CitationResult,
  ReferenceStatus,
  TaskStatus,
} from './types'

const silent = { suppressProblemStatuses: [401, 403, 404, 422] as const }
const form = { handleErrorInForm: true } as const

export async function fetchAcademicOverview(month?: string): Promise<AcademicOverview> {
  return (
    await api.get<AcademicOverview>('/academic/overview', {
      ...silent,
      params: month ? { month } : undefined,
    })
  ).data
}

export async function fetchActivities(params: {
  month?: string
  project_id?: number
  kind?: string
}): Promise<AcademicActivityList> {
  const query: Record<string, string | number> = {}
  if (params.month) query.month = params.month
  if (params.project_id) query.project_id = params.project_id
  if (params.kind) query.kind = params.kind
  return (
    await api.get<AcademicActivityList>('/academic/activities', {
      ...silent,
      params: query,
    })
  ).data
}

export async function createActivity(draft: AcademicActivityDraft): Promise<AcademicActivity> {
  return (await api.post<AcademicActivity>('/academic/activities', draft, form)).data
}

export async function updateActivity(
  id: number,
  draft: AcademicActivityDraft,
): Promise<AcademicActivity> {
  return (await api.put<AcademicActivity>(`/academic/activities/${id}`, draft, form)).data
}

export async function deleteActivity(id: number): Promise<{ ok: boolean }> {
  return (await api.delete<{ ok: boolean }>(`/academic/activities/${id}`, form)).data
}

export async function fetchProjects(): Promise<AcademicProjectList> {
  return (await api.get<AcademicProjectList>('/academic/projects', silent)).data
}

export async function createProject(draft: AcademicProjectDraft): Promise<AcademicProject> {
  return (await api.post<AcademicProject>('/academic/projects', draft, form)).data
}

export async function updateProject(
  id: number,
  draft: AcademicProjectDraft,
): Promise<AcademicProject> {
  return (await api.put<AcademicProject>(`/academic/projects/${id}`, draft, form)).data
}

export async function deleteProject(id: number): Promise<{ ok: boolean }> {
  return (await api.delete<{ ok: boolean }>(`/academic/projects/${id}`, form)).data
}

export async function fetchTasks(params: {
  status?: 'all' | 'open' | 'done'
  project_id?: number
}): Promise<AcademicTaskList> {
  const query: Record<string, string | number> = {}
  if (params.status && params.status !== 'all') query.status = params.status
  if (params.project_id) query.project_id = params.project_id
  return (await api.get<AcademicTaskList>('/academic/tasks', { ...silent, params: query })).data
}

export async function createTask(draft: AcademicTaskDraft): Promise<AcademicTask> {
  return (await api.post<AcademicTask>('/academic/tasks', draft, form)).data
}

export async function updateTask(id: number, draft: AcademicTaskDraft): Promise<AcademicTask> {
  return (await api.put<AcademicTask>(`/academic/tasks/${id}`, draft, form)).data
}

export async function deleteTask(id: number): Promise<{ ok: boolean }> {
  return (await api.delete<{ ok: boolean }>(`/academic/tasks/${id}`, form)).data
}

export async function fetchReferences(params: {
  status?: ReferenceStatus | 'all'
  q?: string
  project_id?: number
}): Promise<AcademicReferenceList> {
  const query: Record<string, string | number> = {}
  if (params.status && params.status !== 'all') query.status = params.status
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.project_id) query.project_id = params.project_id
  return (
    await api.get<AcademicReferenceList>('/academic/references', { ...silent, params: query })
  ).data
}

export async function createReference(draft: AcademicReferenceDraft): Promise<AcademicReference> {
  return (await api.post<AcademicReference>('/academic/references', draft, form)).data
}

export async function updateReference(
  id: number,
  draft: AcademicReferenceDraft,
): Promise<AcademicReference> {
  return (await api.put<AcademicReference>(`/academic/references/${id}`, draft, form)).data
}

export async function deleteReference(id: number): Promise<{ ok: boolean }> {
  return (await api.delete<{ ok: boolean }>(`/academic/references/${id}`, form)).data
}

export async function formatCitation(draft: CitationDraft): Promise<CitationResult> {
  return (await api.post<CitationResult>('/academic/tools/citation', draft, form)).data
}

export async function updateTaskStatus(task: AcademicTask, status: TaskStatus): Promise<AcademicTask> {
  const draft: AcademicTaskDraft = {
    title: task.title,
    kind: task.kind,
    project_id: task.project_id,
    due_date: task.due_date,
    priority: task.priority,
    status,
    note: task.note,
  }
  return updateTask(task.id, draft)
}
