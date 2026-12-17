import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { requireEditorGuard } from '@/lib/route-guards'
import { AdminModuleLayout, type AdminSectionGroup } from '@/components/admin/admin-section-tabs'
import { Activity, BarChart3, KeyRound, ScrollText } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import AccessSettingsPage from '@/components/admin/pages/system/access-settings'
import SystemHealthPage from '@/components/admin/pages/system/system-health'
import AuditLogsPage from '@/components/admin/pages/system/audit-logs'
import OpsReportPage from '@/components/admin/pages/system/ops-report'

type SectionKey = 'access' | 'health' | 'audit' | 'ops'

interface SystemSearch {
  section?: string
}

const GROUPS: readonly AdminSectionGroup<SectionKey>[] = [
  {
    key: 'gate',
    label: '门禁',
    caption: '开放与注册',
    items: [
      {
        key: 'access',
        label: '访问设置',
        description: '公开范围、注册方式与地区限制',
        icon: KeyRound,
      },
    ],
  },
  {
    key: 'runtime',
    label: '运行与留痕',
    caption: '健康、审计与报告',
    items: [
      {
        key: 'health',
        label: '运行与数据',
        description: '服务状态、数据库与统计',
        icon: Activity,
      },
      {
        key: 'audit',
        label: '审计日志',
        description: '后台关键动作留痕',
        icon: ScrollText,
      },
      {
        key: 'ops',
        label: '周期报告',
        description: '周报、月报与年报导出',
        icon: BarChart3,
      },
    ],
  },
]

function isSectionKey(value: string | undefined): value is SectionKey {
  return value === 'access' || value === 'health' || value === 'audit' || value === 'ops'
}

export const Route = createFileRoute('/admin/system')({
  validateSearch: (search: Record<string, unknown>): SystemSearch => ({
    section: typeof search.section === 'string' ? search.section : undefined,
  }),
  beforeLoad: () => requireEditorGuard(),
  component: AdminSystemPage,
})

function AdminSystemPage() {
  const navigate = useNavigate()
  const { isAdmin, user } = useAuth()
  const roles = user?.roles ?? []
  const isChief =
    isAdmin ||
    roles.some((role) => ['chief_editor', 'deputy_editor', 'editor_in_chief'].includes(role))
  const { section: sectionParam } = Route.useSearch()
  const [section, setSection] = useState<SectionKey>('access')
  // 普通编辑只开放“访问设置”；主编/副主编看完整系统域（健康、审计、周期报告），
  // 但安全重载和密钥状态仍由 is_admin 独占。
  const visibleGroups = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => isChief || item.key === 'access'),
  })).filter((group) => group.items.length > 0)
  const activeSection: SectionKey = isChief ? section : 'access'

  useEffect(() => {
    if (isChief && isSectionKey(sectionParam)) setSection(sectionParam)
    if (!isChief) setSection('access')
  }, [isChief, sectionParam])

  const changeSection = (next: SectionKey) => {
    if (!isChief && next !== 'access') return
    setSection(next)
    navigate({ to: '/admin/system', search: { section: next }, replace: true })
  }

  return (
    <AdminModuleLayout
      eyebrow="系统与安全"
      title="系统域"
      summary="门禁设置和运行留痕分开：谁能进来、谁在操作、系统跑得怎么样，各归各的模块。"
      groups={visibleGroups}
      active={activeSection}
      onChange={changeSection}
    >
      {activeSection === 'access' ? <AccessSettingsPage /> : null}
      {activeSection === 'health' ? <SystemHealthPage /> : null}
      {activeSection === 'audit' ? <AuditLogsPage /> : null}
      {activeSection === 'ops' ? <OpsReportPage /> : null}
    </AdminModuleLayout>
  )
}
