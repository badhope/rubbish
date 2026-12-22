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

export const Route = createFileRoute('/academic-verification')({ component: AcademicVerificationPage })

type ClaimResponse = { id: number; body: string; author: string; created_at: string }
type Revision = { id: number; old_status: string; new_status: string; note: string; created_at: string }
type Claim = { id: number; title: string; pen_name: string; body: string; facts: string; evidence: string; inference: string; questions: string; status: string; created_at: string; responses?: ClaimResponse[]; revisions?: Revision[] }
const STATUS: Record<string, string> = { published: '已发布', under_review: '核查中', limited: '已限流', removed: '已下架', corrected: '已更正', responded: '已回应' }

function AcademicVerificationPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [replyDraft, setReplyDraft] = useState<Record<number, string>>({})
  const [form, setForm] = useState({ title: '', pen_name: '', body: '', facts: '', evidence: '', inference: '', questions: '', promise: false })
  const { data, isLoading, isError, refetch } = useQuery<{ items: Claim[] }>({ queryKey: ['academic-claims'], queryFn: async () => (await api.get('/academic-claims')).data })
  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }))
  const submit = async () => {
    if (!form.promise) { validationError('请先勾选真实性承诺'); return }
    setBusy(true)
    try {
      await api.post('/academic-claims', form)
      toast.success('核查文章已发布，进入日常复核')
      setOpen(false)
      setForm({ title: '', pen_name: '', body: '', facts: '', evidence: '', inference: '', questions: '', promise: false })
      void qc.invalidateQueries({ queryKey: ['academic-claims'] })
    } catch (e) { toast.error(extractError(e, '发布失败')) } finally { setBusy(false) }
  }
  const respond = async (cid: number) => {
    const body = (replyDraft[cid] ?? '').trim()
    if (body.length < 10) { validationError('回应至少写 10 个字'); return }
    try {
      await api.post(`/academic-claims/${cid}/respond`, { body })
      setReplyDraft((d) => ({ ...d, [cid]: '' }))
      toast.success('回应已发布')
      void qc.invalidateQueries({ queryKey: ['academic-claims'] })
    } catch (e) { toast.error(extractError(e, '回应失败')) }
  }
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8">
      <PageHeader
        title="学术核查"
        description="先发后审：有理有据地指出问题，也给对方回应和更正的位置。公开用固定栏目笔名，后台实名可追溯。"
        actions={<Button onClick={() => { if (!user) { void navigate({ to: '/login', search: { redirect: '/academic-verification' } }); return } setOpen((v) => !v) }}>{open ? '收起' : user ? '提交核查文章' : '登录后提交'}</Button>}
      />
      {open && user && !user.is_email_verified && !user.is_admin ? (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-200">发布学术核查文章前需要先完成邮箱验证，编辑部需要能对应到真人。</p>
      ) : null}
      {open && user ? (
        <div className="mt-5 space-y-3 rounded-xl border p-4">
          <Input placeholder="标题" value={form.title} onChange={(e) => set('title', e.target.value)} />
          <Input placeholder="栏目笔名" value={form.pen_name} onChange={(e) => set('pen_name', e.target.value)} />
          <textarea className="min-h-28 w-full rounded-md border bg-background p-2 text-sm" placeholder="正文：核查背景与结论" value={form.body} onChange={(e) => set('body', e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <textarea className="min-h-24 rounded-md border bg-background p-2 text-sm" placeholder="1. 已核实事实" value={form.facts} onChange={(e) => set('facts', e.target.value)} />
            <textarea className="min-h-24 rounded-md border bg-background p-2 text-sm" placeholder="2. 证据来源（链接、页码、截图说明）" value={form.evidence} onChange={(e) => set('evidence', e.target.value)} />
            <textarea className="min-h-24 rounded-md border bg-background p-2 text-sm" placeholder="3. 作者推断（明确写这是推断）" value={form.inference} onChange={(e) => set('inference', e.target.value)} />
            <textarea className="min-h-24 rounded-md border bg-background p-2 text-sm" placeholder="4. 未证实疑问" value={form.questions} onChange={(e) => set('questions', e.target.value)} />
          </div>
          <label className="flex items-start gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={form.promise} onChange={(e) => set('promise', e.target.checked)} className="mt-0.5" />
            我承诺不人肉、不煽动网暴、不把推断写成事实；关键修订会公开留痕，并接受编辑核查与必要限流/下架。
          </label>
          <Button disabled={busy} onClick={submit}>{busy ? '发布中…' : '发布'}</Button>
        </div>
      ) : null}
      <div className="mt-8 space-y-4">
        {isLoading ? <LoadingSkeleton rows={3} /> : isError ? <ErrorState message="核查文章没加载出来" onRetry={() => void refetch()} /> : (data?.items ?? []).length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">还没有核查文章，第一篇可以从一个可核查的具体问题写起。</p> : (data?.items ?? []).map((c) => (
          <article key={c.id} className="rounded-xl border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-medium">{c.title}</h2>
              {(c.revisions ?? []).length > 0 ? <p className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:bg-amber-400/10 dark:text-amber-200">关键修订：{(c.revisions ?? []).map((r) => `${STATUS[r.old_status] ?? r.old_status} → ${STATUS[r.new_status] ?? r.new_status}${r.note ? `（${r.note}）` : ''}`).join('；')}</p> : null}
              <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">{STATUS[c.status] ?? c.status}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">栏目笔名：{c.pen_name} · {new Date(c.created_at).toLocaleDateString()}</p>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{c.body}</p>
            <details className="mt-3 rounded-lg bg-muted/40 p-3 text-sm">
              <summary className="cursor-pointer font-medium">证据四栏</summary>
              <p className="mt-2 whitespace-pre-wrap">已核实事实：{c.facts}</p>
              <p className="mt-2 whitespace-pre-wrap">证据来源：{c.evidence}</p>
              <p className="mt-2 whitespace-pre-wrap">作者推断：{c.inference}</p>
              <p className="mt-2 whitespace-pre-wrap">未证实疑问：{c.questions}</p>
            </details>
            {(c.responses ?? []).length > 0 ? (
              <div className="mt-3 space-y-2 rounded-lg border-l-2 border-primary/40 bg-muted/20 p-3">
                <p className="text-xs font-medium text-primary">回应</p>
                {(c.responses ?? []).map((r) => (
                  <div key={r.id} className="text-sm">
                    <p className="text-[11px] text-muted-foreground">{r.author} · {new Date(r.created_at).toLocaleString()}</p>
                    <p className="mt-1 whitespace-pre-wrap leading-relaxed">{r.body}</p>
                  </div>
                ))}
              </div>
            ) : null}
            {user ? (
              <div className="mt-3 flex gap-2">
                <Input placeholder="被指方或知情人回应（至少 10 字，会与原文并列展示）" value={replyDraft[c.id] ?? ''} onChange={(e) => setReplyDraft({ ...replyDraft, [c.id]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') void respond(c.id) }} />
                <Button size="sm" onClick={() => respond(c.id)}>发布回应</Button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  )
}
