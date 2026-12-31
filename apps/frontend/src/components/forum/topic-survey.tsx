import { useEffect, useState } from 'react'
import { Check, ClipboardList, Download } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { cn, downloadBlob, extractError, formatDateTime } from '@/lib/utils'

export interface SurveyQuestionData {
  id: string
  question: string
  options: string[]
  multiple: boolean
  show_if: { question_id: string; option_index: number } | null
  counts: number[]
  total_votes: number
}

export interface TopicSurveyData {
  questions: SurveyQuestionData[]
  anonymous: boolean
  expires_at: string | null
  closed: boolean
  total_respondents: number
  viewer_answers: Record<string, number[]>
}

function isVisible(question: SurveyQuestionData, answers: Record<string, number[]>): boolean {
  if (!question.show_if) return true
  return (answers[question.show_if.question_id] ?? []).includes(question.show_if.option_index)
}

/** F3 多题问卷：逐题作答、跳题逻辑、匿名/登录可配、结果条与 CSV 导出。 */
export function TopicSurvey({
  topicId,
  survey,
  isAuthenticated,
}: {
  topicId: number
  survey: TopicSurveyData
  isAuthenticated: boolean
}) {
  const qc = useQueryClient()
  const [answers, setAnswers] = useState<Record<string, number[]>>(survey.viewer_answers ?? {})
  const [results, setResults] = useState(survey)
  const [exporting, setExporting] = useState(false)
  const [justSubmitted, setJustSubmitted] = useState(false)

  useEffect(() => {
    setResults(survey)
    setAnswers((prev) => {
      const incoming = survey.viewer_answers ?? {}
      // 匿名问卷提交后刷新详情时服务端拿不到 viewer_answers：保留本地答卷，跳题结果不收起。
      if (Object.keys(incoming).length === 0 && survey.anonymous && Object.keys(prev).length > 0) {
        return prev
      }
      return incoming
    })
  }, [survey])

  const voteMut = useMutation({
    mutationFn: async (payload: Record<string, number[]>) =>
      (
        await api.post<TopicSurveyData>(`/forum/topics/${topicId}/survey/vote`, {
          answers: payload,
        })
      ).data,
    onSuccess: (data) => {
      setResults(data)
      // 匿名答卷服务端不返回 viewer_answers，保留本地选择，避免提交后跳题答案被收起。
      setAnswers((prev) =>
        Object.keys(data.viewer_answers ?? {}).length > 0 ? data.viewer_answers : prev,
      )
      setJustSubmitted(true)
      toast.success('问卷已提交')
      void qc.invalidateQueries({ queryKey: ['forum', 'topic', topicId] })
    },
    onError: (err) => toast.error(extractError(err, '提交失败，请稍后再试')),
  })

  const canVote = !results.closed && (results.anonymous || isAuthenticated) && !voteMut.isPending
  const visibleQuestions = results.questions.filter((q) => isVisible(q, answers))
  const answeredCount = visibleQuestions.filter((q) => (answers[q.id] ?? []).length > 0).length
  const voted =
    justSubmitted || Object.values(results.viewer_answers ?? {}).some((list) => list.length > 0)

  const choose = (question: SurveyQuestionData, index: number) => {
    if (!canVote) return
    setAnswers((prev) => {
      const current = prev[question.id] ?? []
      if (question.multiple) {
        return {
          ...prev,
          [question.id]: current.includes(index)
            ? current.filter((item) => item !== index)
            : [...current, index],
        }
      }
      return { ...prev, [question.id]: [index] }
    })
  }

  const submit = () => {
    const payload: Record<string, number[]> = {}
    for (const question of visibleQuestions) {
      const picked = answers[question.id] ?? []
      if (picked.length === 0) {
        toast.error(`请先回答：${question.question}`)
        return
      }
      payload[question.id] = picked
    }
    voteMut.mutate(payload)
  }

  const exportCsv = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const res = await api.get<Blob>(`/forum/topics/${topicId}/survey/export`, {
        responseType: 'blob',
      })
      downloadBlob(res.data, res.headers['content-disposition'] ?? '', `survey-${topicId}-results.csv`)
    } catch (err) {
      toast.error(extractError(err, '导出失败：仅作者或版主可以导出'))
    } finally {
      setExporting(false)
    }
  }

  return (
    <section
      className="rounded-2xl border border-primary/20 bg-primary/[0.035] p-4"
      aria-label="主题问卷"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
          <ClipboardList className="h-3 w-3" aria-hidden="true" />
          问卷 · {results.questions.length} 题
        </span>
        <span className="text-[11px] text-muted-foreground">
          {results.anonymous ? '可匿名作答' : '需登录作答'} · {results.total_respondents} 人已答
        </span>
        {results.closed ? (
          <span className="text-[11px] text-muted-foreground">已截止</span>
        ) : results.expires_at ? (
          <span className="text-[11px] text-muted-foreground">
            截止 {formatDateTime(results.expires_at)}
          </span>
        ) : null}
        {isAuthenticated ? (
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={exporting}
            className="ml-auto inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground disabled:opacity-50"
          >
            <Download className="h-3 w-3" /> {exporting ? '导出中…' : '导出 CSV'}
          </button>
        ) : null}
      </div>

      <div className="mt-3 space-y-4">
        {visibleQuestions.map((question, qIndex) => {
          const selected =
            (qIndex < results.questions.length ? answers[question.id] : []) ?? []
          const total = Math.max(
            question.total_votes,
            question.counts.reduce((sum, value) => sum + value, 0),
          )
          return (
            <fieldset key={question.id} className="space-y-2">
              <legend className="text-[14px] font-semibold leading-6">
                {qIndex + 1}. {question.question}
                <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                  {question.multiple ? '（多选）' : '（单选）'}
                </span>
              </legend>
              <ul className="space-y-1.5">
                {question.options.map((option, index) => {
                  const count = question.counts[index] ?? 0
                  const percent = total > 0 ? Math.round((count / total) * 100) : 0
                  const picked = selected.includes(index)
                  return (
                    <li key={`${question.id}-${index}`}>
                      <button
                        type="button"
                        disabled={!canVote}
                        aria-pressed={picked}
                        onClick={() => choose(question, index)}
                        className={cn(
                          'relative block w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                          picked
                            ? 'border-primary/50 bg-primary/[0.08]'
                            : 'border-border/70 bg-background/70 hover:border-primary/40',
                          !canVote && 'cursor-default',
                        )}
                      >
                        <span
                          className="absolute inset-y-0 left-0 bg-primary/[0.10]"
                          style={{ width: `${percent}%` }}
                          aria-hidden="true"
                        />
                        <span className="relative flex items-center gap-2">
                          {question.multiple ? (
                            <span
                              className={cn(
                                'grid h-4 w-4 shrink-0 place-items-center rounded border',
                                picked
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-border',
                              )}
                              aria-hidden="true"
                            >
                              {picked ? <Check className="h-3 w-3" /> : null}
                            </span>
                          ) : (
                            <span
                              className={cn(
                                'h-3 w-3 shrink-0 rounded-full border',
                                picked ? 'border-4 border-primary' : 'border-border',
                              )}
                              aria-hidden="true"
                            />
                          )}
                          <span className="min-w-0 flex-1 break-words font-medium">{option}</span>
                          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                            {count} 票 · {percent}%
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </fieldset>
          )
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          已答 {answeredCount}/{visibleQuestions.length} 题
          {voted ? ' · 你已提交，可修改后重交' : ''}
        </span>
        {canVote ? (
          <button
            type="button"
            onClick={submit}
            disabled={
              voteMut.isPending ||
              visibleQuestions.length === 0 ||
              visibleQuestions.some((q) => (answers[q.id] ?? []).length === 0)
            }
            className="rounded-full bg-primary px-3 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
          >
            {voteMut.isPending ? '提交中…' : voted ? '更新答卷' : '提交问卷'}
          </button>
        ) : !isAuthenticated && !results.anonymous && !results.closed ? (
          <span>登录后可作答</span>
        ) : null}
      </div>
    </section>
  )
}
