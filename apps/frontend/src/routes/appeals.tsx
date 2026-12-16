import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { extractError } from '@/lib/utils'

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
    if (!reason || reason.length < 10) { toast.error('至少写 10 个字'); return }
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
      toast.error('请填写正确的编号，并至少写 10 个字说明理由')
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
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold">申诉</h1>
      <p className="mt-1 text-sm text-muted-foreground">内容被处理后 7 天内可以申诉一次，由未参与原判的站务复核。</p>
      <div className="mt-6 rounded-xl border p-4">
        <h2 className="text-sm font-medium">提交申诉</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <select value={targetType} onChange={(e) => setTargetType(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
            {CONTENT_TYPES.map((k) => <option key={k} value={k}>{TYPE_LABELS[k]}</option>)}
          </select>
          <Input value={targetId} onChange={(e) => setTargetId(e.target.value)} placeholder="内容编号" inputMode="numeric" />
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="说明为什么不该被处理（至少 10 字）" className="sm:col-span-3" />
        </div>
        <Button size="sm" className="mt-3" disabled={busy} onClick={submit}>{busy ? '提交中…' : '提交申诉'}</Button>
      </div>
      {sanctions.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-medium">我的处罚记录</h2>
          <ul className="divide-y rounded-xl border">
            {sanctions.map((s) => {
              const appealed = mine.some((a) => a.target_type === 'sanction' && a.target_id === s.id)
              return (
                <li key={s.id} className="p-3 text-sm">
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
      <section className="mt-8">
        <h2 className="mb-3 text-sm font-medium">我的申诉</h2>
        {mine.length === 0 ? <p className="text-sm text-muted-foreground">还没有申诉记录。</p> : (
          <ul className="divide-y rounded-xl border">
            {mine.map((a) => (
              <li key={a.id} className="p-3 text-sm">
                <div className="flex items-center gap-2">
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
