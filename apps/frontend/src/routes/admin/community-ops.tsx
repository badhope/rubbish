import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { api } from '@/lib/api'
import { requireEditorGuard } from '@/lib/route-guards'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { extractError } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'

export const Route = createFileRoute('/admin/community-ops')({
  beforeLoad: () => requireEditorGuard(),
  component: AdminCommunityOpsPage,
})

type Overview = { counts: Record<string, number>; metrics: Record<string, number>; boards_7d?: { board_id: number; slug: string; name: string; topics_7d: number; replies_7d: number }[]; queue: { appeals: { id: number; user_id: number; target_type: string; target_id: number; reason: string }[]; sanctions: { id: number; user_id: number; kind: string; reason: string }[] } }
type Claim = { id: number; title: string; pen_name: string; status: string; created_at: string }
type Release = { id: number; channel: string; version: string; min_supported?: string | null; download_url?: string | null; checksum?: string | null; release_notes: string; force_update: boolean; active: boolean; published_at: string }
const KIND_LABEL: Record<string, string> = { warn: '警告', limit: '限流', mute: '禁言', ban: '封禁' }
const CLAIM_STATUS: Record<string, string> = { published: '已发布', under_review: '核查中', limited: '已限流', removed: '已下架', corrected: '已更正', responded: '已回应' }

