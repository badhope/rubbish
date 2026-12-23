import { useState, type CSSProperties, type FormEvent } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarRange, CheckCircle2, MessagesSquare, Minus, Plus, Users } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { extractError } from '@/lib/utils'
import { Masthead } from '@/components/layout/masthead'
import { Button } from '@/components/ui/button'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'

interface RoundtableQuestion {
  id: number
  title: string
  answer_count: number
  accepted_reply_id?: number | null
}
interface Roundtable {
  id: number
  title: string
  intro: string
  status: string
  starts_at: string
  ends_at: string
  host_name?: string | null
  question_count: number
  questions: RoundtableQuestion[]
}
interface QaQuestion {
  id: number
  title: string
  answer_count?: number
  reply_count: number
}

export const Route = createFileRoute('/roundtables/')({
  component: RoundtablesPage,
})

function dateDays(a: string, b: string): string {
  const s = new Date(a).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
  const e = new Date(b).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
  return `${s} – ${e}`
}

function RoundtablesPage() {
  const authed = useAuthStore((s) => Boolean(s.user))
  const qc = useQueryClient()
  const [composing, setComposing] = useState(false)
  const [title, setTitle] = useState('')
  const [intro, setIntro] = useState('')
  const [days, setDays] = useState(7)
  const [picked, setPicked] = useState<number[]>([])

  const listQ = useQuery({
    queryKey: ['roundtables'],
    queryFn: async () => (await api.get<Roundtable[]>('/roundtables')).data,
    staleTime: 30_000,
  })
  const questionsQ = useQuery({
    queryKey: ['roundtables', 'candidate-questions'],
    enabled: composing,
    queryFn: async () =>
      (
        await api.get<{ data: QaQuestion[] }>('/forum/topics', {
          params: { kind: 'question', sort: 'hot', page_size: 50 },
        })
      ).data.data ?? [],
  })

  const createMut = useMutation({
    mutationFn: async () =>
      (
        await api.post('/roundtables', {
          title: title.trim(),
          intro: intro.trim(),
          question_ids: picked,
          days,
        })
      ).data as Roundtable,
    onSuccess: (data) => {
      toast.success(data.status === 'published' ? '圆桌已发布' : '圆桌申请已提交，等待站务发布')
      setTitle('')
      setIntro('')
      setPicked([])
      setComposing(false)
      void qc.invalidateQueries({ queryKey: ['roundtables'] })
    },
    onError: (err) => toast.error(extractError(err, '提交没成功')),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    createMut.mutate()
  }

  const toggle = (id: number) => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 20 ? prev : [...prev, id]))
  }

  const rows = listQ.data ?? []

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-7 sm:py-10">
      <Masthead
        title="圆桌"
        note="围绕一个话题，选 5～20 个问题，开放 7～14 天。把散落的问题收成一桌，等人来答。"
        actions={
          authed ? (
            <Button size="sm" variant={composing ? 'outline' : 'default'} aria-expanded={composing} className="rounded-full gap-1.5" onClick={() => setComposing((v) => !v)}>
              {composing ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {composing ? '收起' : '发起圆桌'}
            </Button>
          ) : null
        }
      />

      {composing && authed ? (
        <form onSubmit={submit} className="mb-6 space-y-3 rounded-2xl border bg-card p-4">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder="圆桌标题，例如：我们怎样读一篇论文"
            className="min-h-10 w-full rounded-xl border border-border/70 bg-muted/20 px-3.5 text-sm outline-none focus:border-primary/40 focus:bg-background"
          />
          <textarea
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
            maxLength={3000}
            rows={3}
            placeholder="引子：为什么做这个圆桌，希望人们带着什么问题来聊（至少 20 字）。"
            className="w-full resize-y rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2.5 text-sm leading-relaxed outline-none focus:border-primary/40 focus:bg-background"
          />
          <div className="flex items-center gap-2 text-sm">
            <CalendarRange className="h-4 w-4 text-muted-foreground" />
            开放
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border border-border/70 bg-background px-2 py-1 text-sm">
              {[7, 10, 14].map((d) => (
                <option key={d} value={d}>{d} 天</option>
              ))}
            </select>
            <span className="ml-auto text-xs text-muted-foreground">已选 {picked.length}/20（至少 5 个）</span>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">选择问题</p>
            {questionsQ.isLoading ? (
              <p className="text-xs text-muted-foreground">问题加载中…</p>
            ) : (questionsQ.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">还没有可以选的问题，先去讨论问答里提几个。</p>
            ) : (
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-border/60 p-2">
                {(questionsQ.data ?? []).map((q) => {
                  const on = picked.includes(q.id)
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => toggle(q.id)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition ${on ? 'bg-primary/10 text-primary' : 'hover:bg-muted/50'}`}
                    >
                      {on ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <span className="h-4 w-4 shrink-0 rounded-full border" />}
                      <span className="min-w-0 flex-1 truncate">{q.title}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setComposing(false)}>取消</Button>
            <Button type="submit" size="sm" disabled={createMut.isPending || title.trim().length < 4 || intro.trim().length < 20 || picked.length < 5 || picked.length > 20}>
              {createMut.isPending ? '提交中…' : '提交圆桌'}
            </Button>
          </div>
        </form>
      ) : null}

      {listQ.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : listQ.isError ? (
        <ErrorState message="圆桌没加载出来" onRetry={() => void listQ.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="现在没有进行中的圆桌"
          description="发起第一场圆桌，挑几个真正值得一起想的问题。"
        />
      ) : (
        <ul className="space-y-4">
          {rows.map((r, i) => (
            <li key={r.id} className="motion-reveal" data-reveal="up" style={{ '--motion-delay': `${Math.min(i * 50, 200)}ms` } as CSSProperties}>
              <Link to="/roundtables/$roundtableId" params={{ roundtableId: String(r.id) }} className="block rounded-2xl border bg-card p-5 transition hover:border-primary/35 hover:bg-muted/20">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary">
                    <Users className="h-3.5 w-3.5" /> 圆桌
                  </span>
                  <span className="inline-flex items-center gap-1"><CalendarRange className="h-3.5 w-3.5" />{dateDays(r.starts_at, r.ends_at)}</span>
                  <span className="inline-flex items-center gap-1"><MessagesSquare className="h-3.5 w-3.5" />{r.question_count} 个问题</span>
                  {r.host_name ? <span>主持人 · {r.host_name}</span> : null}
                </div>
                <h2 className="mt-2 text-lg font-semibold leading-snug tracking-tight">{r.title}</h2>
                <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{r.intro}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
