import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { extractError } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'
import { Textarea } from '@/components/ui/textarea'

export const Route = createFileRoute('/appeals')({
  component: AppealsPage,
})

type Appeal = {
  id: number
  target_type: string
  target_id: number
  reason: string
  status: string
  decision_note?: string | null
  username?: string | null
  created_at: string
}
const TYPE_LABELS: Record<string, string> = { topic: '帖子/问题', reply: '回答/回帖', comment: '评论', submission: '作品', sanction: '社区处罚' }
const CONTENT_TYPES = ['topic', 'reply', 'comment', 'submission']
const SANCTION_LABELS: Record<string, string> = { warn: '警告', limit: '限流', mute: '禁言', ban: '封禁' }
const STATUS_LABELS: Record<string, string> = { pending: '待复核', upheld: '维持原处理', overturned: '已撤销原处理' }

function AppealsPage() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [targetType, setTargetType] = useState('topic')
  const [targetId, setTargetId] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: mine = [] } = useQuery<Appeal[]>({
    queryKey: ['appeals', 'me'],
    queryFn: async () => (await api.get('/appeals/me')).data,
  })
  const { data: sanctions = [] } = useQuery<{ id: number; kind: string; reason: string; duration_days: number; expires_at?: string | null; active: boolean }[]>({
    queryKey: ['sanctions', 'me'],
    queryFn: async () => (await api.get('/sanctions/me')).data,
    enabled: Boolean(user),
  })
  const appealSanction = async (id: number) => {
    const reason = window.prompt('说明为什么应解除这项处罚（至少 10 字）')?.trim()
    if (!reason || reason.length < 10) { validationError('至少写 10 个字'); return }
    try {
      await api.post(`/sanctions/${id}/appeal`, { reason })
      toast.success('处罚申诉已提交，等待站务复核')
      void qc.invalidateQueries({ queryKey: ['appeals', 'me'] })
    } catch (err) { toast.error(extractError(err, '提交失败')) }
  }
  const { data: collApps = [] } = useQuery<{ id: number; resource_id: number; title?: string | null; volume?: string | null; issue?: string | null; applicant_name?: string | null; note: string }[]>({
    queryKey: ['collection-applications', 'admin'],
    queryFn: async () => (await api.get('/collection-applications/admin/list', { params: { status: 'pending' } })).data,
    enabled: Boolean(user?.is_admin),
  })
  const reviewColl = async (id: number, decision: 'approve' | 'reject') => {
    const note = window.prompt(decision === 'approve' ? '收录意见（可选）' : '驳回理由')?.trim()
    if (decision === 'reject' && !note) return
    try {
      await api.post(`/collection-applications/admin/${id}/review`, { decision, note })
      toast.success(decision === 'approve' ? '已收录进合集' : '已驳回收录申请')
      void qc.invalidateQueries({ queryKey: ['collection-applications'] })
    } catch (err) { toast.error(extractError(err, '处理失败')) }
  }
  const { data: hostApps = [] } = useQuery<{ id: number; tag: string; statement?: string | null; host_name?: string | null }[]>({
    queryKey: ['topic-hosts', 'admin'],
    queryFn: async () => (await api.get('/topics/admin/list', { params: { status_filter: 'pending' } })).data,
    enabled: Boolean(user?.is_admin),
  })
  const reviewHost = async (id: number, decision: 'approve' | 'reject') => {
    try {
      await api.post(`/topics/admin/${id}/review`, null, { params: { decision } })
      toast.success(decision === 'approve' ? '已通过主持人申请' : '已驳回主持人申请')
      void qc.invalidateQueries({ queryKey: ['topic-hosts'] })
    } catch (err) {
      toast.error(extractError(err, '处理失败'))
    }
  }
  const { data: pending = [] } = useQuery<Appeal[]>({
    queryKey: ['appeals', 'admin'],
    queryFn: async () => (await api.get('/appeals/admin/list', { params: { status: 'pending' } })).data,
    enabled: Boolean(user?.is_admin),
  })
  const submit = async () => {
    const id = Number(targetId)
    if (!id || reason.trim().length < 10) {
      validationError('请填写正确的编号，并至少写 10 个字说明理由')
      return
    }
    setBusy(true)
    try {
      await api.post('/appeals', { target_type: targetType, target_id: id, reason: reason.trim() })
      toast.success('申诉已提交，等待站务复核')
      setTargetId('')
      setReason('')
      void qc.invalidateQueries({ queryKey: ['appeals', 'me'] })
    } catch (err) {
      toast.error(extractError(err, '提交失败'))
    } finally {
      setBusy(false)
    }
  }
  const review = async (id: number, decision: 'uphold' | 'overturn') => {
    const note = window.prompt(decision === 'overturn' ? '复核意见（撤销原处理）' : '复核意见（维持原处理）')?.trim()
    if (!note) return
    try {
      await api.post(`/appeals/admin/${id}/review`, { decision, note })
      toast.success('已记录复核结果')
      void qc.invalidateQueries({ queryKey: ['appeals'] })
    } catch (err) {
      toast.error(extractError(err, '复核失败'))
    }
  }
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-7 sm:py-10">
      <PageHeader
        title="申诉"
        description="内容被处理后 7 天内可以申诉一次，由未参与原判的站务复核。"
      />
      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <section className="rounded-xl border p-4">
          <h2 className="text-sm font-semibold">提交申诉</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">选好被处理的内容类型，填上内容编号，再说明为什么不该被处理。理由至少 10 个字。</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">内容类型</span>
              <select value={targetType} onChange={(e) => setTargetType(e.target.value)} className="h-10 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus-visible:border-primary/50">
                {CONTENT_TYPES.map((k) => <option key={k} value={k}>{TYPE_LABELS[k]}</option>)}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">内容编号</span>
              <Input value={targetId} onChange={(e) => setTargetId(e.target.value)} placeholder="内容编号" inputMode="numeric" />
            </label>
          </div>
          <label className="mt-3 block space-y-1.5">
            <span className="text-xs text-muted-foreground">申诉理由</span>
            <Textarea rows={5} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="说明为什么不该被处理（至少 10 字）" />
          </label>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className={`text-[11px] tabular-nums ${reason.trim().length >= 10 ? 'text-muted-foreground' : 'text-amber-700 dark:text-amber-300'}`}>{reason.trim().length} / 10 字起</span>
            <Button size="sm" disabled={busy} onClick={submit}>{busy ? '提交中…' : '提交申诉'}</Button>
          </div>
        </section>
        <aside className="space-y-5">
          {sanctions.length > 0 ? (
            <section className="rounded-xl border p-4">
              <h2 className="mb-3 text-sm font-semibold">我的处罚记录</h2>
              <ul className="divide-y">
                {sanctions.map((s) => {
                  const appealed = mine.some((a) => a.target_type === 'sanction' && a.target_id === s.id)
                  return (
                    <li key={s.id} className="py-3 text-sm first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{SANCTION_LABELS[s.kind] ?? s.kind}</span>
                        <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">{s.active ? '生效中' : '已结束'}</span>
                        <span className="text-xs text-muted-foreground">{s.duration_days ? `${s.duration_days} 天` : '—'}{s.expires_at ? ` · 至 ${new Date(s.expires_at).toLocaleDateString()}` : ''}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{s.reason}</p>
                      {s.active && !appealed ? <Button size="sm" variant="outline" className="mt-2" onClick={() => appealSanction(s.id)}>申诉这项处罚</Button> : null}
                      {appealed ? <p className="mt-1 text-xs text-muted-foreground">已提交处罚申诉，可在下方查看复核结果。</p> : null}
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}
          <section className="rounded-xl border p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">我的申诉</h2>
              <span className="text-[11px] tabular-nums text-muted-foreground">{mine.length} 条</span>
            </div>
            {mine.length === 0 ? <p className="mt-3 text-xs leading-relaxed text-muted-foreground">还没有申诉记录。提交后的申诉会在这里显示复核进度。</p> : (
              <ul className="mt-2 divide-y">
                {mine.map((a) => (
                  <li key={a.id} className="py-3 text-sm first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{TYPE_LABELS[a.target_type] ?? a.target_type} #{a.target_id}</span>
                      <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">{STATUS_LABELS[a.status] ?? a.status}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{a.reason}</p>
                    {a.decision_note ? <p className="mt-1 text-xs">复核意见：{a.decision_note}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
      {user?.is_admin && collApps.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-medium">合集收录申请</h2>
          <ul className="divide-y rounded-xl border">
            {collApps.map((a) => (
              <li key={a.id} className="space-y-2 p-3 text-sm">
                <div className="font-medium">{a.title ?? `作品 #${a.resource_id}`} → {a.volume}-{a.issue}</div>
                <p className="text-xs text-muted-foreground">{a.applicant_name}：{a.note || '（无自荐理由）'}</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => reviewColl(a.id, 'reject')}>驳回</Button>
                  <Button size="sm" onClick={() => reviewColl(a.id, 'approve')}>收录</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {user?.is_admin && hostApps.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-medium">话题主持人申请</h2>
          <ul className="divide-y rounded-xl border">
            {hostApps.map((a) => (
              <li key={a.id} className="space-y-2 p-3 text-sm">
                <div className="font-medium">#{a.tag} · {a.host_name}</div>
                <p className="text-xs text-muted-foreground">{a.statement}</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => reviewHost(a.id, 'reject')}>驳回</Button>
                  <Button size="sm" onClick={() => reviewHost(a.id, 'approve')}>通过</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {user?.is_admin ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-medium">待复核</h2>
          {pending.length === 0 ? <p className="text-sm text-muted-foreground">暂无待复核申诉。</p> : (
            <ul className="divide-y rounded-xl border">
              {pending.map((a) => (
                <li key={a.id} className="space-y-2 p-3 text-sm">
                  <div className="font-medium">{TYPE_LABELS[a.target_type] ?? a.target_type} #{a.target_id} · {a.username}</div>
                  <p className="text-xs text-muted-foreground">{a.reason}</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => review(a.id, 'uphold')}>维持原处理</Button>
                    <Button size="sm" onClick={() => review(a.id, 'overturn')}>撤销原处理</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  )
}