function AdminCommunityOpsPage() {
  const qc = useQueryClient()
  const [form, setForm] = useState({ user_id: '', kind: 'mute', days: '7', reason: '' })
  const [rel, setRel] = useState({ channel: 'web', version: '', min_supported: '', download_url: '', checksum: '', release_notes: '', force_update: false })
  const { data } = useQuery<Overview>({ queryKey: ['community-ops-overview'], queryFn: async () => (await api.get('/community-ops/admin/overview')).data })
  const { data: claims } = useQuery<{ items: Claim[] }>({ queryKey: ['admin-academic-claims'], queryFn: async () => (await api.get('/academic-claims', { params: { status: 'all' } })).data })
  const { data: releases } = useQuery<{ items: Release[] }>({ queryKey: ['admin-client-releases'], queryFn: async () => (await api.get('/clients/admin/releases')).data })
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['community-ops-overview'] }); void qc.invalidateQueries({ queryKey: ['admin-academic-claims'] }); void qc.invalidateQueries({ queryKey: ['admin-client-releases'] }) }
  const submit = async () => {
    const uid = Number(form.user_id)
    if (!uid || form.reason.trim().length < 2) { validationError('请填写用户编号和处罚理由'); return }
    try {
      await api.post('/sanctions/admin', { user_id: uid, kind: form.kind, days: Number(form.days) || 0, reason: form.reason.trim() })
      toast.success('处罚已记录'); setForm({ user_id: '', kind: 'mute', days: '7', reason: '' }); refresh()
    } catch (e) { toast.error(extractError(e, '处罚失败')) }
  }
  const revoke = async (id: number) => {
    try { await api.post(`/sanctions/admin/${id}/revoke`); toast.success('已解除'); refresh() } catch (e) { toast.error(extractError(e, '操作失败')) }
  }
  const setClaim = async (id: number, status: string) => {
    try { await api.post(`/academic-claims/admin/${id}/status`, { status, note: '' }); toast.success('状态已更新'); refresh() } catch (e) { toast.error(extractError(e, '操作失败')) }
  }
  const saveRelease = async () => {
    if (!rel.version.trim()) { validationError('请填写版本号'); return }
    try {
      await api.post('/clients/admin/releases', { ...rel, min_supported: rel.min_supported || null, download_url: rel.download_url || null, checksum: rel.checksum || null })
      toast.success('发版记录已保存'); setRel({ channel: 'web', version: '', min_supported: '', download_url: '', checksum: '', release_notes: '', force_update: false }); refresh()
    } catch (e) { toast.error(extractError(e, '保存失败')) }
  }
  const toggleRelease = async (id: number) => {
    try { await api.post(`/clients/admin/releases/${id}/toggle`); refresh() } catch (e) { toast.error(extractError(e, '操作失败')) }
  }
  const counts = data?.counts ?? {}; const m = data?.metrics ?? {}
  const metricGroups: { title: string; note: string; items: [string, string][] }[] = [
    { title: '待处理队列', note: '需要站务跟进的四类事项', items: [['pending_appeals', '待复核申诉'], ['active_sanctions', '生效处罚'], ['academic_claims', '核查文章'], ['conjectures', '猜想命题']] },
    { title: '回应与时效', note: '答主活跃度与申诉处理速度', items: [['question_response_rate', '问题回应率 (%)'], ['question_accept_rate', '问题采纳率 (%)'], ['active_responders_7d', '7 日活跃答主'], ['appeal_review_hours', '申诉平均时效 (小时)']] },
    { title: '7 日新增', note: '社区各模块最近 7 天产出', items: [['topics_7d', '新帖'], ['replies_7d', '新回答'], ['comments_7d', '新评论'], ['thoughts_7d', '新想法'], ['works_7d', '新作品']] },
  ]
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <PageHeader
        title="社区治理总览"
        description="今天要处理的申诉与处罚、社区指标、学术核查复核与客户端发版台账。"
      />
      <div className="mt-5 grid gap-3 md:grid-cols-3">
        {metricGroups.map((group) => (
          <section key={group.title} className="rounded-xl border p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">{group.title}</h2>
              <span className="text-[11px] text-muted-foreground">{group.items.length} 项</span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{group.note}</p>
            <dl className="mt-2 divide-y">
              {group.items.map(([k, label]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 py-2">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="font-mono text-lg font-semibold tabular-nums">{(m[k] ?? counts[k] ?? 0) as number}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <section className="mt-8 rounded-xl border p-4">
        <h2 className="text-sm font-medium">7 日版块内容供给</h2>
        <p className="mt-1 text-xs text-muted-foreground">按版块看最近 7 天的新帖与新回答，空版块不占位置。</p>
        {(data?.boards_7d ?? []).length === 0 ? <p className="mt-3 text-sm text-muted-foreground">最近 7 天还没有版块产出。</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b text-xs text-muted-foreground"><th className="py-2 font-normal">版块</th><th className="py-2 font-normal">7 日新帖</th><th className="py-2 font-normal">7 日新回答</th></tr></thead>
              <tbody>{(data?.boards_7d ?? []).map((b) => <tr key={b.board_id} className="border-b last:border-0"><td className="py-2">{b.name}<span className="ml-2 text-xs text-muted-foreground">{b.slug}</span></td><td className="py-2 tabular-nums">{b.topics_7d}</td><td className="py-2 tabular-nums">{b.replies_7d}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </section>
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
      </section>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <section><h2 className="mb-2 text-sm font-medium">待复核申诉</h2>{(data?.queue.appeals ?? []).length === 0 ? <p className="text-sm text-muted-foreground">没有待复核申诉。</p> : <ul className="divide-y rounded-xl border">{(data?.queue.appeals ?? []).map((a) => <li key={a.id} className="p-3 text-sm"><b>{a.target_type} #{a.target_id}</b> · 用户 {a.user_id}<p className="mt-1 text-xs text-muted-foreground">{a.reason}</p></li>)}</ul>}</section>
        <section><h2 className="mb-2 text-sm font-medium">生效处罚</h2>{(data?.queue.sanctions ?? []).length === 0 ? <p className="text-sm text-muted-foreground">没有生效处罚。</p> : <ul className="divide-y rounded-xl border">{(data?.queue.sanctions ?? []).map((s) => <li key={s.id} className="flex items-center gap-2 p-3 text-sm"><span>{KIND_LABEL[s.kind] ?? s.kind} · 用户 {s.user_id}</span><span className="truncate text-xs text-muted-foreground">{s.reason}</span><Button size="sm" variant="ghost" className="ml-auto" onClick={() => revoke(s.id)}>解除</Button></li>)}</ul>}</section>
      </div>
      <section className="mt-8"><h2 className="mb-2 text-sm font-medium">学术核查复核（先发后审）</h2>{(claims?.items ?? []).length === 0 ? <p className="text-sm text-muted-foreground">还没有核查文章。</p> : <ul className="divide-y rounded-xl border">{(claims?.items ?? []).map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2 p-3 text-sm"><span className="font-medium">{c.title}</span><span className="text-xs text-muted-foreground">{c.pen_name} · {CLAIM_STATUS[c.status] ?? c.status}</span><span className="ml-auto flex gap-1">{['under_review', 'limited', 'removed', 'corrected', 'responded', 'published'].map((st) => <Button key={st} size="sm" variant="ghost" onClick={() => setClaim(c.id, st)}>{CLAIM_STATUS[st]}</Button>)}</span></li>)}</ul>}</section>
      <section className="mt-8 rounded-xl border p-4">
        <h2 className="text-sm font-medium">客户端与接入发版台账</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={rel.channel} onChange={(e) => setRel({ ...rel, channel: e.target.value })}>{['web', 'exe', 'apk', 'cli', 'mcp'].map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}</select>
          <Input className="w-28" placeholder="版本号" value={rel.version} onChange={(e) => setRel({ ...rel, version: e.target.value })} />
          <Input className="w-28" placeholder="最低支持版本" value={rel.min_supported} onChange={(e) => setRel({ ...rel, min_supported: e.target.value })} />
          <Input className="w-64" placeholder="下载地址" value={rel.download_url} onChange={(e) => setRel({ ...rel, download_url: e.target.value })} />
          <Input className="w-56" placeholder="校验值 SHA256" value={rel.checksum} onChange={(e) => setRel({ ...rel, checksum: e.target.value })} />
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={rel.force_update} onChange={(e) => setRel({ ...rel, force_update: e.target.checked })} />强制升级</label>
          <Button onClick={saveRelease}>保存发版</Button>
        </div>
        {(releases?.items ?? []).length === 0 ? <p className="mt-3 text-sm text-muted-foreground">还没有发版记录。</p> : <ul className="mt-3 divide-y rounded-xl border">{(releases?.items ?? []).map((r) => <li key={r.id} className="flex flex-wrap items-center gap-2 p-3 text-sm"><b>{r.channel.toUpperCase()}</b><span>{r.version}</span><span className="text-xs text-muted-foreground">最低 {r.min_supported || '—'} · {r.force_update ? '强制升级' : '普通升级'}</span><span className="ml-auto text-xs text-muted-foreground">{r.active ? '生效' : '停用'}</span><Button size="sm" variant="ghost" onClick={() => toggleRelease(r.id)}>{r.active ? '停用' : '启用'}</Button></li>)}</ul>}
      </section>
    </div>
  )
}
