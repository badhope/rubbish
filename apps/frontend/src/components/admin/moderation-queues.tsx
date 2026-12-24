import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { extractError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

type CollectionApp = {
  id: number
  resource_id: number
  title?: string | null
  volume?: string | null
  issue?: string | null
  applicant_name?: string | null
  note: string
}

type HostApp = {
  id: number
  tag: string
  statement?: string | null
  host_name?: string | null
}

type Appeal = {
  id: number
  target_type: string
  target_id: number
  reason: string
  username?: string | null
}

const APPEAL_TYPES: Record<string, string> = {
  topic: '帖子/问题',
  reply: '回答/回帖',
  comment: '评论',
  submission: '作品',
  sanction: '社区处罚',
}

/**
 * 站务待处理事项：合集收录、话题主持人、内容/处罚申诉。
 * 这些队列原先附在面向用户的 /appeals 页面底部，只有管理员看得到；
 * 统一收进社区治理，用户端只保留“我的申诉”，管理员不用再切到用户页面处理。
 */
export function ModerationQueues() {
  const { user } = useAuth()
  const isAdmin = Boolean(user?.is_admin)
  const qc = useQueryClient()

  const collApps = useQuery<CollectionApp[]>({
    queryKey: ['collection-applications', 'admin'],
    queryFn: async () =>
      (await api.get('/collection-applications/admin/list', { params: { status: 'pending' } })).data,
    enabled: isAdmin,
  })
  const hostApps = useQuery<HostApp[]>({
    queryKey: ['topic-hosts', 'admin'],
    queryFn: async () =>
      (await api.get('/topics/admin/list', { params: { status_filter: 'pending' } })).data,
    enabled: isAdmin,
  })
  const pending = useQuery<Appeal[]>({
    queryKey: ['appeals', 'admin'],
    queryFn: async () =>
      (await api.get('/appeals/admin/list', { params: { status: 'pending' } })).data,
    enabled: isAdmin,
  })

  // 用记录旁的内联输入代替 window.prompt：手机浏览器不再弹系统输入框，取消也不会误提交。
  const [collDraft, setCollDraft] = useState<{
    id: number
    decision: 'approve' | 'reject'
    note: string
  } | null>(null)
  const [appealDraft, setAppealDraft] = useState<{
    id: number
    decision: 'uphold' | 'overturn'
    note: string
  } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  if (!isAdmin) return null

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['collection-applications'] })
    void qc.invalidateQueries({ queryKey: ['topic-hosts'] })
    void qc.invalidateQueries({ queryKey: ['appeals'] })
    void qc.invalidateQueries({ queryKey: ['community-ops-overview'] })
  }

  const submitCollection = async () => {
    if (!collDraft) return
    const note = collDraft.note.trim()
    if (collDraft.decision === 'reject' && !note) {
      toast.error('驳回时请写明理由')
      return
    }
    const key = `coll-${collDraft.id}`
    setBusy(key)
    try {
      await api.post(`/collection-applications/admin/${collDraft.id}/review`, {
        decision: collDraft.decision,
        note,
      })
      toast.success(collDraft.decision === 'approve' ? '已收录进合集' : '已驳回收录申请')
      setCollDraft(null)
      refresh()
    } catch (err) {
      toast.error(extractError(err, '处理失败'))
    } finally {
      setBusy(null)
    }
  }

  const reviewHost = async (id: number, decision: 'approve' | 'reject') => {
    const key = `host-${id}`
    setBusy(key)
    try {
      await api.post(`/topics/admin/${id}/review`, null, { params: { decision } })
      toast.success(decision === 'approve' ? '已通过主持人申请' : '已驳回主持人申请')
      refresh()
    } catch (err) {
      toast.error(extractError(err, '处理失败'))
    } finally {
      setBusy(null)
    }
  }

  const submitAppeal = async () => {
    if (!appealDraft) return
    const note = appealDraft.note.trim()
    if (!note) {
      toast.error('请填写复核意见')
      return
    }
    const key = `appeal-${appealDraft.id}`
    setBusy(key)
    try {
      await api.post(`/appeals/admin/${appealDraft.id}/review`, {
        decision: appealDraft.decision,
        note,
      })
      toast.success('已记录复核结果')
      setAppealDraft(null)
      refresh()
    } catch (err) {
      toast.error(extractError(err, '复核失败'))
    } finally {
      setBusy(null)
    }
  }

  const coll = collApps.data ?? []
  const hosts = hostApps.data ?? []
  const appeals = pending.data ?? []

  return (
    <section className="mt-8" aria-labelledby="moderation-queues-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="moderation-queues-title" className="text-base font-semibold">
          待处理申请与申诉
        </h2>
        <span className="text-[11px] tabular-nums text-muted-foreground">
          合集 {coll.length} · 主持人 {hosts.length} · 申诉 {appeals.length}
        </span>
      </div>

      <div className="mt-3 space-y-5">
        <div>
          <h3 className="mb-2 text-sm font-medium">合集收录申请</h3>
          {collApps.isError ? (
            <p className="text-sm text-muted-foreground">合集申请没加载出来，可刷新页面试试。</p>
          ) : coll.length === 0 ? (
            <p className="text-sm text-muted-foreground">没有待处理的合集收录申请。</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {coll.map((a) => (
                <li key={a.id} className="space-y-2 p-3 text-sm">
                  <div className="font-medium">
                    {a.title ?? `作品 #${a.resource_id}`} → {a.volume}-{a.issue}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {a.applicant_name}：{a.note || '（无自荐理由）'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={collDraft?.id === a.id && collDraft.decision === 'reject'}
                      onClick={() => setCollDraft({ id: a.id, decision: 'reject', note: '' })}
                    >
                      驳回
                    </Button>
                    <Button
                      size="sm"
                      aria-expanded={collDraft?.id === a.id && collDraft.decision === 'approve'}
                      onClick={() => setCollDraft({ id: a.id, decision: 'approve', note: '' })}
                    >
                      收录
                    </Button>
                  </div>
                  {collDraft?.id === a.id ? (
                    <div className="rounded-lg border bg-muted/30 p-3">
                      <label
                        htmlFor={`coll-note-${a.id}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        {collDraft.decision === 'approve' ? '收录意见（可选）' : '驳回理由（必填）'}
                      </label>
                      <Textarea
                        id={`coll-note-${a.id}`}
                        rows={2}
                        className="mt-1.5 bg-background"
                        value={collDraft.note}
                        placeholder={
                          collDraft.decision === 'approve'
                            ? '可以留一句给申请人的说明'
                            : '写清不收录的原因，申请人会看到'
                        }
                        onChange={(e) =>
                          setCollDraft((draft) => (draft ? { ...draft, note: e.target.value } : draft))
                        }
                      />
                      <div className="mt-2 flex gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setCollDraft(null)}>
                          取消
                        </Button>
                        <Button
                          size="sm"
                          disabled={
                            busy === `coll-${a.id}` ||
                            (collDraft.decision === 'reject' && !collDraft.note.trim())
                          }
                          onClick={() => void submitCollection()}
                        >
                          {busy === `coll-${a.id}`
                            ? '提交中…'
                            : collDraft.decision === 'approve'
                              ? '确认收录'
                              : '确认驳回'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-medium">话题主持人申请</h3>
          {hostApps.isError ? (
            <p className="text-sm text-muted-foreground">主持人申请没加载出来，可刷新页面试试。</p>
          ) : hosts.length === 0 ? (
            <p className="text-sm text-muted-foreground">没有待处理的话题主持人申请。</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {hosts.map((a) => (
                <li key={a.id} className="space-y-2 p-3 text-sm">
                  <div className="font-medium">
                    #{a.tag} · {a.host_name}
                  </div>
                  <p className="text-xs text-muted-foreground">{a.statement}</p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === `host-${a.id}`}
                      onClick={() => void reviewHost(a.id, 'reject')}
                    >
                      驳回
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy === `host-${a.id}`}
                      onClick={() => void reviewHost(a.id, 'approve')}
                    >
                      通过
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-medium">待复核申诉</h3>
          {pending.isError ? (
            <p className="text-sm text-muted-foreground">申诉队列没加载出来，可刷新页面试试。</p>
          ) : appeals.length === 0 ? (
            <p className="text-sm text-muted-foreground">暂无待复核申诉。</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {appeals.map((a) => (
                <li key={a.id} className="space-y-2 p-3 text-sm">
                  <div className="font-medium">
                    {APPEAL_TYPES[a.target_type] ?? a.target_type} #{a.target_id} · {a.username}
                  </div>
                  <p className="text-xs text-muted-foreground">{a.reason}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={appealDraft?.id === a.id && appealDraft.decision === 'uphold'}
                      onClick={() => setAppealDraft({ id: a.id, decision: 'uphold', note: '' })}
                    >
                      维持原处理
                    </Button>
                    <Button
                      size="sm"
                      aria-expanded={appealDraft?.id === a.id && appealDraft.decision === 'overturn'}
                      onClick={() => setAppealDraft({ id: a.id, decision: 'overturn', note: '' })}
                    >
                      撤销原处理
                    </Button>
                  </div>
                  {appealDraft?.id === a.id ? (
                    <div className="rounded-lg border bg-muted/30 p-3">
                      <label
                        htmlFor={`appeal-note-${a.id}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        {appealDraft.decision === 'overturn'
                          ? '复核意见（撤销原处理，必填）'
                          : '复核意见（维持原处理，必填）'}
                      </label>
                      <Textarea
                        id={`appeal-note-${a.id}`}
                        rows={2}
                        className="mt-1.5 bg-background"
                        value={appealDraft.note}
                        placeholder="写明复核依据，申请人会看到这条意见"
                        onChange={(e) =>
                          setAppealDraft((draft) =>
                            draft ? { ...draft, note: e.target.value } : draft,
                          )
                        }
                      />
                      <div className="mt-2 flex gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setAppealDraft(null)}>
                          取消
                        </Button>
                        <Button
                          size="sm"
                          disabled={busy === `appeal-${a.id}` || !appealDraft.note.trim()}
                          onClick={() => void submitAppeal()}
                        >
                          {busy === `appeal-${a.id}` ? '提交中…' : '确认复核'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}