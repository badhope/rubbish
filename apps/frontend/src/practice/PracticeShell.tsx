import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import {
  ArrowLeft,
  BarChart3,
  Bookmark,
  Layers,
  Library,
  Search,
  Settings,
  Sparkles,
  Target,
} from 'lucide-react'
import { useAppStore } from './store/useAppStore'
import { ErrorBoundary } from './components/ErrorBoundary'
import { StorageBanner } from './components/layout/StorageBanner'
import { SearchDialog } from './components/search/SearchDialog'
import { HomePage } from './pages/HomePage'
import { CatalogPage, DomainPage } from './pages/CatalogPage'
import { GoalsPage, GoalPage } from './pages/GoalsPage'
import { PlanPracticePage } from './pages/PlanPracticePage'
import { CollectionPage } from './pages/CollectionPage'
import { PracticePage } from './pages/PracticePage'
import { ResultPage } from './pages/ResultPage'
import { ShelfPage } from './pages/ShelfPage'
import { RecordsPage } from './pages/RecordsPage'
import { NotFoundPage } from './pages/NotFoundPage'

const StudyPage = lazy(() =>
  import('./pages/StudyPage').then((module) => ({ default: module.StudyPage })),
)
const ImportPage = lazy(() =>
  import('./pages/ImportPage').then((module) => ({ default: module.ImportPage })),
)
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((module) => ({ default: module.SettingsPage })),
)
const EditPage = lazy(() =>
  import('./pages/EditPage').then((module) => ({ default: module.EditPage })),
)
const ComposePage = lazy(() =>
  import('./pages/ComposePage').then((module) => ({ default: module.ComposePage })),
)
const AiPracticePage = lazy(() =>
  import('./pages/AiPracticePage').then((module) => ({ default: module.AiPracticePage })),
)
const ComposeRunPage = lazy(() =>
  import('./pages/ComposeRunPage').then((module) => ({ default: module.ComposeRunPage })),
)
const PrintPage = lazy(() =>
  import('./pages/PrintPage').then((module) => ({ default: module.PrintPage })),
)
const StrategyPage = lazy(() =>
  import('./pages/StrategyPage').then((module) => ({ default: module.StrategyPage })),
)

const TABS = [
  { to: '/', label: '学习台', icon: Sparkles, end: true },
  { to: '/catalog', label: '题库', icon: Library },
  { to: '/goals', label: '目标', icon: Target },
  { to: '/strategy/daily', label: '策略', icon: Sparkles },
  { to: '/compose', label: '组卷', icon: Layers },
  { to: '/ai', label: 'AI 出题', icon: Sparkles },
  { to: '/review?tab=wrong', label: '题夹', icon: Bookmark },
  { to: '/records?tab=stats', label: '档案', icon: BarChart3 },
  { to: '/settings', label: '设置', icon: Settings },
] as const

const PAGE_TITLES: Record<string, string> = {
  '/': '学习台',
  '/catalog': '题库总览',
  '/goals': '目标方案',
  '/strategy': '练习策略',
  '/compose': '自定义组卷',
  '/ai': 'AI 出题',
  '/review': '题夹',
  '/records': '学习档案',
  '/settings': '设置',
  '/import': '导入题库',
}

function titleFor(pathname: string): string {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname]
  if (pathname.startsWith('/domain/')) return '领域题库'
  if (pathname.startsWith('/collection/')) return '题库详情'
  if (pathname.startsWith('/practice/')) return '答题练习'
  if (pathname.startsWith('/practice-plan/')) return '策略练习'
  if (pathname.startsWith('/result/')) return '练习结果'
  if (pathname.startsWith('/compose-run')) return '自定义组卷'
  if (pathname.startsWith('/goal/')) return '备考路线'
  return 'Rubbish 刷题 · 学术助手专项'
}

export function PracticeShell() {
  const location = useLocation()
  const fontScale = useAppStore((state) => state.settings.fontScale)
  const [searchOpen, setSearchOpen] = useState(false)
  const tabsRef = useRef<HTMLElement | null>(null)

  // 手机端导航独占一行且会横向滚动：深链进来或切换分区后，把当前页签滚到中间，
  // 避免 AI 出题、题夹、设置等末尾入口藏在屏幕外。
  useEffect(() => {
    const nav = tabsRef.current
    if (!nav || nav.scrollWidth <= nav.clientWidth) return
    const active = nav.querySelector<HTMLElement>('.tx-tab.active')
    if (!active) return
    const navRect = nav.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    const target = nav.scrollLeft + (activeRect.left - navRect.left) - (nav.clientWidth - activeRect.width) / 2
    nav.scrollTo({ left: Math.max(0, target), behavior: 'auto' })
  }, [location.pathname, location.search])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
    const mobileMain = document.getElementById('main-content')
    if (mobileMain && mobileMain.scrollHeight > mobileMain.clientHeight) {
      mobileMain.scrollTo({ top: 0, behavior: 'auto' })
    }
    const pageTitle = titleFor(location.pathname)
    document.title =
      pageTitle === '学习台' ? 'Rubbish 刷题 · 学术助手专项' : `${pageTitle} · Rubbish 刷题专项`
  }, [location.pathname])

  return (
    <div
      className="tx-root practice-embed"
      data-font={fontScale}
    >
      <StorageBanner />
      <div className="tx-tabs-bar">
        <Link to="/toolbox/academic" className="tx-tabs-back" aria-label="返回 Rubbish 学术助手">
          <ArrowLeft aria-hidden="true" />
          学术助手
        </Link>
        <span className="tx-tabs-brand">
          Rubbish <small>刷题专项</small>
        </span>
        <nav ref={tabsRef} className="tx-tabs" aria-label="Rubbish 刷题导航">
          {TABS.map((tab) => {
            const Icon = tab.icon
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={'end' in tab ? tab.end : false}
                className={({ isActive }) => `tx-tab${isActive ? ' active' : ''}`}
              >
                <Icon aria-hidden="true" />
                {tab.label}
              </NavLink>
            )
          })}
        </nav>
        <button
          type="button"
          className="tx-search-btn"
          onClick={() => setSearchOpen(true)}
          aria-label="搜索题库、考点、题目"
        >
          <Search aria-hidden="true" />
          搜索题库
        </button>
      </div>
      <main className="content page-enter">
        <ErrorBoundary>
          <Suspense fallback={<div className="route-loading">正在加载页面…</div>}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/catalog" element={<CatalogPage />} />
              <Route path="/domain/:domainId" element={<DomainPage />} />
              <Route path="/import" element={<ImportPage />} />
              <Route path="/compose" element={<ComposePage />} />
              <Route path="/compose-run" element={<ComposeRunPage />} />
              <Route path="/ai" element={<AiPracticePage />} />
              <Route path="/print" element={<PrintPage />} />
              <Route path="/edit/:collectionId" element={<EditPage />} />
              <Route path="/goals" element={<GoalsPage />} />
              <Route path="/goal/:goalId" element={<GoalPage />} />
              <Route path="/strategy/:kind" element={<StrategyPage />} />
              <Route path="/practice-plan/:kind" element={<PlanPracticePage />} />
              <Route path="/collection/:collectionId" element={<CollectionPage />} />
              <Route path="/study/:collectionId" element={<StudyPage />} />
              <Route path="/practice/:collectionId" element={<PracticePage />} />
              <Route path="/result/:collectionId" element={<ResultPage />} />
              <Route path="/review" element={<ShelfPage />} />
              <Route path="/records" element={<RecordsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      {searchOpen ? <SearchDialog onClose={() => setSearchOpen(false)} /> : null}
    </div>
  )
}
