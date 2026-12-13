import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { CircleHelp, Loader2, PenLine, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { extractError } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type SignalKind = 'want' | 'claim'

const COPY: Record<
  SignalKind,
  {
    icon: LucideIcon
    zh: { idle: string; active: string; aria: string; ariaActive: string; on: string; off: string; fail: string }
    en: { idle: string; active: string; aria: string; ariaActive: string; on: string; off: string; fail: string }
  }
> = {
  want: {
    icon: CircleHelp,
    zh: {
      idle: '同问',
      active: '已同问',
      aria: '同问这个问题',
      ariaActive: '取消同问',
      on: '已同问，作者会收到一次提醒',
      off: '已取消同问',
      fail: '同问没有成功',
    },
    en: {
      idle: 'Also wondering',
      active: 'Also wondering',
      aria: 'Also wondering about this question',
      ariaActive: 'Withdraw “also wondering”',
      on: 'Added. The author is notified once.',
      off: 'Withdrawn',
      fail: 'Could not add your signal',
    },
  },
  claim: {
    icon: PenLine,
    zh: {
      idle: '我来写',
      active: '已认领',
      aria: '认领这个问题，试着写一篇',
      ariaActive: '取消认领',
      on: '已认领，作者会收到一次提醒',
      off: '已取消认领',
      fail: '认领没有成功',
    },
    en: {
      idle: "I'll write",
      active: 'Claimed',
      aria: 'Claim this question and try to write it',
      ariaActive: 'Withdraw claim',
      on: 'Claimed. The author is notified once.',
      off: 'Claim withdrawn',
      fail: 'Could not claim this question',
    },
  },
}

/**
 * 问题专属的轻量表态：同问 / 我来写。
 *
 * 两者都不是“投票”，而是给作者和后来者看的参与信号：
 * - 同问：这个问题不只我一个人在意；
 * - 我来写：有人愿意接棒，但不必先交出一篇长文。
 *
 * 点击后先乐观更新，失败再回滚；服务端仍按问题去重通知作者一次。
 */
export function QuestionSignalButton({
  kind,
  topicId,
  count,
  active: initialActive,
  className,
}: {
  kind: SignalKind
  topicId: number
  count: number
  active: boolean
  className?: string
}) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { isAuthenticated } = useAuth()
  const en = useLang() === 'en'
  const copy = COPY[kind][en ? 'en' : 'zh']
  const Icon = COPY[kind].icon
  const [state, setState] = useState({ count, active: initialActive })

  const mutation = useMutation({
    mutationFn: async () =>
      (
        await api.post('/forum/reactions/toggle', {
          target_type: 'topic',
          target_id: topicId,
          kind,
        })
      ).data as { active: boolean; counts?: Record<string, number> },
    onMutate: () => {
      const previous = state
      setState((prev) => ({
        active: !prev.active,
        count: Math.max(0, prev.count + (prev.active ? -1 : 1)),
      }))
      return { previous }
    },
    onError: (err, _variables, context) => {
      if (context?.previous) setState(context.previous)
      toast.error(extractError(err, copy.fail))
    },
    onSuccess: (data) => {
      setState((prev) => ({
        count: data.counts?.[kind] ?? Math.max(0, prev.count + (data.active ? 1 : -1)),
        active: data.active,
      }))
      toast.success(data.active ? copy.on : copy.off)
    },
    onSettled: () => {
      // 列表和详情各自缓存：一次点击后都回到服务端的真实计数。
      void qc.invalidateQueries({ queryKey: ['forum'] })
      void qc.invalidateQueries({ queryKey: ['small-questions'] })
    },
  })

  return (
    <button
      type="button"
      aria-pressed={state.active}
      aria-label={state.active ? copy.ariaActive : copy.aria}
      disabled={mutation.isPending}
      data-pending={mutation.isPending ? 'true' : undefined}
      data-active={state.active ? 'true' : undefined}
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
        'forum-signal inline-flex min-h-7 items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors disabled:opacity-60',
        kind === 'want' ? 'forum-want' : 'forum-claim',
        state.active
          ? kind === 'want'
            ? 'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-200'
            : 'border-emerald-600/35 bg-emerald-600/10 text-emerald-800 dark:text-emerald-200'
          : kind === 'want'
            ? 'border-transparent text-muted-foreground hover:border-amber-500/30 hover:bg-amber-500/8 hover:text-amber-800 dark:hover:text-amber-200'
            : 'border-transparent text-muted-foreground hover:border-emerald-600/30 hover:bg-emerald-600/8 hover:text-emerald-800 dark:hover:text-emerald-200',
        className,
      )}
    >
      {mutation.isPending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {state.count > 0 ? <span className="tabular-nums">{state.count}</span> : null}
      {state.active ? copy.active : copy.idle}
    </button>
  )
}
