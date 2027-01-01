import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, MessageCircle, Search, Send } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { extractError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { LoadingSkeleton, ErrorState } from '@/components/common/state'
import { formatRelativeTime } from '@/lib/time'

interface Brief {
  id: number
  username: string
  display_name?: string | null
  avatar_url?: string | null
}

interface Thread {
  peer: Brief
  last_body: string
  last_at: string
  last_mine: boolean
  unread: number
}

interface DmMessage {
  id: number
  body: string
  mine: boolean
  read: boolean
  created_at: string
}

function nameOf(p: Brief): string {
  return p.display_name || p.username
}

export function DirectMessagesPanel({
  peer,
  onPeerChange,
}: {
  peer: string | null
  onPeerChange: (peer: string | null) => void
}) {
  const { isAuthenticated } = useAuth()
  const [draft, setDraft] = useState('')
  const [threadQuery, setThreadQuery] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const qc = useQueryClient()

  const threadsQ = useQuery({
    queryKey: ['dm', 'threads'],
    enabled: isAuthenticated,
    staleTime: 15_000,
    queryFn: async () => (await api.get<Thread[]>('/dm/threads')).data,
  })

  const messagesQ = useQuery({
    queryKey: ['dm', 'thread', peer],
    enabled: isAuthenticated && Boolean(peer),
    queryFn: async () => (await api.get<DmMessage[]>(`/dm/with/${encodeURIComponent(peer ?? '')}`)).data,
  })

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messagesQ.data])

  useEffect(() => {
    setDraft('')
  }, [peer])

  // GET /dm/with/{peer} 会把对方发来的消息标成已读；会话列表要跟着刷新，
  // 否则侧栏上的未读角标会一直挂到缓存过期。
  useEffect(() => {
    if (!messagesQ.dataUpdatedAt) return
    void qc.invalidateQueries({ queryKey: ['dm', 'threads'] })
  }, [messagesQ.dataUpdatedAt, qc])

  const sendMut = useMutation({
    mutationFn: async () => (await api.post(`/dm/with/${encodeURIComponent(peer ?? '')}`, { body: draft.trim() })).data,
    onSuccess: () => {
      setDraft('')
      void qc.invalidateQueries({ queryKey: ['dm', 'thread', peer] })
      void qc.invalidateQueries({ queryKey: ['dm', 'threads'] })
    },
    onError: (err) => toast.error(extractError(err, '私信没发出去')),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (draft.trim() && peer) sendMut.mutate()
  }

  if (!isAuthenticated) return null

  const threads = threadsQ.data ?? []
  const activeThread = threads.find((t) => t.peer.username === peer)
  const threadKeyword = threadQuery.trim().toLowerCase()
  const visibleThreads = threadKeyword
    ? threads.filter((t) => {
        const haystack = `${nameOf(t.peer)} ${t.peer.username} ${t.last_body}`.toLowerCase()
        return haystack.includes(threadKeyword)
      })
    : threads

  return (
    <div className="grid min-h-[60vh] gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
      <aside className={`rounded-2xl border bg-card p-2 ${peer ? 'hidden md:block' : ''}`}>
        {threads.length > 0 && (
          <div className="relative mb-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={threadQuery}
              onChange={(event) => setThreadQuery(event.target.value)}
              placeholder="搜索会话"
              aria-label="搜索私信会话"
              className="h-9 w-full rounded-xl border bg-background pl-9 pr-3 text-xs outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-primary/50"
            />
          </div>
        )}
        {threadsQ.isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : threadsQ.isError ? (
          <ErrorState message="会话没加载出来" onRetry={() => void threadsQ.refetch()} />
        ) : threads.length === 0 ? (
          <div className="px-3 py-10 text-center text-sm text-muted-foreground">
            <MessageCircle className="mx-auto mb-2 h-5 w-5" />
            还没有私信。去别人的主页点「私信」开始。
          </div>
        ) : visibleThreads.length === 0 ? (
          <div className="px-3 py-8 text-center text-sm text-muted-foreground">
            没有找到和「{threadQuery.trim()}」有关的会话。
          </div>
        ) : (
          <ul className="space-y-0.5">
            {visibleThreads.map((t) => (
              <li key={t.peer.username}>
                <button
                  type="button"
                  onClick={() => onPeerChange(t.peer.username)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                    peer === t.peer.username ? 'bg-muted/70' : 'hover:bg-muted/40'
                  }`}
                >
                  {t.peer.avatar_url ? (
                    <img src={t.peer.avatar_url} alt="" loading="lazy" decoding="async" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-medium text-primary">
                      {nameOf(t.peer).slice(0, 1)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{nameOf(t.peer)}</span>
                      {t.unread > 0 ? (
                        <span className="rounded-full bg-primary px-1.5 text-[11px] font-medium text-primary-foreground">{t.unread}</span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {t.last_mine ? '我：' : ''}{t.last_body}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="flex min-h-[60vh] flex-col rounded-2xl border bg-card">
        {!peer ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground">
            <MessageCircle className="h-6 w-6" />
            选一个会话，或去用户主页发起私信。
          </div>
        ) : (
          <>
            <header className="flex items-center gap-2 border-b px-4 py-3">
              <button
                type="button"
                onClick={() => onPeerChange(null)}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted md:hidden"
                aria-label="返回会话列表"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <Link to="/u/$username" params={{ username: peer }} className="text-sm font-semibold hover:text-primary">
                {activeThread ? nameOf(activeThread.peer) : peer}
              </Link>
            </header>

            <div
              key={peer}
              className="motion-swap flex-1 space-y-3 overflow-y-auto px-4 py-4"
              style={{ maxHeight: '55vh' }}
              aria-busy={messagesQ.isFetching}
            >
              {messagesQ.isLoading ? (
                <LoadingSkeleton rows={4} className="py-4" />
              ) : messagesQ.isError ? (
                <p className="text-sm text-muted-foreground">消息没加载出来，可能对方账号不可用。</p>
              ) : (messagesQ.data ?? []).length === 0 ? (
                <p className="text-center text-sm text-muted-foreground">还没有消息，先说第一句。</p>
              ) : (
                (messagesQ.data ?? []).map((m) => (
                  <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                        m.mine
                          ? 'rounded-br-md bg-primary text-primary-foreground'
                          : 'rounded-bl-md bg-muted text-foreground'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <p className={`mt-1 text-[10px] ${m.mine ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
                        {formatRelativeTime(m.created_at)}
                        {m.mine && m.read ? ' · 已读' : ''}
                      </p>
                    </div>
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>

            <form onSubmit={submit} className="flex items-center gap-2 border-t px-3 py-3">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={1000}
                placeholder="写私信…（最多 1000 字）"
                className="min-h-10 flex-1 rounded-full border border-border/70 bg-muted/20 px-4 text-sm outline-none focus:border-primary/40 focus:bg-background"
              />
              <Button type="submit" size="sm" className="gap-1.5 rounded-full px-4" disabled={sendMut.isPending || !draft.trim()}>
                <Send className="h-3.5 w-3.5" />
                发送
              </Button>
            </form>
          </>
        )}
      </section>
    </div>
  )
}
