import { useCallback, useEffect, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'

export const Route = createFileRoute('/reading-groups')({
  component: ReadingGroupsPage,
})

interface GroupSummary {
  id: number
  name: string
  description: string
  visibility: 'public' | 'private'
  owner_id: number
  owner_name: string
  member_count: number
  work_count: number
  is_member: boolean
  created_at: string
}

interface GroupWork {
  id: number
  resource_id: number
  resource_title: string
  progress_percent: number
}

interface GroupPost {
  id: number
  user_id: number
  username: string
  body: string
  created_at: string
}

interface GroupDetail extends GroupSummary {
  works: GroupWork[]
  posts: GroupPost[]
}

function ReadingGroupsPage() {
  const { isAuthenticated, user } = useAuth()
  const [groups, setGroups] = useState<GroupSummary[]>([])
  const [selected, setSelected] = useState<GroupDetail | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'private'>('public')
  const [resourceId, setResourceId] = useState('')
  const [postBody, setPostBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [progressDraft, setProgressDraft] = useState<Record<number, string>>({})

  const loadGroups = useCallback(async () => {
    try {
      const res = await api.get<GroupSummary[]>('/reader/reading-groups')
      setGroups(res.data)
    } catch {
      setGroups([])
    }
  }, [])

  const openGroup = useCallback(async (id: number) => {
    try {
      const res = await api.get<GroupDetail>(`/reader/reading-groups/${id}`)
      setSelected(res.data)
      setProgressDraft(Object.fromEntries(res.data.works.map((w) => [w.id, String(w.progress_percent)])))
    } catch {
      toast.error('打开小组失败')
    }
  }, [])

  useEffect(() => {
    void loadGroups()
  }, [loadGroups])

  const createGroup = async () => {
    if (!isAuthenticated) {
      toast.error('登录后才能创建共读小组')
      return
    }
    if (!name.trim()) {
      toast.error('先给小组起个名字')
      return
    }
    setBusy(true)
    try {
      const res = await api.post<GroupDetail>('/reader/reading-groups', {
        name: name.trim(), description: description.trim(), visibility,
      })
      setName(''); setDescription('')
      toast.success('共读小组已创建')
      await loadGroups()
      setSelected(res.data)
    } catch {
      toast.error('创建失败，请稍后再试')
    } finally { setBusy(false) }
  }

  const joinGroup = async (id: number) => {
    if (!isAuthenticated) {
      toast.error('请先登录再加入小组')
      return
    }
    try {
      await api.post(`/reader/reading-groups/${id}/join`)
      toast.success('已加入小组')
      await Promise.all([loadGroups(), openGroup(id)])
    } catch {
      toast.error('加入失败')
    }
  }

  const deleteGroup = async () => {
    if (!selected) return
    if (!window.confirm(`确定解散「${selected.name}」吗？小组内的书目与讨论会一并删除。`)) return
    setBusy(true)
    try {
      await api.delete(`/reader/reading-groups/${selected.id}`)
      toast.success('小组已解散')
      setSelected(null)
      await loadGroups()
    } catch {
      toast.error('解散失败，只有创建者可以操作')
    } finally { setBusy(false) }
  }

  const addWork = async () => {
    if (!selected) return
    const rid = Number(resourceId)
    if (!Number.isInteger(rid) || rid <= 0) {
      toast.error('填写作品编号（例如 232）')
      return
    }
    setBusy(true)
    try {
      await api.post(`/reader/reading-groups/${selected.id}/works`, { resource_id: rid })
      setResourceId('')
      toast.success('已绑定作品')
      await Promise.all([openGroup(selected.id), loadGroups()])
    } catch {
      toast.error('绑定失败，请确认作品编号存在')
    } finally { setBusy(false) }
  }

  const saveProgress = async (workId: number) => {
    if (!selected) return
    const value = Number(progressDraft[workId] ?? 0)
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      toast.error('进度需要是 0–100 的整数')
      return
    }
    try {
      await api.patch(`/reader/reading-groups/${selected.id}/works/${workId}`, { progress_percent: value })
      toast.success('共读进度已更新')
      await openGroup(selected.id)
    } catch {
      toast.error('更新进度失败')
    }
  }

  const submitPost = async () => {
    if (!selected || !postBody.trim()) return
    setBusy(true)
    try {
      await api.post(`/reader/reading-groups/${selected.id}/posts`, { body: postBody.trim() })
      setPostBody('')
      await openGroup(selected.id)
    } catch {
      toast.error('发言失败，请先加入小组')
    } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <header className="border-b border-border pb-6">
        <p className="text-xs uppercase tracking-wider text-muted-foreground">共读 · 一起读完</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">阅读小组</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          创建一个共读主题，绑定大家要读的作品，记录共同进度，把讨论聚在同一个地方。
        </p>
      </header>

      <section className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-5" aria-label="创建阅读小组">
        {!isAuthenticated ? (
          <p className="text-sm text-muted-foreground">
            <Link to="/login" search={{ redirect: '/reading-groups' }} className="text-primary underline underline-offset-2">登录</Link>
            {' '}后可以创建或加入共读小组。
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto_auto]">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="小组名字，例如：周末共读"
              className="rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-primary" />
            <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="一句简介（可选）"
              className="rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-primary" />
            <select value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
              className="rounded-md border border-border bg-background px-2 py-2 text-sm">
              <option value="public">公开小组</option>
              <option value="private">私密小组</option>
            </select>
            <Button type="button" disabled={busy} onClick={() => void createGroup()}>创建小组</Button>
          </div>
        )}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)]">
        <section aria-label="小组列表" className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">公开小组 · {groups.length}</h2>
          {groups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">还没有公开小组，来创建第一个。</p>
          ) : groups.map((group) => (
            <button key={group.id} type="button" onClick={() => void openGroup(group.id)}
              className={`w-full rounded-xl border p-4 text-left transition-colors hover:border-primary/50 ${selected?.id === group.id ? 'border-primary bg-primary/5' : 'border-border bg-card'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{group.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{group.member_count} 人 · {group.work_count} 篇</span>
              </div>
              {group.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{group.description}</p>}
              <p className="mt-2 text-[11px] text-muted-foreground">创建者 {group.owner_name || `#${group.owner_id}`}{group.is_member ? ' · 已加入' : ''}</p>
            </button>
          ))}
        </section>

        <section aria-label="小组详情" className="rounded-xl border border-border bg-card p-4 sm:p-5">
          {!selected ? (
            <p className="text-sm text-muted-foreground">从左侧选择一个小组查看共读书目与讨论。</p>
          ) : (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">{selected.name}</h2>
                  {selected.description && <p className="mt-1 text-sm text-muted-foreground">{selected.description}</p>}
                </div>
                <div className="flex gap-2">
                  {!selected.is_member && (
                    <Button type="button" size="sm" onClick={() => void joinGroup(selected.id)}>加入小组</Button>
                  )}
                  {user?.id === selected.owner_id && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void deleteGroup()}>解散小组</Button>
                  )}
                </div>
              </div>

              <h3 className="mt-5 text-sm font-semibold">共读书目与进度</h3>
              <div className="mt-2 space-y-2">
                {selected.works.length === 0 && <p className="text-xs text-muted-foreground">还没有绑定作品。</p>}
                {selected.works.map((work) => (
                  <div key={work.id} className="rounded-lg border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link to="/catalog/$resourceId" params={{ resourceId: String(work.resource_id) }} className="text-sm font-medium underline-offset-2 hover:underline">
                        {work.resource_title}
                      </Link>
                      <span className="text-xs text-muted-foreground">进度 {work.progress_percent}%</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${work.progress_percent}%` }} />
                    </div>
                    {selected.is_member && (
                      <div className="mt-2 flex items-center gap-2">
                        <input type="number" min={0} max={100} value={progressDraft[work.id] ?? ''}
                          onChange={(e) => setProgressDraft((prev) => ({ ...prev, [work.id]: e.target.value }))}
                          aria-label={`${work.resource_title} 进度`} className="w-20 rounded border border-border bg-background px-2 py-1 text-xs" />
                        <Button type="button" size="sm" variant="outline" onClick={() => void saveProgress(work.id)}>更新进度</Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {selected.is_member && (
                <div className="mt-3 flex gap-2">
                  <input value={resourceId} onChange={(e) => setResourceId(e.target.value)} inputMode="numeric" placeholder="作品编号，例如 232"
                    className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm" />
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void addWork()}>绑定作品</Button>
                </div>
              )}

              <h3 className="mt-6 text-sm font-semibold">组内讨论</h3>
              <ul className="mt-2 space-y-2">
                {selected.posts.length === 0 && <li className="text-xs text-muted-foreground">还没有讨论，先说一句。</li>}
                {selected.posts.map((post) => (
                  <li key={post.id} className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    <p className="text-[11px] text-muted-foreground">{post.username || `用户 #${post.user_id}`}</p>
                    <p className="mt-0.5 whitespace-pre-wrap leading-relaxed">{post.body}</p>
                  </li>
                ))}
              </ul>
              {selected.is_member ? (
                <div className="mt-3 space-y-2">
                  <textarea value={postBody} onChange={(e) => setPostBody(e.target.value)} rows={2} maxLength={2000}
                    placeholder="分享一句读书笔记或讨论…" className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" />
                  <Button type="button" size="sm" disabled={busy || !postBody.trim()} onClick={() => void submitPost()}>发言</Button>
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">加入小组后即可绑定作品、更新进度和参与讨论。</p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
