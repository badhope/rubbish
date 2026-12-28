import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Download, MoreHorizontal, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import {
  useAdminUsers,
  useAssignRole,
  useCreateAdminUser,
  useGrantUserXp,
  useRevokeRole,
  useSetUserActive,
  useSetUserAdmin,
  useUpdateUserAreas,
} from '@/hooks/api/use-modules'
import { useAuth } from '@/hooks/use-auth'
import { preflightFailureSummary, useAdminPreflight } from '@/hooks/use-admin-preflight'
import type { AssignableRole, UserResponse } from '@/lib/types'
import { downloadBlob, extractError, formatDateTime, inferTotalPagesFromFullPage } from '@/lib/utils'
import { roleLabel } from '@/lib/role-labels'
import { DisciplinePicker } from '@/components/settings/discipline-picker'
import { PageHeader } from '@/components/common/page-header'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PreflightResults } from '@/components/admin/preflight-results'
import { Pagination } from '@/components/common/pagination'
import { EmptyState, ErrorState, Loading } from '@/components/common/state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

const PAGE_SIZE = 50

/** CSV 里的公式注入防护：以 = + - @ 开头的值先加单引号，Excel 只当文本。 */
function csvCell(value: unknown): string {
  let text = String(value ?? '')
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

function exportMembersCsv(rows: UserResponse[]) {
  const header = ['ID', '用户名', '邮箱', '内容线角色', '平台管理员', '状态', '邮箱验证', '等级', '科目领域数', '审稿领域数', '注册时间']
  const lines = rows.map((u) => [
    u.id,
    u.username,
    u.email,
    (u.roles ?? []).map(roleLabel).join('、'),
    u.is_admin ? '是' : '否',
    u.is_active ? '启用' : '禁用',
    u.is_email_verified ? '已验证' : '未验证',
    u.level ?? 1,
    (u.subject_disciplines ?? []).length,
    (u.reviewer_disciplines ?? []).length,
    formatDateTime(u.created_at),
  ].map(csvCell).join(','))
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
  const blob = new Blob(['\uFEFF' + [header.map(csvCell).join(','), ...lines].join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  })
  downloadBlob(blob, '', `rubbish-members-${stamp}.csv`)
}

// 与后端 ASSIGNABLE_ROLES 一致；admin 角色由 is_admin 控制，不在此处。
// 作者/读者是"身份"不是"角色"：读者=注册即得、作者=确认《作品规范》
// 即得，不由管理员手工分配（2026-11 收窄口径，授权只管内容整理线）。
const ASSIGNABLE_ROLES: AssignableRole[] = [
  'chief_editor',
  'deputy_editor',
  'board_editor',
  'reviewer',
  'senior_reviewer',
  'editor',
  'section_editor',
  'shop_manager',
]




export default function AdminUsersPage() {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState({
    email: '',
    username: '',
    role: 'reviewer' as AssignableRole,
    note: '',
  })
  const [createError, setCreateError] = useState('')
  // The menu is gone when its confirmation closes. Keep the actual opener
  // so keyboard users return to the same row or mobile card on cancellation.
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null)
  const menuOpener = useRef<HTMLButtonElement | null>(null)
  const rememberOpener = (event: SyntheticEvent<HTMLButtonElement>) => {
    menuOpener.current = event.currentTarget
  }
  const restoreOpener = (event: Event) => {
    const button = menuOpener.current
    if (!button?.isConnected || button.disabled) return
    event.preventDefault()
    button.focus({ preventScroll: true })
  }
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const [pendingUserAction, setPendingUserAction] = useState<{
    user: UserResponse
    action: 'active' | 'admin'
  } | null>(null)
  const [pendingRoleAction, setPendingRoleAction] = useState<{
    user: UserResponse
    role: AssignableRole
    has: boolean
  } | null>(null)
  // 300ms 防抖：输入每个字母都打一次 /admin/users 会造成请求风暴，
  // 且乱序返回可能让列表"倒退"。防抖后 keystroke 只更新输入框值。
  const [debouncedQuery, setDebouncedQuery] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(query.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(t)
  }, [query])
  const offset = (page - 1) * PAGE_SIZE
  // 服务端过滤：本地过滤只能看到当前这一页，用户超过 50 个后搜不到老账号。
  const { data, isLoading, isError, refetch } = useAdminUsers(PAGE_SIZE, offset, debouncedQuery)
  useEffect(() => {
    setSelected(new Set())
  }, [page, debouncedQuery])
  const setActiveMut = useSetUserActive()
  const setAdminMut = useSetUserAdmin()
  const assignRoleMut = useAssignRole()
  const revokeRoleMut = useRevokeRole()
  const createUserMut = useCreateAdminUser()
  const grantXpMut = useGrantUserXp()
  const updateAreasMut = useUpdateUserAreas()
  const [grantTarget, setGrantTarget] = useState<UserResponse | null>(null)
  const [grantPoints, setGrantPoints] = useState('100')
  const [grantNote, setGrantNote] = useState('')
  const [grantError, setGrantError] = useState('')
  const [areasTarget, setAreasTarget] = useState<UserResponse | null>(null)
  const [areasSubjects, setAreasSubjects] = useState<string[]>([])
  const [areasReviewer, setAreasReviewer] = useState<string[]>([])
  const [areasTags, setAreasTags] = useState('')
  const [areasError, setAreasError] = useState('')
  const { user, isAdmin } = useAuth()
  const createPreflight = useAdminPreflight()
  const grantPreflight = useAdminPreflight()
  const areasPreflight = useAdminPreflight()
  const quickPreflight = useAdminPreflight()
  // These four operations share a preflight runner. A second check would
  // discard the first one while the administrator is waiting for it.
  const changingMember = quickPreflight.checking || setActiveMut.isPending ||
    setAdminMut.isPending || assignRoleMut.isPending || revokeRoleMut.isPending

  // 后端返回裸数组无 meta，totalPages 用「当前页是否满页」推断（与审计日志页共用）。
  const totalPages = inferTotalPagesFromFullPage(data ?? [], PAGE_SIZE, page)

  // 搜索由服务端完成（分页前过滤）；这里不再二次过滤，
  // 否则「搜到了但被本地条件筛掉」会把结果又变空。
  const filtered = data ?? []
  const selectedRows = filtered.filter((u) => selected.has(u.id))
  const allSelected = filtered.length > 0 && selectedRows.length === filtered.length
  const someSelected = selectedRows.length > 0 && !allSelected
  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (filtered.every((u) => next.has(u.id))) {
        filtered.forEach((u) => next.delete(u.id))
      } else {
        filtered.forEach((u) => next.add(u.id))
      }
      return next
    })
  }
  const toggleOne = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const onToggleActive = async (u: UserResponse) => {
    try {
      const check = await quickPreflight.run('member_active', { user_id: u.id, is_active: !u.is_active })
      if (!check) {
        toast.error(quickPreflight.error || '检查没有完成，可再试一次。')
        return
      }
      if (check.status === 'fail') {
        toast.info(preflightFailureSummary(check))
        return
      }
      await setActiveMut.mutateAsync({ userId: u.id, isActive: !u.is_active })
      toast.success(u.is_active ? '已禁用' : '已启用')
    } catch (err) {
      toast.error(extractError(err, '没能更改账号状态，可再试一次'))
    }
  }

  const onToggleAdmin = async (u: UserResponse) => {
    try {
      const check = await quickPreflight.run('member_admin', { user_id: u.id, is_admin: !u.is_admin })
      if (!check) {
        toast.error(quickPreflight.error || '检查没有完成，可再试一次。')
        return
      }
      if (check.status === 'fail') {
        toast.info(preflightFailureSummary(check))
        return
      }
      await setAdminMut.mutateAsync({ userId: u.id, isAdmin: !u.is_admin })
      toast.success(u.is_admin ? '已取消管理员' : '已设为平台管理员')
    } catch (err) {
      toast.error(extractError(err, '没能更改管理员状态，可再试一次'))
    }
  }

  // 角色勾选先进入确认弹窗，确认后才撤销/分配。
  const onToggleRole = async (
    u: UserResponse,
    role: AssignableRole,
    has: boolean,
  ) => {
    try {
      const check = await quickPreflight.run('member_role', {
        user_id: u.id,
        role,
        action: has ? 'revoke' : 'assign',
      })
      if (!check) {
        toast.error(quickPreflight.error || '检查没有完成，可再试一次。')
        return
      }
      if (check.status === 'fail') {
        toast.info(preflightFailureSummary(check))
        return
      }
      if (has) {
        await revokeRoleMut.mutateAsync({ userId: u.id, role })
        toast.success(`已撤销 ${roleLabel(role)} 角色`)
      } else {
        await assignRoleMut.mutateAsync({ userId: u.id, role })
        toast.success(`已分配 ${roleLabel(role)} 角色`)
      }
    } catch (err) {
      toast.error(extractError(err, '没能更改角色分配，可再试一次'))
    }
  }

  const openAreas = (u: UserResponse) => {
    setAreasTarget(u)
    setAreasSubjects(u.subject_disciplines ?? [])
    setAreasReviewer(u.reviewer_disciplines ?? [])
    setAreasTags((u.reviewer_tags ?? []).join('、'))
    setAreasError('')
    areasPreflight.reset()
    setOpenMenuKey(null)
  }

  const userMenu = (u: UserResponse, roles: string[], isSelf: boolean, menuKey: string) => (
                      <DropdownMenu
                        open={openMenuKey === menuKey}
                        onOpenChange={(open) => setOpenMenuKey((current) => open ? menuKey : current === menuKey ? null : current)}
                      >
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost" size="icon-sm" disabled={isSelf || changingMember}
                            aria-label="用户操作" aria-busy={changingMember}
                            onPointerDownCapture={rememberOpener}
                            onKeyDownCapture={rememberOpener}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuLabel>用户操作</DropdownMenuLabel>
                          <DropdownMenuItem onSelect={(e) => { e.preventDefault(); openAreas(u) }}>
                            领域资料
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={(e) => {
                              e.preventDefault()
                              setPendingUserAction({ user: u, action: 'active' })
                              setOpenMenuKey(null)
                            }}
                            disabled={setActiveMut.isPending}
                          >
                            {u.is_active ? '禁用账号' : '启用账号'}
                          </DropdownMenuItem>
                          {/* 平台管理员提权只给站务管理员；主编能管内容线角色，但不能改平台提权。 */}
                          {isAdmin ? (
                            <>
                              <DropdownMenuItem
                                onSelect={(e) => {
                                  e.preventDefault()
                                  setPendingUserAction({ user: u, action: 'admin' })
                                  setOpenMenuKey(null)
                                }}
                                disabled={setAdminMut.isPending}
                                className={u.is_admin ? 'text-destructive' : ''}
                              >
                                {u.is_admin ? '取消平台管理员' : '设为平台管理员'}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          ) : null}
                          <DropdownMenuLabel>经验</DropdownMenuLabel>
                          <DropdownMenuItem
                            onSelect={(e) => {
                              e.preventDefault()
                              setGrantTarget(u)
                              setGrantPoints('100')
                              setGrantNote('')
                              setGrantError('')
                              grantPreflight.reset()
                              setOpenMenuKey(null)
                            }}
                          >
                            发放经验
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel>内容整理线角色分配</DropdownMenuLabel>
                          {ASSIGNABLE_ROLES.map((role) => {
                            const checked = roles.includes(role)
                            const pending =
                              (assignRoleMut.isPending && assignRoleMut.variables?.userId === u.id && assignRoleMut.variables?.role === role) ||
                              (revokeRoleMut.isPending && revokeRoleMut.variables?.userId === u.id && revokeRoleMut.variables?.role === role)
                            return (
                              <DropdownMenuCheckboxItem
                                key={role}
                                checked={checked}
                                disabled={pending}
                                onSelect={(e) => {
                                  e.preventDefault()
                                  setPendingRoleAction({ user: u, role, has: checked })
                                  setOpenMenuKey(null)
                                }}
                              >
                                {roleLabel(role)}
                              </DropdownMenuCheckboxItem>
                            )
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
  )

  return (
    <div>
      <PageHeader
        title="成员管理"
        description="管理用户、启用状态与社区角色分配；科目领域与审稿人领域可从行末菜单代改。读者身份=注册即得，作者身份=确认《边界与处理》即得，均不在此分配。"
        actions={
          <div className="flex items-center gap-2">
            {data ? <Badge variant="secondary">本页 {data.length} 人</Badge> : null}
            <Button size="sm" onClick={() => { createPreflight.reset(); setCreateOpen(true) }}>
              <Plus className="mr-1 h-4 w-4" />
              新增成员
            </Button>
          </div>
        }
      />

      <div className="mb-4 max-w-sm">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索用户名或邮箱"
            className="pl-8"
          />
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <ErrorState message="用户列表加载失败，可重试。" onRetry={() => refetch()} />
      ) : filtered.length === 0 ? (
        <EmptyState title="暂无用户" />
      ) : (
        <>
          <div className="mb-3 flex animate-in flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs fade-in-0 slide-in-from-top-1 motion-reduce:animate-none">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected
                }}
                onChange={toggleAll}
                className="h-3.5 w-3.5 accent-primary"
                aria-label="全选本页成员"
              />
              全选本页
            </label>
            <span className="text-muted-foreground" aria-live="polite">
              {selectedRows.length > 0 ? `已选 ${selectedRows.length} 人` : '勾选后可导出本页成员'}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              disabled={selectedRows.length === 0}
              onClick={() => {
                exportMembersCsv(selectedRows)
                toast.success(`已导出 ${selectedRows.length} 位成员`)
              }}
            >
              <Download className="mr-1 h-3.5 w-3.5" />
              导出选中
            </Button>
          </div>
          <div className="space-y-2 sm:hidden">
          {filtered.map((u) => {
            const roles = u.roles ?? []
            return (
              <div key={u.id} className={selected.has(u.id) ? 'rounded-lg border border-primary/30 bg-primary/[0.03] p-4' : 'rounded-lg border bg-card p-4'}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2">
                    <input
                      type="checkbox"
                      checked={selected.has(u.id)}
                      onChange={() => toggleOne(u.id)}
                      className="mt-1 h-4 w-4 shrink-0 accent-primary"
                      aria-label={`选择成员 ${u.username}`}
                    />
                  <div className="min-w-0">
                    <p className="font-medium">
                      {u.username}
                      <span className="ml-2 text-[11px] font-normal text-muted-foreground">活跃 Lv {u.level ?? 1}</span>
                    </p>
                    <p className="mt-1 break-all text-xs text-muted-foreground">{u.email}</p>
                  </div>
                  </div>
                  {userMenu(u, roles, user?.id === u.id, `card-${u.id}`)}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {roles.length === 0 ? (
                    <span className="text-xs text-muted-foreground">无内容线角色</span>
                  ) : (
                    roles.map((role) => (
                      <Badge key={role} variant="outline" className="text-xs">
                        {roleLabel(role)}
                      </Badge>
                    ))
                  )}
                  {u.is_admin ? <Badge className="text-xs">平台管理员</Badge> : null}
                  <Badge variant={u.is_active ? 'default' : 'destructive'} className="whitespace-nowrap text-xs">
                    {u.is_active ? '启用' : '禁用'}
                  </Badge>
                  <Badge variant={u.is_email_verified ? 'default' : 'outline'} className="whitespace-nowrap text-xs">
                    {u.is_email_verified ? '已验证' : '未验证'}
                  </Badge>
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  注册 {formatDateTime(u.created_at)}
                  {(u.subject_disciplines ?? []).length > 0 || (u.reviewer_disciplines ?? []).length > 0
                    ? ` · 科目 ${(u.subject_disciplines ?? []).length} · 审稿 ${(u.reviewer_disciplines ?? []).length}`
                    : ' · 未填领域'}
                </p>
              </div>
            )
          })}
        </div>

          <div className="hidden rounded-md border sm:block">
            <Table className="admin-table">
            <TableHeader>
              <TableRow>
                <TableHead data-sticky="first" className="w-10">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected
                    }}
                    onChange={toggleAll}
                    className="h-3.5 w-3.5 accent-primary"
                    aria-label="全选本页成员"
                  />
                </TableHead>
                <TableHead data-sticky="first">用户名</TableHead>
                <TableHead>邮箱</TableHead>
                <TableHead>角色</TableHead>
                <TableHead>平台管理</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>邮箱验证</TableHead>
                <TableHead>注册时间</TableHead>
                <TableHead data-sticky="last" className="w-12 text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((u) => {
                // 后端会拒绝自助改 active，前端直接禁用当前 admin 自己那行
                const isSelf = user?.id === u.id
                const roles = u.roles ?? []
                return (
                  <TableRow key={u.id} data-state={selected.has(u.id) ? 'selected' : undefined}>
                    <TableCell data-sticky="first" className="w-10">
                      <input
                        type="checkbox"
                        checked={selected.has(u.id)}
                        onChange={() => toggleOne(u.id)}
                        className="h-3.5 w-3.5 accent-primary"
                        aria-label={`选择成员 ${u.username}`}
                      />
                    </TableCell>
                    <TableCell data-sticky="first" className="font-medium">
                      <span>{u.username}</span>
                      <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                        活跃 Lv {u.level ?? 1}
                      </span>
                      <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                        {(u.subject_disciplines ?? []).length > 0 || (u.reviewer_disciplines ?? []).length > 0
                          ? [
                              (u.subject_disciplines ?? []).length > 0
                                ? `科目 ${(u.subject_disciplines ?? []).length}`
                                : null,
                              (u.reviewer_disciplines ?? []).length > 0
                                ? `审稿 ${(u.reviewer_disciplines ?? []).length}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : '未填领域'}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[220px] truncate text-muted-foreground" title={u.email}>
                      {u.email}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {roles.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          roles.map((r) => (
                            <Badge key={r} variant="outline" className="whitespace-nowrap text-xs">
                              {roleLabel(r)}
                            </Badge>
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.is_admin ? 'default' : 'secondary'} className="whitespace-nowrap">
                        {u.is_admin ? '是' : '否'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.is_active ? 'default' : 'destructive'} className="whitespace-nowrap">
                        {u.is_active ? '启用' : '禁用'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.is_email_verified ? 'default' : 'outline'} className="whitespace-nowrap">
                        {u.is_email_verified ? '已验证' : '未验证'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDateTime(u.created_at)}
                    </TableCell>
                    <TableCell data-sticky="last" className="text-right">{userMenu(u, roles, isSelf, `row-${u.id}`)}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          </div>
        </>
      )}

      {data && (
        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>新增成员</DialogTitle>
            <DialogDescription>
              直接创建内容整理账号并指派角色；对方无需注册，用邮箱验证码登录后即可开始工作。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="create-email">邮箱</Label>
              <Input
                id="create-email"
                type="email"
                value={createForm.email}
                onChange={(e) => setCreateForm((v) => ({ ...v, email: e.target.value }))}
                placeholder="name@example.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="create-username">用户名</Label>
              <Input
                id="create-username"
                value={createForm.username}
                onChange={(e) => setCreateForm((v) => ({ ...v, username: e.target.value }))}
                placeholder="用于登录与署名"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="create-role">角色</Label>
              <select
                id="create-role"
                value={createForm.role}
                onChange={(e) =>
                  setCreateForm((v) => ({ ...v, role: e.target.value as AssignableRole }))
                }
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {ASSIGNABLE_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="create-note">邀请留言（可选）</Label>
              <Textarea
                id="create-note"
                rows={3}
                maxLength={300}
                value={createForm.note}
                onChange={(e) => setCreateForm((v) => ({ ...v, note: e.target.value }))}
                placeholder="例：请负责本组合方法学作品的互评。"
              />
            </div>
            {createError && <p className="text-sm text-destructive">{createError}</p>}
            {createPreflight.error ? <p className="text-sm text-destructive">{createPreflight.error}</p> : null}
            <PreflightResults result={createPreflight.result} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              disabled={createUserMut.isPending}
              onClick={async () => {
                setCreateError('')
                if (!createForm.email.trim() || !createForm.username.trim()) {
                  setCreateError('邮箱和用户名都必须填写')
                  return
                }
                try {
                  const check = await createPreflight.run('member_create', {
                    email: createForm.email.trim(),
                    username: createForm.username.trim(),
                    role: createForm.role,
                    note: createForm.note.trim(),
                  })
                  if (!check) {
                    setCreateError(createPreflight.error || '检查没有完成，可再试一次。')
                    return
                  }
                  if (check.status === 'fail') {
                    setCreateError(check.summary)
                    return
                  }
                  const res = await createUserMut.mutateAsync({
                    email: createForm.email.trim(),
                    username: createForm.username.trim(),
                    role: createForm.role,
                    note: createForm.note.trim(),
                  })
                  if (res.invite_sent) {
                    toast.success('账号已创建，邀请邮件已发送')
                  } else {
                    toast.warning(
                      `账号已创建，但邀请邮件发送失败：${res.invite_error || '请稍后让对方用邮箱验证码登录'}`,
                    )
                  }
                  setCreateOpen(false)
                  setCreateForm({ email: '', username: '', role: 'reviewer', note: '' })
                } catch (err) {
                  setCreateError(extractError(err, '创建失败'))
                }
              }}
            >
              {createUserMut.isPending ? '创建中…' : '创建并邀请'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={grantTarget !== null} onOpenChange={(open) => { if (!open) setGrantTarget(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>发放经验</DialogTitle>
            <DialogDescription>
              给 {grantTarget?.username ?? '该成员'}（活跃 Lv {grantTarget?.level ?? 1}）手动发放经验。
              用于内容整理贡献、活动奖励；备注会写进经验记录与审计日志。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="grant-points">经验</Label>
              <Input
                id="grant-points"
                type="number"
                min={1}
                max={10000}
                step={1}
                value={grantPoints}
                onChange={(e) => setGrantPoints(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">1–10000，按整数发放。</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grant-note">备注</Label>
              <Textarea
                id="grant-note"
                rows={3}
                maxLength={200}
                value={grantNote}
                onChange={(e) => setGrantNote(e.target.value)}
                placeholder="例：本组合方法学合集内容整理贡献。"
              />
              <p className="text-right text-xs text-muted-foreground">{grantNote.length}/200</p>
            </div>
            {grantError && <p className="text-sm text-destructive">{grantError}</p>}
            {grantPreflight.error ? <p className="text-sm text-destructive">{grantPreflight.error}</p> : null}
            <PreflightResults result={grantPreflight.result} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGrantTarget(null)}>取消</Button>
            <Button
              disabled={grantXpMut.isPending}
              onClick={async () => {
                setGrantError('')
                if (!grantTarget) return
                const points = Number(grantPoints)
                if (!Number.isInteger(points) || points < 1 || points > 10000) {
                  setGrantError('经验必须是 1–10000 的整数')
                  return
                }
                const note = grantNote.trim()
                if (!note) {
                  setGrantError('请填写备注，方便之后核对')
                  return
                }
                try {
                  const check = await grantPreflight.run('member_xp', {
                    user_id: grantTarget.id,
                    points,
                    note,
                  })
                  if (!check) {
                    setGrantError(grantPreflight.error || '检查没有完成，可再试一次。')
                    return
                  }
                  if (check.status === 'fail') {
                    setGrantError(check.summary)
                    return
                  }
                  await grantXpMut.mutateAsync({ userId: grantTarget.id, points, note })
                  toast.success(`已给 ${grantTarget.username} 发放 ${points} 经验`)
                  setGrantTarget(null)
                } catch (err) {
                  setGrantError(extractError(err, '发放失败'))
                }
              }}
            >
              {grantXpMut.isPending ? '发放中…' : '确认发放'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={areasTarget !== null}
        onOpenChange={(open) => {
          if (!open) setAreasTarget(null)
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>领域资料</DialogTitle>
            <DialogDescription>
              代 {areasTarget?.username ?? '该成员'} 补齐科目领域与审稿人领域。科目领域会展示在公开主页；审稿人领域与审稿能力标签只用于互评匹配和站务审阅。改动会写审计日志。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <DisciplinePicker
                label="科目领域"
                value={areasSubjects}
                onChange={setAreasSubjects}
                max={6}
                helper="公开主页可见，最多 6 个。"
              />
              <DisciplinePicker
                label="审稿人领域"
                value={areasReviewer}
                onChange={setAreasReviewer}
                max={10}
                helper="只进互评匹配，最多 10 个。"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-area-tags">审稿能力标签</Label>
              <Input
                id="admin-area-tags"
                value={areasTags}
                maxLength={300}
                placeholder="如：质性研究、田野调查、统计分析、代码复现"
                onChange={(e) => setAreasTags(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                用顿号、逗号或分号分隔，最多 20 个；不会出现在公开主页。
              </p>
            </div>
            {areasError ? <p className="text-sm text-destructive">{areasError}</p> : null}
            {areasPreflight.error ? <p className="text-sm text-destructive">{areasPreflight.error}</p> : null}
            <PreflightResults result={areasPreflight.result} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAreasTarget(null)}>
              取消
            </Button>
            <Button
              disabled={updateAreasMut.isPending}
              onClick={async () => {
                if (!areasTarget) return
                setAreasError('')
                try {
                  const check = await areasPreflight.run('member_areas', {
                    user_id: areasTarget.id,
                    subject_disciplines: areasSubjects,
                    reviewer_disciplines: areasReviewer,
                    reviewer_tags: areasTags
                      .split(/[,，;；、\n]/)
                      .map((tag) => tag.trim())
                      .filter(Boolean)
                      .slice(0, 20),
                  })
                  if (!check) {
                    setAreasError(areasPreflight.error || '检查没有完成，可再试一次。')
                    return
                  }
                  if (check.status === 'fail') {
                    setAreasError(check.summary)
                    return
                  }
                  await updateAreasMut.mutateAsync({
                    userId: areasTarget.id,
                    subject_disciplines: areasSubjects,
                    reviewer_disciplines: areasReviewer,
                    reviewer_tags: areasTags
                      .split(/[,，;；、\n]/)
                      .map((tag) => tag.trim())
                      .filter(Boolean)
                      .slice(0, 20),
                  })
                  toast.success(`已更新 ${areasTarget.username} 的领域资料`)
                  setAreasTarget(null)
                } catch (err) {
                  setAreasError(extractError(err, '领域保存失败，可再试一次'))
                }
              }}
            >
              {updateAreasMut.isPending ? '保存中…' : '保存领域'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={pendingUserAction !== null}
        onCloseAutoFocus={restoreOpener}
        title={
          pendingUserAction?.action === 'admin'
            ? pendingUserAction.user.is_admin
              ? '取消这个账号的平台管理员权限？'
              : '设为平台管理员？'
            : pendingUserAction?.user.is_active
              ? '禁用这个账号？'
              : '启用这个账号？'
        }
        description={
          pendingUserAction
            ? pendingUserAction.action === 'admin'
              ? `账号「${pendingUserAction.user.username}」的平台管理员权限会立即${pendingUserAction.user.is_admin ? '取消' : '生效'}。`
              : pendingUserAction.user.is_active
                ? `账号「${pendingUserAction.user.username}」禁用后将无法登录和提交内容。`
                : `账号「${pendingUserAction.user.username}」会恢复登录和提交权限。`
            : undefined
        }
        confirmText={pendingUserAction?.action === 'admin' ? (pendingUserAction.user.is_admin ? '取消管理员' : '设为管理员') : pendingUserAction?.user.is_active ? '禁用账号' : '启用账号'}
        destructive={Boolean(
          (pendingUserAction?.action === 'admin' && pendingUserAction.user.is_admin) ||
            (pendingUserAction?.action === 'active' && pendingUserAction.user.is_active),
        )}
        onConfirm={() => {
          const target = pendingUserAction
          if (!target) return
          setPendingUserAction(null)
          if (target.action === 'admin') void onToggleAdmin(target.user)
          else void onToggleActive(target.user)
        }}
        onOpenChange={(open) => !open && setPendingUserAction(null)}
      />

      <ConfirmDialog
        open={pendingRoleAction !== null}
        onCloseAutoFocus={restoreOpener}
        title={
          pendingRoleAction?.has
            ? `撤销「${roleLabel(pendingRoleAction.role)}」角色？`
            : `分配「${pendingRoleAction ? roleLabel(pendingRoleAction.role) : ''}」角色？`
        }
        description={
          pendingRoleAction
            ? pendingRoleAction.has
              ? `账号「${pendingRoleAction.user.username}」会立即失去「${roleLabel(pendingRoleAction.role)}」的角色权限。`
              : `账号「${pendingRoleAction.user.username}」会立即获得「${roleLabel(pendingRoleAction.role)}」的角色权限。`
            : undefined
        }
        confirmText={pendingRoleAction?.has ? '撤销角色' : '分配角色'}
        destructive={Boolean(pendingRoleAction?.has)}
        onConfirm={() => {
          const target = pendingRoleAction
          if (!target) return
          setPendingRoleAction(null)
          void onToggleRole(target.user, target.role, target.has)
        }}
        onOpenChange={(open) => !open && setPendingRoleAction(null)}
      />
    </div>
  )
}
