import { useCallback, useEffect, useRef, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/common/page-header'
import { InlineLoading, LoadingSkeleton } from '@/components/common/state'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ProgressMeter } from '@/components/common/progress-meter'
import { ProgressRing } from '@/components/common/progress-ring'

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

interface WorkOption {
  id: number
  title: string
  authors: string[]
  year: number
}

function ReadingGroupsPage() {
  const { isAuthenticated, user } = useAuth()
  const [groups, setGroups] = useState<GroupSummary[]>([])
  const [myGroups, setMyGroups] = useState<GroupSummary[]>([])
  const [scope, setScope] = useState<'public' | 'mine'>('public')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [selected, setSelected] = useState<GroupDetail | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'private'>('public')
  const [resourceId, setResourceId] = useState('')
  const [workQuery, setWorkQuery] = useState('')
  const [workResults, setWorkResults] = useState<WorkOption[] | null>(null)
  const [workSearching, setWorkSearching] = useState(false)
  const [workSearchError, setWorkSearchError] = useState(false)
  const [inviteName, setInviteName] = useState('')
  const [postBody, setPostBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [progressDraft, setProgressDraft] = useState<Record<number, string>>({})
  const [detailLoadingId, setDetailLoadingId] = useState<number | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const openSeq = useRef(0)

  const loadGroups = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    let ok = true
    const requests: Promise<void>[] = [
      api
        .get<GroupSummary[]>('/reader/reading-groups')
        .then((res) => setGroups(res.data))
        .catch(() => {
          ok = false
        }),
    ]
    if (isAuthenticated) {
      requests.push(
        api
          .get<GroupSummary[]>('/reader/reading-groups', { params: { mine: true } })
          .then((res) => setMyGroups(res.data))
          .catch(() => {
            ok = false
          }),
      )
    } else {
      setMyGroups([])
    }
    await Promise.all(requests)
    if (!ok) setLoadError(true)
    setLoading(false)
  }, [isAuthenticated])

  const openGroup = useCallback(async (id: number) => {
    const seq = ++openSeq.current
    setDetailLoadingId(id)
    try {
      const res = await api.get<GroupDetail>(`/reader/reading-groups/${id}`)
      if (seq !== openSeq.current) return
      setSelected(res.data)
      setProgressDraft(Object.fromEntries(res.data.works.map((w) => [w.id, String(w.progress_percent)])))
      setPostBody('')
    } catch {
      if (seq === openSeq.current) toast.error('打开小组失败')
    } finally {
      if (seq === openSeq.current) setDetailLoadingId(null)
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
      if (visibility === 'private') setScope('mine')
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
    setBusy(true)
    try {
      await api.delete(`/reader/reading-groups/${selected.id}`)
      openSeq.current += 1
      setDetailLoadingId(null)
      toast.success('小组已解散')
      setSelected(null)
      await loadGroups()
    } catch {
      toast.error('解散失败，只有创建者可以操作')
    } finally {
      setBusy(false)
      setDeleteOpen(false)
    }
  }

  const inviteMember = async () => {
    if (!selected) return
    const username = inviteName.trim()
    if (!username) {
      toast.error('填写要邀请的用户名')
      return
    }
    setBusy(true)
    try {
      await api.post(`/reader/reading-groups/${selected.id}/members`, { username })
      setInviteName('')
      toast.success('已邀请成员加入小组')
      await Promise.all([loadGroups(), openGroup(selected.id)])
    } catch {
      toast.error('邀请失败，请确认用户名是否正确')
    } finally { setBusy(false) }
  }

  const searchWorks = async () => {
    const q = workQuery.trim()
    if (!q) {
      toast.error('输入作品标题、作者或关键词')
      return
    }
    setWorkSearching(true)
    setWorkSearchError(false)
    try {
      const res = await api.get<{ data: WorkOption[] }>('/catalog', {
        params: { q, page_size: 6 },
      })
      setWorkResults(res.data.data ?? [])
    } catch {
      setWorkResults([])
      setWorkSearchError(true)
    } finally {
      setWorkSearching(false)
    }
  }

  const addWork = async (targetId?: number) => {
    if (!selected) return
    const rid = targetId ?? Number(resourceId)
    if (!Number.isInteger(rid) || rid <= 0) {
      toast.error('选择搜索结果里的作品，或填写作品编号（例如 232）')
      return
    }
    setBusy(true)
    try {
      await api.post(`/reader/reading-groups/${selected.id}/works`, { resource_id: rid })
      setResourceId('')
      setWorkResults(null)
      setWorkQuery('')
      toast.success('已绑定作品')
      await Promise.all([openGroup(selected.id), loadGroups()])
    } catch {
      toast.error('绑定失败，请确认作品已公开且编号存在')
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
      toast.success('已发言')
      await openGroup(selected.id)
    } catch {
      toast.error('发言失败，请先加入小组')
    } finally { setBusy(false) }
  }

  const visibleGroups = scope === 'mine' ? myGroups : groups
  const isOwner = Boolean(selected && user?.id === selected.owner_id)

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <PageHeader
        title="阅读小组"
        description="创建一个共读主题，绑定大家要读的作品，记录共同进度，把讨论聚在同一个地方。"
      />

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-label="创建阅读小组">
        {!isAuthenticated ? (
          <p className="text-sm text-muted-foreground">
            <Link to="/login" search={{ redirect: '/reading-groups' }} className="text-primary underline underline-offset-2">登录</Link>
            {' '}后可以创建或加入共读小组。
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto_auto]">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="小组名字，例如：周末共读" aria-label="小组名字"
              className="rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-primary" />
            <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="一句简介（可选）" aria-label="小组简介"
              className="rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-primary" />
            <select value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
              aria-label="小组可见范围"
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
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={scope === 'public'}
              onClick={() => setScope('public')}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${scope === 'public' ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:border-primary/50'}`}
            >
              公开小组 · {groups.length}
            </button>
            {isAuthenticated && (
              <button
                type="button"
                aria-pressed={scope === 'mine'}
                onClick={() => setScope('mine')}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${scope === 'mine' ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:border-primary/50'}`}
              >
                我的小组 · {myGroups.length}
              </button>
            )}
          </div>
          {loadError && (
            <div role="alert" className="rounded-xl border border-destructive/40 p-4 text-sm text-destructive">
              小组列表加载失败。
              <button type="button" className="ml-2 underline" onClick={() => void loadGroups()}>重试</button>
            </div>
          )}
          {loading ? (
            <LoadingSkeleton rows={3} className="py-2" />
          ) : !loadError && visibleGroups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
              {scope === 'mine' ? '还没有加入任何小组；可以自己创建一个，或点“公开小组”查看。' : '还没有公开小组，来创建第一个。'}
            </p>
          ) : visibleGroups.map((group) => (
            <button key={group.id} type="button" onClick={() => void openGroup(group.id)}
              aria-busy={detailLoadingId === group.id}
              className={`motion-card w-full rounded-xl border p-4 text-left hover:border-primary/50 ${selected?.id === group.id ? 'border-primary bg-primary/5' : 'border-border bg-card'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                  <span className="truncate">{group.name}</span>
                  {group.visibility === 'private' && <span className="shrink-0 rounded border px-1 text-[12px] text-muted-foreground">私密</span>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{group.member_count} 人 · {group.work_count} 篇</span>
              </div>
              {group.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{group.description}</p>}
              <p className="mt-2 text-xs text-muted-foreground">创建者 {group.owner_name || `#${group.owner_id}`}{group.is_member ? ' · 已加入' : ''}</p>
            </button>
          ))}
        </section>

        <section
          aria-label="小组详情"
          aria-busy={detailLoadingId != null}
          className="rounded-xl border border-border bg-card p-4 sm:p-5"
        >
          {detailLoadingId != null && !selected ? (
            <div className="py-10">
              <InlineLoading label="正在打开小组…" />
            </div>
          ) : !selected ? (
            <p className="text-sm text-muted-foreground">从列表中选择一个小组，查看共读书目与讨论。</p>
          ) : (
            <div key={selected.id} className="motion-swap">
              {detailLoadingId != null && (
                <div className="mb-3 flex justify-end">
                  <InlineLoading label="正在更新…" />
                </div>
              )}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
                    {selected.name}
                    {selected.visibility === 'private' && <span className="rounded border px-1.5 py-0.5 text-xs font-normal text-muted-foreground">私密小组</span>}
                  </h2>
                  {selected.description && <p className="mt-1 text-sm text-muted-foreground">{selected.description}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">创建者 {selected.owner_name || `#${selected.owner_id}`} · {selected.member_count} 人</p>
                </div>
                <div className="flex gap-2">
                  {!selected.is_member && (
                    <Button type="button" size="sm" onClick={() => void joinGroup(selected.id)}>加入小组</Button>
                  )}
                  {isOwner && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setDeleteOpen(true)}>解散小组</Button>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-border bg-background/60 p-3 sm:flex-row sm:gap-5 sm:p-4">
                <ProgressRing
                  value={selected.works.length
                    ? selected.works.reduce((sum, work) => sum + work.progress_percent, 0) / selected.works.length
                    : 0}
                  label="平均共读进度"
                  caption={selected.works.length ? `${selected.works.length} 篇共读` : '暂无书目'}
                  size={104}
                />
                <div className="grid w-full min-w-0 flex-1 grid-cols-3 gap-2">
                  {[
                    { label: '成员', value: selected.member_count },
                    { label: '共读书目', value: selected.works.length },
                    { label: '组内讨论', value: selected.posts.length },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border border-border/70 bg-card px-2 py-2.5 text-center sm:px-3 sm:text-left">
                      <p className="text-xl font-semibold leading-none tabular-nums sm:text-2xl">{item.value}</p>
                      <p className="mt-1.5 text-xs text-muted-foreground">{item.label}</p>
                    </div>
                  ))}
                </div>
              </div>

              {isOwner && (
                <div className="mt-4 flex flex-wrap gap-2 rounded-lg border border-dashed border-border p-3">
                  <input value={inviteName} onChange={(e) => setInviteName(e.target.value)} maxLength={80}
                    placeholder="邀请成员：输入站内用户名"
                    aria-label="邀请成员用户名"
                    className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm" />
                  <Button type="button" size="sm" variant="outline" disabled={busy || !inviteName.trim()} onClick={() => void inviteMember()}>邀请成员</Button>
                </div>
              )}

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
                    <ProgressMeter
                      value={work.progress_percent}
                      label={`${work.resource_title} 共读进度`}
                      valueText={`进度 ${work.progress_percent}%`}
                      showValue={false}
                      height="sm"
                      index={selected.works.indexOf(work)}
                      className="mt-2"
                    />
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
                <div className="mt-3 space-y-2 rounded-lg border border-border p-3">
                  <div className="flex gap-2">
                    <input value={workQuery}
                      onChange={(e) => setWorkQuery(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void searchWorks() } }}
                      placeholder="搜索要共读的作品标题、作者或关键词"
                      aria-label="搜索要共读的作品"
                      className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm" />
                    <Button type="button" size="sm" variant="outline" disabled={workSearching} aria-busy={workSearching} onClick={() => void searchWorks()}>
                      {workSearching ? (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Search className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {workSearching ? '搜索中…' : '搜索作品'}
                    </Button>
                  </div>
                  {workSearchError && <p className="text-xs text-destructive">作品搜索失败，请稍后再试。</p>}
                  {workResults && !workSearchError && (
                    workResults.length === 0 ? (
                      <p className="text-xs text-muted-foreground">没有找到匹配的公开作品，换个关键词试试。</p>
                    ) : (
                      <ul className="max-h-52 space-y-1 overflow-y-auto">
                        {workResults.map((work) => (
                          <li key={work.id} className="flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 hover:bg-muted/50">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{work.title}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                #{work.id} · {work.authors?.join(', ') || '佚名'} · {work.year}
                              </span>
                            </span>
                            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void addWork(work.id)}>绑定</Button>
                          </li>
                        ))}
                      </ul>
                    )
                  )}
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
                    <span className="text-xs text-muted-foreground">知道作品编号？</span>
                    <input value={resourceId} onChange={(e) => setResourceId(e.target.value)} inputMode="numeric" placeholder="例如 232"
                      aria-label="作品编号"
                      className="w-24 rounded-md border border-border bg-background px-2 py-1 text-xs" />
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void addWork()}>按编号绑定</Button>
                  </div>
                </div>
              )}

              <h3 className="mt-6 text-sm font-semibold">组内讨论</h3>
              <ul className="mt-2 space-y-2">
                {selected.posts.length === 0 && <li className="text-xs text-muted-foreground">还没有讨论，先说一句。</li>}
                {selected.posts.map((post) => (
                  <li key={post.id} className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    <p className="text-xs text-muted-foreground">{post.username || `用户 #${post.user_id}`}</p>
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

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="解散这个小组？"
        description={selected ? `「${selected.name}」里的共读书目与讨论会一并删除，且无法恢复。` : undefined}
        confirmText="解散小组"
        cancelText="再想想"
        destructive
        onConfirm={() => void deleteGroup()}
      />
    </div>
  )
}
