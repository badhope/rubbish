import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, LayoutDashboard, LockKeyhole, NotebookPen } from 'lucide-react'

import { Masthead } from '@/components/layout/masthead'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/lib/auth'
import { LedgerView } from '@/moneyhelper/LedgerView'
import { OverviewView } from '@/moneyhelper/OverviewView'
import '@/moneyhelper/moneyhelper.css'

type MoneyhelperView = 'overview' | 'ledger'
type MoneyhelperSearch = { view?: MoneyhelperView }

export const Route = createFileRoute('/toolbox/moneyhelper')({
  validateSearch: (search: Record<string, unknown>): MoneyhelperSearch =>
    search.view === 'ledger' ? { view: 'ledger' } : {},
  component: MoneyhelperPage,
})

function MoneyhelperPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const token = useAuthStore((s) => s.token)
  const view: MoneyhelperView = search.view === 'ledger' ? 'ledger' : 'overview'

  const switchView = (next: MoneyhelperView) => {
    void navigate({
      to: '/toolbox/moneyhelper',
      search: next === 'ledger' ? { view: 'ledger' } : {},
      replace: true,
    })
  }

  return (
    <div className="moneyhelper-page">
      <Masthead
        title="Moneyhelper · 财务助手"
        note="个人收支总览与日常记账，账目只保存在自己的账号里；先看全局，再记一笔。"
        back={
          <Link to="/toolbox" className="masthead-back">
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            回工具库
          </Link>
        }
      >
        {token ? (
          <div className="money-tabs" role="tablist" aria-label="Moneyhelper 视图">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'overview'}
              className={view === 'overview' ? 'is-active' : undefined}
              onClick={() => switchView('overview')}
            >
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              总览
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'ledger'}
              className={view === 'ledger' ? 'is-active' : undefined}
              onClick={() => switchView('ledger')}
            >
              <NotebookPen className="h-4 w-4" aria-hidden="true" />
              记账
            </button>
          </div>
        ) : null}
      </Masthead>

      <div className="mx-auto w-full max-w-5xl px-4 pb-14 pt-5 sm:px-6">
        {!token ? (
          <div className="money-card money-gate">
            <span className="money-gate-icon" aria-hidden="true">
              <LockKeyhole className="h-6 w-6" />
            </span>
            <h2>账本需要钥匙</h2>
            <p>
              收支记录属于个人隐私，登录之后才能查看和记账。登录后会回到这里。
            </p>
            <Button asChild>
              <Link to="/login" search={{ redirect: '/toolbox/moneyhelper' }}>
                登录后打开账本
              </Link>
            </Button>
          </div>
        ) : view === 'ledger' ? (
          <LedgerView />
        ) : (
          <OverviewView onGoLedger={() => switchView('ledger')} />
        )}
      </div>
    </div>
  )
}
