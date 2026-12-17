import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { requireChiefGuard } from '@/lib/route-guards'
import { AdminModuleLayout, type AdminSectionGroup } from '@/components/admin/admin-section-tabs'
import { FileSignature, UserRoundCheck, Users } from 'lucide-react'
import UsersPage from '@/components/admin/pages/people/users'
import ClaimsPage from '@/components/admin/pages/people/claims'
import RolesPage from '@/components/admin/pages/people/roles'

type SectionKey = 'users' | 'claims' | 'roles'

interface PeopleSearch {
  section?: string
  /** 通知深链：定位到某一条认领申请。 */
  claim?: number
  /** 通知深链：定位到某一条角色申请。 */
  application?: number
}

const GROUPS: readonly AdminSectionGroup<SectionKey>[] = [
  {
    key: 'accounts',
    label: '账号',
    caption: '身份与状态',
    items: [
      {
        key: 'users',
        label: '成员管理',
        description: '账号、启用状态、角色与领域',
        icon: Users,
      },
    ],
  },
  {
    key: 'requests',
    label: '申请',
    caption: '等待处理',
    items: [
      {
        key: 'claims',
        label: '认领',
        description: '存量作品的作者认领',
        icon: FileSignature,
      },
      {
        key: 'roles',
        label: '角色申请',
        description: '互评成员与资深互评成员',
        icon: UserRoundCheck,
      },
    ],
  },
]

function isSectionKey(value: string | undefined): value is SectionKey {
  return value === 'users' || value === 'claims' || value === 'roles'
}

export const Route = createFileRoute('/admin/people')({
  validateSearch: (search: Record<string, unknown>): PeopleSearch => ({
    section: typeof search.section === 'string' ? search.section : undefined,
    claim:
      Number.isInteger(Number(search.claim)) && Number(search.claim) > 0
        ? Number(search.claim)
        : undefined,
    application:
      Number.isInteger(Number(search.application)) && Number(search.application) > 0
        ? Number(search.application)
        : undefined,
  }),
  beforeLoad: () => requireChiefGuard(),
  component: AdminPeoplePage,
})

function AdminPeoplePage() {
  const navigate = useNavigate()
  const { section: sectionParam, claim, application } = Route.useSearch()
  const [section, setSection] = useState<SectionKey>('users')

  useEffect(() => {
    if (isSectionKey(sectionParam)) setSection(sectionParam)
  }, [sectionParam])

  const changeSection = (next: SectionKey) => {
    setSection(next)
    navigate({ to: '/admin/people', search: { section: next }, replace: true })
  }

  return (
    <AdminModuleLayout
      eyebrow="成员与权限"
      title="成员域"
      summary="账号、角色与认领分开处理；申请类待办集中在一组，不再和质量处理混在一起。"
      groups={GROUPS}
      active={section}
      onChange={changeSection}
    >
      {section === 'users' ? <UsersPage /> : null}
      {section === 'claims' ? <ClaimsPage highlightClaimId={claim} /> : null}
      {section === 'roles' ? (
        <RolesPage
          highlightApplicationId={application}
          onClearHighlight={() =>
            navigate({ to: '/admin/people', search: { section: 'roles' }, replace: true })
          }
        />
      ) : null}
    </AdminModuleLayout>
  )
}
