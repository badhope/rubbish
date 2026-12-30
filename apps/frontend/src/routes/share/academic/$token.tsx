import { useEffect, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, Clock3, Loader2, LockKeyhole } from 'lucide-react'

import { MarkdownContent } from '@/components/common/markdown-content'
import { fetchPublicShare, type SharedConversation } from '@/academic/agentApi'

export const Route = createFileRoute('/share/academic/$token')({
  component: SharedAcademicConversationPage,
})

function SharedAcademicConversationPage() {
  const { token } = Route.useParams()
  const [data, setData] = useState<SharedConversation | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    fetchPublicShare(token)
      .then((res) => {
        if (alive) setData(res)
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : '分享不存在或已失效')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [token])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> 返回 SI6 首页
      </Link>

      {loading ? (
        <div className="flex items-center gap-2 py-20 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> 正在打开只读分享…
        </div>
      ) : error || !data ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-8 text-center">
          <LockKeyhole className="mx-auto h-8 w-8 text-muted-foreground" />
          <h1 className="mt-4 text-lg font-semibold">这段分享已失效</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {error || '分享链接可能已过期或被作者撤销。'}
          </p>
        </div>
      ) : (
        <>
          <header className="mt-6 border-b border-border pb-5">
            <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-primary">
              SI6 学术助手 · 只读分享
            </span>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{data.title}</h1>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5">
                <Clock3 className="h-3 w-3" /> 有效期至{' '}
                {data.expires_at ? new Date(data.expires_at).toLocaleString('zh-CN') : '—'}
              </span>
              <span>此页为只读快照，不包含账号信息、附件与工作区内容。</span>
            </p>
          </header>
          <main className="space-y-8 py-8">
            {(data.runs ?? []).map((run, index) => (
              <article key={index} className="space-y-4">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground">
                    {run.question}
                  </div>
                </div>
                <div className="rounded-2xl border border-border bg-card px-4 py-4 sm:px-5">
                  <MarkdownContent text={run.answer} className="ac-assistant-markdown" />
                  {run.sources && run.sources.length > 0 ? (
                    <div className="mt-4 border-t border-border pt-3">
                      <p className="mb-1.5 text-xs font-medium text-muted-foreground">参考来源</p>
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        {run.sources.slice(0, 12).map((src, si) => (
                          <li key={si}>
                            {src.url ? (
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-primary underline-offset-2 hover:underline"
                              >
                                {src.title || src.filename || src.url}
                              </a>
                            ) : (
                              src.title || src.filename || '资料'
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </article>
            ))}
          </main>
        </>
      )}
      </div>
    </div>
  )
}
