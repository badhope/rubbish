import { useEffect, useState } from 'react'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { BookMarked, ClipboardCheck, FileCheck2, Gavel, Kanban, Layers, LayoutGrid, Megaphone, SlidersHorizontal, Wrench } from 'lucide-react'
import { requireChiefGuard } from '@/lib/route-guards'
import type { ModerationTab } from '@/lib/editorial-view'
import { AdminModuleLayout, type AdminSectionGroup } from '@/components/admin/admin-section-tabs'
import AnnouncementsPage from '@/components/admin/pages/content/announcements'
import ForumBoardsPage from '@/components/admin/pages/content/forum-boards'
import ToolboxAdminPage from '@/components/admin/pages/content/toolbox'
import AdminBooksPage from '@/components/admin/pages/content/books'
import AppealsPage from '@/components/admin/pages/content/appeals'
import PreviewAssetsPage from '@/components/admin/pages/content/preview-assets'

type SectionKey = 'announcements' | 'boards' | 'toolbox' | 'books' | 'appeals' | 'previews'

interface ContentSearch {
  section?: string
  appeal?: number
  topic?: number
}

// Saved links predate the move to the editorial desk. Keep each one on the
// matching moderation tab instead of silently showing the announcements page.
const legacyModeration = new Map<string, ModerationTab>([
  ['moderation', 'queue'],
  ['forum', 'inspection'],
  ['reports', 'reports'],
  ['comments', 'comments'],
])

const GROUPS: readonly AdminSectionGroup<SectionKey>[] = [
  {
    key: 'site',
    label: '站点内容',
    caption: '对外呈现',
    items: [
      {
        key: 'announcements',
        label: '公告',
        description: '全站公告的发布与下线',
        icon: Megaphone,
      },
      {
        key: 'boards',
        label: '分区',
        description: '讨论分区与板块配置',
        icon: LayoutGrid,
      },
      {
        key: 'toolbox',
        label: '工具库',
        description: '推荐工具与清单条目',
        icon: Wrench,
      },
      {
        key: 'books',
        label: '书库',
        description: '在线书目的上架、展示与阅读入口',
        icon: BookMarked,
      },
    ],
  },
  {
    key: 'appeals',
    label: '作者申诉',
    caption: '作品与评审',
    items: [
      {
        key: 'appeals',
        label: '申诉',
        description: '撤回、分数与分区复核',
        icon: Gavel,
      },
    ],
  },
  {
    key: 'assets',
    label: '文档资产',
    caption: '预览与归档',
    items: [
      {
        key: 'previews',
        label: '文档预览',
        description: 'Word / PDF 是否齐全有效',
        icon: FileCheck2,
      },
    ],
  },
]

function isSectionKey(value: string | undefined): value is SectionKey {
  return (
    value === 'announcements' ||
    value === 'boards' ||
    value === 'toolbox' ||
    value === 'books' ||
    value === 'appeals' ||
    value === 'previews'
  )
}

export const Route = createFileRoute('/admin/content')({
  validateSearch: (search: Record<string, unknown>): ContentSearch => ({
    section: typeof search.section === 'string' ? search.section : undefined,
    topic: Number.isSafeInteger(Number(search.topic)) && Number(search.topic) > 0
      ? Number(search.topic)
      : undefined,
    appeal:
      Number.isInteger(Number(search.appeal)) && Number(search.appeal) > 0
        ? Number(search.appeal)
        : undefined,
  }),
  beforeLoad: ({ search }) => {
    requireChiefGuard()
    const sub = legacyModeration.get(search.section ?? '')
    if (sub) {
      throw redirect({
        to: '/studio/editorial',
        search: { tab: 'moderation', sub, topic: sub === 'queue' ? search.topic : undefined },
        replace: true,
      })
    }
  },
  component: AdminContentPage,
})

const CROSS_LINKS = [
  { title: '编辑工作台', to: '/studio/editorial', search: undefined, icon: Kanban },
  { title: '互评与审阅', to: '/studio/review', search: { tab: 'assignments' }, icon: ClipboardCheck },
  { title: '互评校准', to: '/studio/editorial', search: { tab: 'calibration' }, icon: SlidersHorizontal },
  { title: '合集编排', to: '/studio/editorial', search: { tab: 'plan' }, icon: Layers },
] as const

function AdminContentPage() {
  const navigate = useNavigate()
  const { section: sectionParam, appeal } = Route.useSearch()
  const [section, setSection] = useState<SectionKey>('announcements')

  useEffect(() => {
    if (isSectionKey(sectionParam)) setSection(sectionParam)
  }, [sectionParam])

  const changeSection = (next: SectionKey) => {
    setSection(next)
    navigate({ to: '/admin/content', search: { section: next }, replace: true })
  }

  return (
    <AdminModuleLayout
      eyebrow="内容与讨论"
      title="内容域"
      summary="公告、分区、工具库与书库统一配置；作者申诉与文档资产各归其位。讨论核验与举报治理统一在「社区治理」。"
      groups={GROUPS}
      active={section}
      onChange={changeSection}
      footer={
        <div className="admin-module-links">
          <p className="admin-module-foot-title">跨域协作台</p>
          <div className="admin-module-link-grid">
            {CROSS_LINKS.map((entry) => {
              const Icon = entry.icon
              return (
                <Link key={entry.title} to={entry.to} search={entry.search as never} className="admin-module-link">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{entry.title}</span>
                </Link>
              )
            })}
          </div>
        </div>
      }
    >
      {section === 'announcements' ? <AnnouncementsPage /> : null}
      {section === 'boards' ? <ForumBoardsPage /> : null}
      {section === 'toolbox' ? <ToolboxAdminPage /> : null}
      {section === 'books' ? <AdminBooksPage /> : null}
      {section === 'appeals' ? (
        <AppealsPage
          highlightAppealId={appeal}
          onClearHighlight={() => navigate({ to: '/admin/content', search: { section: 'appeals' }, replace: true })}
        />
      ) : null}
      {section === 'previews' ? <PreviewAssetsPage /> : null}
    </AdminModuleLayout>
  )
}
