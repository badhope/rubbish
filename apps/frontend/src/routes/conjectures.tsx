import { useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { validationError } from '@/lib/notify'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { extractError } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'

export const Route = createFileRoute('/conjectures')({ component: ConjecturesPage })

type Step = { id: number; body: string; kind: string; status: string; parent_step_id?: number | null; author: string; validator?: string | null; validated_at?: string | null; created_at: string }
type Conjecture = { id: number; title: string; field: string; statement: string; status: string; pinned: boolean; created_at: string; steps: Step[] }
const KIND: Record<string, string> = { idea: '新思路', counterexample: '反例', computation: '计算验证', literature: '文献线索', proof: '证明片段' }
const STEP_STATUS: Record<string, string> = { pending: '待验证', valid: '有效推进', rejected: '已被否' }
const CONJ_STATUS: Record<string, string> = { open: '开放', active: '推进中', solved: '已解决', parked: '搁置' }

function ConjecturesPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ title: '', field: '', statement: '' })
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [stepKind, setStepKind] = useState<Record<number, string>>({})
  const [parentStep, setParentStep] = useState<Record<number, string>>({})
  const canModerate = Boolean(user?.is_admin) || (user?.roles ?? []).some((r) => ['chief_editor', 'deputy_editor', 'editor_in_chief', 'editor'].includes(r))
  const { data, isLoading, isError, refetch } = useQuery<{ items: Conjecture[] }>({ queryKey: ['conjectures'], queryFn: async () => (await api.get('/conjectures')).data })
  const create = async () => {
    try {
      await api.post('/conjectures', form)
      toast.success('命题已提交，等待主持团队挑选当期主线')
      setOpen(false); setForm({ title: '', field: '', statement: '' })
      void qc.invalidateQueries({ queryKey: ['conjectures'] })
    } catch (e) { toast.error(extractError(e, '提交失败')) }
  }
  const addStep = async (cid: number) => {
    const body = (drafts[cid] ?? '').trim()
    if (body.length < 5) { validationError('至少写 5 个字'); return }
    try {
      const c = data?.items.find((x) => x.id === cid)
      const pid = parentStep[cid] || (c?.steps.length ? String(c.steps[c.steps.length - 1].id) : '')
      await api.post(`/conjectures/${cid}/steps`, { body, kind: stepKind[cid] ?? 'idea', parent_step_id: pid ? Number(pid) : null })
      setParentStep((p) => ({ ...p, [cid]: '' }))
      setDrafts((d) => ({ ...d, [cid]: '' }))
      toast.success('已接上一步')
      void qc.invalidateQueries({ queryKey: ['conjectures'] })
    } catch (e) { toast.error(extractError(e, '提交失败')) }
  }
  const pin = async (cid: number) => {
    try { await api.post(`/conjectures/admin/${cid}/pin`); void qc.invalidateQueries({ queryKey: ['conjectures'] }) }
    catch (e) { toast.error(extractError(e, '操作失败')) }
  }
  const setConjStatus = async (cid: number, status: string) => {
    try { await api.post(`/conjectures/admin/${cid}/status`, { status }); void qc.invalidateQueries({ queryKey: ['conjectures'] }) }
    catch (e) { toast.error(extractError(e, '操作失败')) }
  }
  const setStepStatus = async (sid: number, status: string) => {
    try { await api.post(`/conjectures/admin/steps/${sid}/status`, { status }); void qc.invalidateQueries({ queryKey: ['conjectures'] }) }
    catch (e) { toast.error(extractError(e, '操作失败')) }
  }
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8">
      <PageHeader
        title="猜想接龙"
        description="开放提案，主持团队每期置顶 1–2 个主线；每一步都接在已有进展上，写新思路、反例、计算验证或证明片段。"
        actions={<Button onClick={() => { if (!user) { void navigate({ to: '/login', search: { redirect: '/conjectures' } }); return } setOpen((v) => !v) }}>{open ? '收起' : user ? '提一个命题' : '登录后提案'}</Button>}
      />
      {open && user ? (
        <div className="mt-5 space-y-3 rounded-xl border p-4">
          <Input placeholder="命题标题" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Input placeholder="领域（如数论、组合、算法、跨领域）" value={form.field} onChange={(e) => setForm({ ...form, field: e.target.value })} />
          <textarea className="min-h-28 w-full rounded-md border bg-background p-2 text-sm" placeholder="问题陈述、已知进展、目前卡在哪" value={form.statement} onChange={(e) => setForm({ ...form, statement: e.target.value })} />
          <Button onClick={create}>提交命题</Button>
        </div>
      ) : null}
      <div className="mt-8 space-y-5">
        {isLoading ? <LoadingSkeleton rows={3} /> : isError ? <ErrorState message="命题没加载出来" onRetry={() => void refetch()} /> : (data?.items ?? []).length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">还没有命题，来提第一个问题。</p> : (data?.items ?? []).map((c) => (
          <article key={c.id} className={`rounded-xl border p-4 ${c.pinned ? 'border-primary/60 bg-primary/[0.03]' : ''}`}>
            <div className="flex flex-wrap items-center gap-2">
              {c.pinned ? <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] text-primary-foreground">当期主线</span> : null}
              <h2 className="text-lg font-medium">{c.title}</h2>
              <span className="text-xs text-muted-foreground">{c.field}</span>
              <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">{CONJ_STATUS[c.status] ?? c.status}</span>
              {canModerate ? (
                <span className="ml-auto flex flex-wrap gap-1">
                  <Button size="sm" variant="ghost" onClick={() => pin(c.id)}>{c.pinned ? '取消置顶' : '设为主线'}</Button>
                  <select className="h-7 rounded-md border bg-background px-1 text-[11px]" value={c.status} onChange={(e) => setConjStatus(c.id, e.target.value)}>
                    {Object.entries(CONJ_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </span>
              ) : null}
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm">{c.statement}</p>
            <div className="mt-4 space-y-2 border-l-2 border-primary/25 pl-3">
              {c.steps.length === 0 ? <p className="text-xs text-muted-foreground">还没有人接龙，来走第一步。</p> : c.steps.map((s) => (
                <div key={s.id} className="rounded-lg bg-muted/35 p-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>{KIND[s.kind] ?? s.kind}</span><span>{STEP_STATUS[s.status] ?? s.status}</span><span>{s.author}</span>{s.validator ? <span>验证人：{s.validator}</span> : null}{s.parent_step_id ? <span>承接 #{s.parent_step_id}</span> : <span>首步</span>}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap">{s.body}</p>
                  {canModerate ? (
                    <div className="mt-1 flex gap-1">
                      {['valid', 'pending', 'rejected'].map((st) => <Button key={st} size="sm" variant={s.status === st ? 'default' : 'ghost'} className="h-6 px-1.5 text-[10px]" onClick={() => setStepStatus(s.id, st)}>{STEP_STATUS[st]}</Button>)}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            {user ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {c.steps.length > 0 ? (
                  <select className="h-9 rounded-md border bg-background px-2 text-xs" value={parentStep[c.id] ?? String(c.steps[c.steps.length - 1].id)} onChange={(e) => setParentStep({ ...parentStep, [c.id]: e.target.value })}>
                    {c.steps.map((st, i) => <option key={st.id} value={String(st.id)}>承接第 {i + 1} 步：{(st.body || '').slice(0, 18)}</option>)}
                  </select>
                ) : null}
                <select className="h-9 rounded-md border bg-background px-2 text-xs" value={stepKind[c.id] ?? 'idea'} onChange={(e) => setStepKind({ ...stepKind, [c.id]: e.target.value })}>
                  {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <Input className="min-w-48 flex-1" placeholder={c.steps.length ? '接着前面某一步往下写' : '写下第一步进展'} value={drafts[c.id] ?? ''} onChange={(e) => setDrafts({ ...drafts, [c.id]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') void addStep(c.id) }} />
                <Button size="sm" onClick={() => addStep(c.id)}>接龙</Button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  )
}
