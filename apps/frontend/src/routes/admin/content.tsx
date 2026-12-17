import { useEffect, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { BookMarked, ClipboardCheck, FileCheck2, Flag, Gavel, Kanban, Layers, LayoutGrid, Megaphone, MessageSquare, MessagesSquare, ShieldAlert, SlidersHorizontal, Wrench } from 'lucide-react'
import { requireChiefGuard } from '@/lib/route-guards'
import { AdminModuleLayout, type AdminSectionGroup } from '@/components/admin/admin-section-tabs'
import AnnouncementsPage from '@/components/admin/pages/content/announcements'
import ForumBoardsPage from '@/components/admin/pages/content/forum-boards'
import ToolboxAdminPage from '@/components/admin/pages/content/toolbox'
import AdminBooksPage from '@/components/admin/pages/content/books'
import ForumInspectionPage from '@/components/admin/pages/content/forum-inspection'
import ForumModerationPage from '@/components/admin/pages/content/moderation'
import ReportsPage from '@/components/admin/pages/content/reports'
import CommentsPage from '@/components/admin/pages/content/comments'
import AppealsPage from '@/components/admin/pages/content/appeals'
import PreviewAssetsPage from '@/components/admin/pages/content/preview-assets'

type SectionKey = 'moderation' | 'forum' | 'announcements' | 'boards' | 'toolbox' | 'books' | 'reports' | 'comments' | 'appeals' | 'previews'

interface ContentSearch {
  section?: string
  appeal?: number
  topic?: number
}

const GROUPS: readonly AdminSectionGroup<SectionKey>[] = [
  {
    key: 'review',
    label: '审核处置',
    caption: '队列与裁决',
    items: [
      {
        key: 'moderation',
        label: '人工核验',
        description: '规则初筛后的主题人工判断',
        icon: ShieldAlert,
      },
      {
        key: 'forum',
        label: '主题巡检',
        description: '讨论区线索与异常主题',
        icon: MessagesSquare,
      },
      {
        key: 'reports',
        label: '举报',
        description: '讨论、评论与发布举报',
        icon: Flag,
      },
      {
        key: 'comments',
        label: '评论',
        description: '待看评论的通过与否',
        icon: MessageSquare,
      },
      {
        key: 'appeals',
        label: '申诉',
        description: '撤回、分数与分区复核',
        icon: Gavel,
      },
    ],
  },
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
    value === 'moderation' ||
    value === 'forum' ||
    value === 'announcements' ||
    value === 'boards' ||
    value === 'toolbox' ||
    value === 'books' ||
    value === 'reports' ||
    value === 'comments' ||
    value === 'appeals' ||
    value === 'previews'
  )
}

export const Route = createFileRoute('/admin/content')({
  validateSearch: (search: Record<string, unknown>): ContentSearch => ({
    section: typeof search.section === 'string' ? search.section : undefined,
    appeal:
      Number.isInteger(Number(search.appeal)) && Number(search.appeal) > 0
        ? Number(search.appeal)
        : undefined,
    topic:
      Number.isInteger(Number(search.topic)) && Number(search.topic) > 0
        ? Number(search.topic)
        : undefined,
  }),
  beforeLoad: () => requireChiefGuard(),
  component: AdminContentPage,
})

const CROSS_LINKS = [
  { title: '内容台', to: '/studio/editorial', search: undefined, icon: Kanban },
  { title: '互评台', to: '/studio/review', search: { tab: 'assignments' }, icon: ClipboardCheck },
  { title: '互评校准', to: '/editor/calibration', search: undefined, icon: SlidersHorizontal },
  { title: '合集编排', to: '/editor/issue-plan', search: undefined, icon: Layers },
] as const

function AdminContentPage() {
  const navigate = useNavigate()
  const { section: sectionParam, appeal, topic } = Route.useSearch()
  const [section, setSection] = useState<SectionKey>('moderation')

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
      summary="把处置队列、站点配置和文档资产分开陈列；同一类工作收进同一组，跨域协作入口放在侧栏底部。"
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
      {section === 'moderation' ? <ForumModerationPage highlightTopicId={topic} /> : null}
      {section === 'forum' ? <ForumInspectionPage /> : null}
      {section === 'announcements' ? <AnnouncementsPage /> : null}
      {section === 'boards' ? <ForumBoardsPage /> : null}
      {section === 'toolbox' ? <ToolboxAdminPage /> : null}
      {section === 'books' ? <AdminBooksPage /> : null}
      {section === 'reports' ? <ReportsPage /> : null}
      {section === 'comments' ? <CommentsPage /> : null}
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
