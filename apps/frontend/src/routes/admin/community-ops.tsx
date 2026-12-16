import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { requireEditorGuard } from '@/lib/route-guards'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { extractError } from '@/lib/utils'

export const Route = createFileRoute('/admin/community-ops')({
  beforeLoad: () => requireEditorGuard(),
  component: AdminCommunityOpsPage,
})

type Overview = { counts: Record<string, number>; queue: { appeals: { id: number; user_id: number; target_type: string; target_id: number; reason: string; created_at: string }[]; sanctions: { id: number; user_id: number; kind: string; reason: string; expires_at?: string | null }[]; recent_topics: { id: number; title: string; created_at: string }[] } }
const KIND_LABEL: Record<string, string> = { warn: '警告', limit: '限流', mute: '禁言', ban: '封禁' }

function AdminCommunityOpsPage() {
  const qc = useQueryClient()
  const [form, setForm] = useState({ user_id: '', kind: 'mute', days: '7', reason: '' })
  const { data } = useQuery<Overview>({ queryKey: ['community-ops-overview'], queryFn: async () => (await api.get('/community-ops/admin/overview')).data })
  const submit = async () => {
    const uid = Number(form.user_id)
    if (!uid || form.reason.trim().length < 2) { toast.error('请填写用户编号和处罚理由'); return }
    try {
      await api.post('/sanctions/admin', { user_id: uid, kind: form.kind, days: Number(form.days) || 0, reason: form.reason.trim() })
      toast.success('处罚已记录')
      setForm({ user_id: '', kind: 'mute', days: '7', reason: '' })
      void qc.invalidateQueries({ queryKey: ['community-ops-overview'] })
    } catch (e) { toast.error(extractError(e, '处罚失败')) }
  }
  const revoke = async (id: number) => {
    try { await api.post(`/sanctions/admin/${id}/revoke`); toast.success('已解除'); void qc.invalidateQueries({ queryKey: ['community-ops-overview'] }) }
    catch (e) { toast.error(extractError(e, '操作失败')) }
  }
  const counts = data?.counts ?? {}
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-semibold">社区治理总览</h1>
      <p className="mt-1 text-sm text-muted-foreground">今天要处理的申诉与生效处罚，以及社区内容、学术核查、猜想接龙概况。</p>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['users', '用户'], ['topics', '主题帖'], ['replies', '回复'], ['pending_appeals', '待复核申诉'], ['active_sanctions', '生效处罚'], ['academic_claims', '核查文章'], ['conjectures', '猜想命题'], ['conjecture_steps', '接龙步骤']].map(([k, label]) => (
          <div key={k} className="rounded-xl border p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-2xl font-semibold">{counts[k] ?? 0}</div></div>
        ))}
      </div>
      <section className="mt-8 rounded-xl border p-4">
        <h2 className="text-sm font-medium">新增处罚</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Input className="w-32" placeholder="用户编号" value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })} />
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <Input className="w-24" placeholder="天数" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} />
          <Input className="min-w-56 flex-1" placeholder="理由（必填）" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          <Button onClick={submit}>记录处罚</Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">站务可执行限流/短期禁言；封禁与 30 天以上禁言仅管理员。禁言期间仅可浏览和申诉。</p>
      </section>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <section>
          <h2 className="mb-2 text-sm font-medium">待复核申诉</h2>
          {(data?.queue.appeals ?? []).length === 0 ? <p className="text-sm text-muted-foreground">没有待复核申诉。</p> : <ul className="divide-y rounded-xl border">{(data?.queue.appeals ?? []).map((a) => <li key={a.id} className="p-3 text-sm"><b>{a.target_type} #{a.target_id}</b> · 用户 {a.user_id}<p className="mt-1 text-xs text-muted-foreground">{a.reason}</p></li>)}</ul>}
        </section>
        <section>
          <h2 className="mb-2 text-sm font-medium">生效处罚</h2>
          {(data?.queue.sanctions ?? []).length === 0 ? <p className="text-sm text-muted-foreground">没有生效处罚。</p> : <ul className="divide-y rounded-xl border">{(data?.queue.sanctions ?? []).map((s) => <li key={s.id} className="flex items-center gap-2 p-3 text-sm"><span>{KIND_LABEL[s.kind] ?? s.kind} · 用户 {s.user_id}</span><span className="truncate text-xs text-muted-foreground">{s.reason}</span><Button size="sm" variant="ghost" className="ml-auto" onClick={() => revoke(s.id)}>解除</Button></li>)}</ul>}
        </section>
      </div>
    </div>
  )
}
