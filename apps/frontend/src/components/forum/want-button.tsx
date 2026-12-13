import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { CircleHelp } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { extractError } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { cn } from '@/lib/utils'

/**
 * 「同问」不要求先点进帖子。
 *
 * 服务端只允许把 want 点给 question；通知侧按问题去重，作者只会被提醒一次。
 * 列表和栏目页共用这一个按钮，避免两处对“已同问”的判断走偏。
 */
export function WantButton({
  topicId,
  count,
  active: initialActive,
  className,
}: {
  topicId: number
  count: number
  active: boolean
  className?: string
}) {
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const [state, setState] = useState({ count, active: initialActive })
  const mutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/forum/reactions/toggle', {
          target_type: 'topic',
          target_id: topicId,
          kind: 'want',
        })
      ).data as { active: boolean; counts?: Record<string, number> },
    onSuccess: (data) => {
      setState((prev) => ({
        count: data.counts?.want ?? Math.max(0, prev.count + (data.active ? 1 : -1)),
        active: data.active,
      }))
      toast.success(data.active ? '已同问，作者会收到一次提醒' : '已取消同问')
    },
    onError: (err) => toast.error(extractError(err, '同问没有成功')),
  })

  return (
    <button
      type="button"
      aria-pressed={state.active}
      aria-label={state.active ? '取消同问' : '同问这个问题'}
      disabled={mutation.isPending}
      onClick={() => {
        if (!isAuthenticated) {
          void navigate({
            to: '/login',
            search: { redirect: window.location.pathname + window.location.search },
          })
          return
        }
        mutation.mutate()
      }}
      className={cn(
        'forum-want inline-flex min-h-7 items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors disabled:opacity-60',
        state.active
          ? 'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-200'
          : 'border-transparent text-muted-foreground hover:border-amber-500/30 hover:bg-amber-500/8 hover:text-amber-800 dark:hover:text-amber-200',
        className,
      )}
    >
      <CircleHelp className="h-3.5 w-3.5" />
      {state.count > 0 ? <span className="tabular-nums">{state.count}</span> : null}
      同问
    </button>
  )
}
