import { useEffect, useRef, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  BookOpen,
  BookOpenCheck,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  LockKeyhole,
  NotebookPen,
  Quote,
  Sparkles,
} from 'lucide-react'

import { Masthead } from '@/components/layout/masthead'
import { Button } from '@/components/ui/button'
import { AssistantView } from '@/academic/AssistantView'
import { LibraryView } from '@/academic/LibraryView'
import { LogView } from '@/academic/LogView'
import { OverviewView } from '@/academic/OverviewView'
import { ProjectsView } from '@/academic/ProjectsView'
import { TasksView } from '@/academic/TasksView'
import { ToolsView } from '@/academic/ToolsView'
import '@/academic/academic.css'
import '@/academic/assistant.css'
import { useAuthStore } from '@/lib/auth'
import type { AcademicReference, AcademicView } from '@/academic/types'

type AcademicSearch = { view?: AcademicView }

const VIEWS: { value: AcademicView; label: string; icon: typeof LayoutDashboard }[] = [
  { value: 'assistant', label: '助手', icon: Sparkles },
  { value: 'overview', label: '总览', icon: LayoutDashboard },
  { value: 'log', label: '研究日志', icon: NotebookPen },
  { value: 'projects', label: '项目', icon: FolderKanban },
  { value: 'tasks', label: '待办', icon: ListChecks },
  { value: 'library', label: '文献', icon: BookOpen },
  { value: 'tools', label: '学术工具', icon: Quote },
]

const VIEW_VALUES = new Set<AcademicView>(VIEWS.map((item) => item.value))

export const Route = createFileRoute('/toolbox/academic')({
  validateSearch: (search: Record<string, unknown>): AcademicSearch => {
    const value = search.view
    return typeof value === 'string' && VIEW_VALUES.has(value as AcademicView)
      ? { view: value as AcademicView }
      : {}
  },
  component: AcademicPage,
})

function AcademicPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const token = useAuthStore((s) => s.token)
  const [citeSeed, setCiteSeed] = useState<AcademicReference | null>(null)
  const tabsRef = useRef<HTMLElement | null>(null)
  const view: AcademicView = search.view ?? 'assistant'

  // 移动端标签条会横向滚动；切视图或直达链接时，把当前标签滚到可见位置。
  useEffect(() => {
    const nav = tabsRef.current
    const active = nav?.querySelector<HTMLElement>('button[aria-selected="true"]')
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return
    const left = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2
    nav.scrollTo({ left: Math.max(0, left), behavior: 'smooth' })
  }, [view])

  const switchView = (next: AcademicView) => {
    void navigate({
      to: '/toolbox/academic',
      search: next === 'assistant' ? {} : { view: next },
      replace: true,
    })
  }

  const loginRedirect =
    view === 'assistant' ? '/toolbox/academic' : `/toolbox/academic?view=${view}`
  // 助手视图直接呈现完整对话工作台，不再套网站刊头，避免像普通内容页。
  const workspace = Boolean(token) && view === 'assistant'

  const tabs = (
    <nav
      ref={tabsRef}
      className={workspace ? 'academic-tabs ac-workspace-tabs' : 'academic-tabs'}
      role="tablist"
      aria-label="Rubbish 学术助手视图"
    >
      {VIEWS.map((item) => {
        const Icon = item.icon
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={view === item.value}
            className={view === item.value ? 'is-active' : undefined}
            onClick={() => switchView(item.value)}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {item.label}
          </button>
        )
      })}
      <Link
        to="/practice"
        className="academic-plugin-tab"
        aria-label="打开学术助手专项：刷题"
      >
        <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
        刷题专项
      </Link>
    </nav>
  )

  return (
    <div className={workspace ? 'academic-page academic-page--assistant' : 'academic-page'}>
      {!workspace && (
        <Masthead
          title="Rubbish 学术助手"
          note="对话、阅读、写作、项目、文献与投稿截止日，都收在同一张书桌里；资料只属于你自己的账号。"
        />
      )}

      <div
        className={
          workspace
            ? 'academic-wrap academic-wrap--assistant'
            : 'academic-wrap mx-auto w-full max-w-6xl px-4 pb-14 pt-5 sm:px-6'
        }
      >
        {!token ? (
          <div className="academic-card academic-gate">
            <span className="academic-gate-icon" aria-hidden="true">
              <LockKeyhole className="h-6 w-6" />
            </span>
            <h2>研究资料只对本人开放</h2>
            <p>
              项目、日志、待办和文献都属于你的个人隐私，登录之后才能查看和记录。登录后会回到这里。
            </p>
            <Button asChild>
              <Link to="/login" search={{ redirect: loginRedirect }}>
                登录后打开学术助手
              </Link>
            </Button>
          </div>
        ) : (
          <div className={workspace ? 'academic-body academic-body--assistant' : 'academic-body space-y-5'}>
            {workspace ? (
              <header className="ac-workspace-bar">
                <div className="ac-workspace-brand">
                  <span className="ac-workspace-mark" aria-hidden="true">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div className="ac-workspace-heading">
                    <span className="ac-workspace-kicker">04 / 学术助手</span>
                    <h1 className="ac-workspace-title">Rubbish 学术助手</h1>
                  </div>
                </div>
                {tabs}
              </header>
            ) : (
              tabs
            )}

            <div className={view === 'assistant' ? 'academic-assistant-pane' : 'hidden'}>
              <AssistantView active={view === 'assistant'} />
            </div>

            {view === 'log' && <LogView />}
            {view === 'projects' && <ProjectsView />}
            {view === 'tasks' && <TasksView />}
            {view === 'library' && (
              <LibraryView
                onCite={(reference) => {
                  setCiteSeed(reference)
                  switchView('tools')
                }}
              />
            )}
            {view === 'tools' && <ToolsView seed={citeSeed} />}
            {view === 'overview' && (
              <OverviewView
                onGoLog={() => switchView('log')}
                onGoProjects={() => switchView('projects')}
                onGoTasks={() => switchView('tasks')}
                onGoLibrary={() => switchView('library')}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
