import {
  Accessibility,
  Activity,
  Bell,
  BookOpen,
  Gavel,
  Home,
  Building2,
  Compass,
  CircleHelp,
  ClipboardCheck,
  Flame,
  Layers,
  LibraryBig,
  BookMarked,
  FileText,
  Mail,
  Tags,
  Trophy,
  LayoutDashboard,
  MessagesSquare,
  MessageSquareText,
  ShieldCheck,
  type LucideIcon,
  User,
  Users,
} from 'lucide-react'
import { CHIEF_EDITOR_ROLES } from '@/lib/editor-roles'

export interface MobileNavItem {
  to: string
  label: string
  icon: LucideIcon
  /** 独立静态应用（如 /practice/），用整页跳转而不是 SPA 路由 */
  external?: boolean
}

export interface MobileMoreItem {
  to: string
  search?: Record<string, string>
  label: string
  icon: LucideIcon
  /** 仅登录用户可见 */
  auth?: boolean
  adminOnly?: boolean
  /** 任一角色命中即可见（admin 视为全角色） */
  roles?: string[]
  /** 折叠菜单里的分组标题 */
  group: string
  /** 独立静态应用（如 /practice/），用整页跳转而不是 SPA 路由 */
  external?: boolean
}

// 折叠菜单分组顺序
export const MOBILE_MORE_GROUP_ORDER = [
  '工作区',
  '浏览',
  '我的空间',
  '关于本站',
  '管理',
] as const

// 手机端不再渲染底部固定栏：四个一级入口进入左侧抽屉，
// 页面本身不再被底部多切掉一层。写作动作在抽屉顶部单独列出。
export const MOBILE_PRIMARY: MobileNavItem[] = [
  { to: '/', label: '首页', icon: Home },
  { to: '/qa', label: '问答', icon: CircleHelp },
  { to: '/forum', label: '讨论', icon: MessagesSquare },
  { to: '/catalog', label: '作品', icon: BookOpen },
  { to: '/practice/', label: '刷题', icon: ClipboardCheck, external: true },
  { to: '/me', label: '我的', icon: User },
]

// 抽屉里的次级入口只保留工作台、关于本站与管理，
// 抽屉补充按用途分组的入口，合集与读者书单也能从「作品」页打开。
export const MOBILE_MORE: MobileMoreItem[] = [
  { to: '/messages', label: '消息', icon: Bell, auth: true, group: '工作区' },
  {
    to: '/explore',
    search: { tab: 'following' },
    label: '关注',
    icon: Users,
    auth: true,
    group: '工作区',
  },
  {
    to: '/studio',
    label: '创作工作台',
    icon: LayoutDashboard,
    auth: true,
    group: '工作区',
  },
  // 浏览：工具库已提到抽屉顶部快捷入口，这里只留热榜等。
  { to: '/books', label: '书库', icon: LibraryBig, group: '浏览' },
  { to: '/hot', label: '热榜', icon: Flame, group: '浏览' },
  { to: '/issues', label: '合集', icon: Layers, group: '浏览' },
  { to: '/tags', label: '标签与归档', icon: Tags, group: '浏览' },
  {
    to: '/studio/works',
    label: '我的创作',
    icon: FileText,
    auth: true,
    group: '我的空间',
  },
  {
    to: '/issues',
    search: { tab: 'reader' },
    label: '读者书单',
    icon: BookMarked,
    group: '我的空间',
  },
  { to: '/levels', label: '成长记录', icon: Trophy, group: '我的空间' },
  { to: '/invite', label: '邀请函', icon: Mail, auth: true, group: '关于本站' },
  { to: '/guide', label: '指南', icon: Compass, group: '关于本站' },
  { to: '/about', label: '关于此处', icon: Building2, group: '关于本站' },
  { to: '/status', label: '站点状态', icon: Activity, group: '关于本站' },
  {
    to: '/accessibility',
    label: '可访问性',
    icon: Accessibility,
    group: '关于本站',
  },
  { to: '/privacy', label: '隐私政策', icon: ShieldCheck, group: '关于本站' },
  {
    to: '/forum',
    search: { view: 'feedback' },
    label: '反馈与建议',
    icon: MessageSquareText,
    group: '关于本站',
  },
  {
    to: '/admin',
    label: '站务管理',
    icon: Gavel,
    auth: true,
    roles: [...CHIEF_EDITOR_ROLES],
    group: '管理',
  },
]
