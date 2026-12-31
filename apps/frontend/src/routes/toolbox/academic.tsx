import { useEffect, useState } from 'react'
import { createFileRoute, Link, useLocation } from '@tanstack/react-router'
import {
  ArrowLeft,
  BookOpen,
  BookOpenCheck,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  LockKeyhole,
  NotebookPen,
  PanelLeft,
  Plus,
  Quote,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react'

import { Masthead } from '@/components/layout/masthead'
import { SiteMark } from '@/components/layout/site-mark'
import { AppearanceMenu } from '@/components/appearance-menu'
import { Button } from '@/components/ui/button'
import { AssistantView } from '@/academic/AssistantView'
import { LibraryView } from '@/academic/LibraryView'
import { LogView } from '@/academic/LogView'
import { OverviewView } from '@/academic/OverviewView'
import { ProjectsView } from '@/academic/ProjectsView'
import { TasksView } from '@/academic/TasksView'
import { ToolsView } from '@/academic/ToolsView'
import { AssistantSettingsView } from '@/academic/SettingsView'
import '@/academic/academic.css'
import '@/academic/assistant.css'
import { useAuthStore } from '@/lib/auth'
import type { AcademicReference, AcademicView } from '@/academic/types'
import { positiveRouteId } from '@/lib/route-id'

type AcademicSearch = { view?: AcademicView; paper?: number }

const VIEWS: { value: AcademicView; label: string; icon: typeof LayoutDashboard }[] = [
  { value: 'assistant', label: '助手', icon: Sparkles },
  { value: 'overview', label: '总览', icon: LayoutDashboard },
  { value: 'log', label: '研究日志', icon: NotebookPen },
  { value: 'projects', label: '项目', icon: FolderKanban },
  { value: 'tasks', label: '待办', icon: ListChecks },
  { value: 'library', label: '文献', icon: BookOpen },
  { value: 'tools', label: '学术工具', icon: Quote },
]

const VIEW_VALUES = new Set<AcademicView>([...VIEWS.map((item) => item.value), 'settings'])

export const Route = createFileRoute('/toolbox/academic')({
  validateSearch: (search: Record<string, unknown>): AcademicSearch => {
    const value = search.view
    const paper = positiveRouteId(search.paper)
    if (paper && (value == null || value === 'assistant')) return { paper }
    return typeof value === 'string' && VIEW_VALUES.has(value as AcademicView)
      ? { view: value as AcademicView }
      : {}
  },
  component: AcademicPage,
})

function AcademicBrand({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      to="/ai-lab"
      className="ac-side-brand"
      onClick={onNavigate}
    >
      <span className="ac-side-brand-logo" aria-hidden="true">
        <SiteMark />
      </span>
      <span className="ac-side-brand-copy">
        <strong>奶龙的助手</strong>
        <span>科情六处</span>
      </span>
      <span className="sr-only">，返回 AI 实验室</span>
    </Link>
  )
}

function AcademicNav({
  view,
  onSwitch,
}: {
  view: AcademicView
  onSwitch: (next: AcademicView) => void
}) {
  return (
    <nav className="ac-side-nav" aria-label="奶龙的助手视图">
      <span className="ac-side-nav-label">学术书桌</span>
      {VIEWS.map((item) => {
        const Icon = item.icon
        const active = view === item.value
        return (
          <button
            key={item.value}
            type="button"
            className={active ? 'ac-side-nav-item is-active' : 'ac-side-nav-item'}
            aria-current={active ? 'page' : undefined}
            onClick={() => onSwitch(item.value)}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {item.label}
          </button>
        )
      })}
      <span className="ac-side-nav-label">专项插件</span>
      <Link to="/practice" className="ac-side-nav-item ac-side-nav-item--plugin">
        <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
        刷题专项
      </Link>
    </nav>
  )
}

function AcademicPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const here = useLocation({ select: (location) => location.href })
  const token = useAuthStore((s) => s.token)
  const [citeSeed, setCiteSeed] = useState<AcademicReference | null>(null)
  const [newChatSignal, setNewChatSignal] = useState(0)
  const [subSidebarOpen, setSubSidebarOpen] = useState(false)
  const view: AcademicView = search.view ?? 'assistant'

  const switchView = (next: AcademicView) => {
    void navigate({
      to: '/toolbox/academic',
      search: next === 'assistant' ? {} : { view: next },
      replace: true,
    })
  }

  const startNewChat = () => {
    setNewChatSignal((value) => value + 1)
    setSubSidebarOpen(false)
    switchView('assistant')
  }

  useEffect(() => {
    setSubSidebarOpen(false)
  }, [view])

  useEffect(() => {
    if (!subSidebarOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSubSidebarOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [subSidebarOpen])

  // 未登录仍走站点页壳和门页；登录后整套学术书桌独立铺满视口，与内容平台平行。
  if (!token) {
    return (
      <div className="academic-page">
        <Masthead
          title="奶龙的助手"
          note="对话、阅读、写作、项目、文献与投稿截止日，都收在同一张书桌里；资料只属于你自己的账号。"
        />
        <div className="academic-wrap mx-auto w-full max-w-6xl px-4 pb-14 pt-5 sm:px-6">
          <div className="academic-card academic-gate">
            <span className="academic-gate-icon" aria-hidden="true">
              <LockKeyhole className="h-6 w-6" />
            </span>
            <h2>研究资料只对本人开放</h2>
            <p>
              项目、日志、待办和文献都属于你的个人隐私，登录之后才能查看和记录。登录后会回到这里。
            </p>
            <Button asChild>
              <Link to="/login" search={{ redirect: here }}>
                登录后打开奶龙的助手
              </Link>
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const activeView =
    view === 'settings'
      ? { value: 'settings' as const, label: '设置' }
      : (VIEWS.find((item) => item.value === view) ?? VIEWS[0])

  return (
    <main id="main-content" tabIndex={-1} className="academic-app-root">
      <div className={view === 'assistant' ? 'academic-assistant-pane' : 'hidden'}>
        <AssistantView
          active={view === 'assistant'}
          initialPaperId={search.paper}
          onClearPaper={() => switchView('assistant')}
          newChatSignal={newChatSignal}
          sidebarBrand={<AcademicBrand />}
          sidebarNav={<AcademicNav view={view} onSwitch={switchView} />}
          onOpenSettings={() => switchView('settings')}
          sidebarFooter={
            <Link to="/ai-lab" className="ac-sidebar-back">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              返回 AI 实验室
            </Link>
          }
        />
      </div>

      {view !== 'assistant' && (
        <div className="academic-sub-app">
          {subSidebarOpen && (
            <button
              type="button"
              className="ac-sidebar-scrim"
              aria-label="关闭导航"
              onClick={() => setSubSidebarOpen(false)}
            />
          )}
          <aside
            className={subSidebarOpen ? 'ac-sidebar ac-sub-sidebar is-open' : 'ac-sidebar ac-sub-sidebar'}
            aria-label="奶龙的助手导航"
          >
            <div className="ac-sidebar-head">
              <AcademicBrand onNavigate={() => setSubSidebarOpen(false)} />
              <button
                type="button"
                className="ac-sidebar-close"
                aria-label="收起导航"
                onClick={() => setSubSidebarOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="ac-sidebar-top">
              <Button type="button" className="ac-new-chat" onClick={startNewChat}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                新对话
              </Button>
            </div>
            <div className="ac-sidebar-scroll">
              <AcademicNav
                view={view}
                onSwitch={(next) => {
                  setSubSidebarOpen(false)
                  switchView(next)
                }}
              />
            </div>
            <div className="ac-sidebar-foot">
              <button
                type="button"
                className={view === 'settings' ? 'is-active' : undefined}
                aria-current={view === 'settings' ? 'page' : undefined}
                onClick={() => {
                  setSubSidebarOpen(false)
                  switchView('settings')
                }}
              >
                <Settings2 className="h-4 w-4" aria-hidden="true" />
                助手设置
              </button>
              <span>只读取你自己的学术资料</span>
              <Link to="/ai-lab" className="ac-sidebar-back" onClick={() => setSubSidebarOpen(false)}>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                返回 AI 实验室
              </Link>
            </div>
          </aside>

          <section className="ac-sub-main">
            <header className="ac-sub-top">
              <button
                type="button"
                className="ac-sidebar-toggle"
                aria-label="打开导航"
                onClick={() => setSubSidebarOpen(true)}
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              <div className="ac-chat-title">
                <span className="ac-kicker">奶龙的助手</span>
                <h1 className="ac-sub-title">{activeView.label}</h1>
              </div>
              <div className="ac-chat-top-actions">
                <AppearanceMenu />
              </div>
            </header>
            <div className="ac-sub-scroll">
              <div className={view === 'settings' ? 'ac-sub-content ac-sub-content--settings' : 'ac-sub-content'}>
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
                {view === 'settings' && <AssistantSettingsView />}
              </div>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}
