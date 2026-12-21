import { Masthead } from '@/components/layout/masthead'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CalendarRange, CheckCircle2, MessageSquare, Users } from 'lucide-react'

import { api } from '@/lib/api'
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
  starts_at: string
  ends_at: string
  host_name?: string | null
  question_count: number
  questions: RoundtableQuestion[]
}

export const Route = createFileRoute('/roundtables/$roundtableId')({
  component: RoundtableDetailPage,
})

function RoundtableDetailPage() {
  const { roundtableId } = Route.useParams()
  const q = useQuery({
    queryKey: ['roundtables', roundtableId],
    queryFn: async () => (await api.get<Roundtable>(`/roundtables/${roundtableId}`)).data,
  })

  if (q.isLoading) return <div className="mx-auto max-w-3xl px-4 py-10"><LoadingSkeleton rows={4} /></div>
  if (q.isError || !q.data) {
    return <div className="mx-auto max-w-3xl px-4 py-10"><ErrorState message="圆桌没加载出来或已结束" onRetry={() => void q.refetch()} /></div>
  }
  const r = q.data
  const s = new Date(r.starts_at).toLocaleDateString('zh-CN')
  const e = new Date(r.ends_at).toLocaleDateString('zh-CN')

  return (
    <>
    {/* Strata: a thin board with only the place row, so a question opened from a link still says where it lives. */}
    <Masthead className="detail-board" />
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-10">
      <Link to="/roundtables" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> 全部圆桌
      </Link>

      <article className="mt-4 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary">
            <Users className="h-3.5 w-3.5" /> 圆桌
          </span>
          <span className="inline-flex items-center gap-1"><CalendarRange className="h-3.5 w-3.5" />{s} – {e}</span>
          {r.host_name ? <span>主持人 · {r.host_name}</span> : null}
        </div>
        <h1 className="mt-3 text-2xl font-bold leading-snug tracking-tight sm:text-[28px]">{r.title}</h1>
        <p className="mt-4 whitespace-pre-wrap text-[15px] leading-relaxed text-foreground/90">{r.intro}</p>
      </article>

      <section className="mt-6" aria-label="圆桌问题">
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">这一桌的问题（{r.questions.length}）</h2>
        {r.questions.length === 0 ? (
          <EmptyState title="问题暂时不可见" description="问题可能已被删除。" />
        ) : (
          <ol className="space-y-2.5">
            {r.questions.map((question, i) => (
              <li key={question.id}>
                <Link
                  to="/qa/$questionId"
                  params={{ questionId: String(question.id) }}
                  className="group flex items-start gap-3 rounded-2xl border bg-card p-4 transition hover:border-primary/35 hover:bg-muted/20"
                >
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-semibold text-muted-foreground">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-snug group-hover:text-primary">{question.title}</span>
                    <span className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" />{question.answer_count} 个回答</span>
                      {question.accepted_reply_id ? (
                        <span className="inline-flex items-center gap-1 text-primary"><CheckCircle2 className="h-3.5 w-3.5" />已解决</span>
                      ) : null}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
    </>
  )
}
