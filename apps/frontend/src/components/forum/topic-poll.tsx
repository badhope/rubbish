import { useEffect, useState } from 'react'
import { BarChart3, Check } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { cn, extractError, formatDateTime } from '@/lib/utils'

export interface TopicPollData {
  question: string
  options: string[]
  multiple: boolean
  expires_at: string | null
  results: number[]
  total_votes: number
  viewer_votes: number[]
  closed: boolean
}

/** 论坛主题投票：登录可投，单选/多选，结果实时显示比例条。 */
export function TopicPoll({
  topicId,
  poll,
  isAuthenticated,
}: {
  topicId: number
  poll: TopicPollData
  isAuthenticated: boolean
}) {
  const qc = useQueryClient()
  const [selected, setSelected] = useState<number[]>(poll.viewer_votes ?? [])
  const [results, setResults] = useState(poll)

  useEffect(() => {
    setSelected(poll.viewer_votes ?? [])
    setResults(poll)
  }, [poll])

  const voteMut = useMutation({
    mutationFn: async (indices: number[]) =>
      (
        await api.post<TopicPollData>(`/forum/topics/${topicId}/poll/vote`, {
          option_indices: indices,
        })
      ).data,
    onSuccess: (data) => {
      setResults(data)
      setSelected(data.viewer_votes ?? [])
      toast.success('投票已记录')
      void qc.invalidateQueries({ queryKey: ['forum', 'topic', topicId] })
    },
    onError: (err) => toast.error(extractError(err, '投票失败，请稍后再试')),
  })

  const canVote = isAuthenticated && !results.closed && !voteMut.isPending
  const total = Math.max(results.total_votes, results.results.reduce((sum, value) => sum + value, 0))
  const voted = (results.viewer_votes ?? []).length > 0

  const choose = (index: number) => {
    if (!canVote) return
    if (results.multiple) {
      setSelected((prev) =>
        prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index],
      )
    } else {
      setSelected([index])
      voteMut.mutate([index])
    }
  }

  return (
    <section
      className="rounded-2xl border border-primary/20 bg-primary/[0.035] p-4"
      aria-label="主题投票"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
          <BarChart3 className="h-3 w-3" aria-hidden="true" />
          投票 · {results.multiple ? '多选' : '单选'}
        </span>
        {results.closed ? (
          <span className="text-[11px] text-muted-foreground">已截止</span>
        ) : results.expires_at ? (
          <span className="text-[11px] text-muted-foreground">
            截止 {formatDateTime(results.expires_at)}
          </span>
        ) : null}
      </div>
      <h3 className="mt-2 text-[15px] font-semibold leading-6">{results.question}</h3>

      <ul className="mt-3 space-y-2">
        {results.options.map((option, index) => {
          const count = results.results[index] ?? 0
          const percent = total > 0 ? Math.round((count / total) * 100) : 0
          const picked =
            results.multiple ? selected.includes(index) : (results.viewer_votes ?? []).includes(index)
          return (
            <li key={`${index}-${option}`}>
              <button
                type="button"
                disabled={!canVote}
                aria-pressed={picked}
                onClick={() => choose(index)}
                className={cn(
                  'relative block w-full overflow-hidden rounded-lg border px-3 py-2.5 text-left text-sm transition-colors',
                  picked
                    ? 'border-primary/50 bg-primary/[0.08]'
                    : 'border-border/70 bg-background/70 hover:border-primary/40',
                  !canVote && 'cursor-default',
                )}
              >
                <span
                  className="absolute inset-y-0 left-0 bg-primary/[0.10] transition-[width] duration-300"
                  style={{ width: `${percent}%` }}
                  aria-hidden="true"
                />
                <span className="relative flex items-center gap-2">
                  {results.multiple ? (
                    <span
                      className={cn(
                        'grid h-4 w-4 shrink-0 place-items-center rounded border',
                        picked ? 'border-primary bg-primary text-primary-foreground' : 'border-border',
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

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          共 {total} 票{voted ? ' · 你已投票，可重新选择' : ''}
        </span>
        {results.multiple ? (
          <button
            type="button"
            disabled={!canVote || selected.length === 0}
            onClick={() => voteMut.mutate(selected)}
            className="rounded-full bg-primary px-3 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
          >
            {voteMut.isPending ? '提交中…' : '提交投票'}
          </button>
        ) : null}
        {!isAuthenticated && !results.closed ? <span>登录后可参与投票</span> : null}
      </div>
    </section>
  )
}
