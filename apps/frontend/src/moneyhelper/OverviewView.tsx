import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDownLeft,
  NotebookPen,
  ReceiptText,
  TrendingUp,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import {
  createMoneyTransaction,
  fetchMoneyOverview,
} from './api'
import {
  currentMonthString,
  formatMoney,
  formatMonthLabel,
  formatSignedMoney,
  formatDateShort,
} from './format'
import { TransactionForm } from './TransactionForm'

function pnlTextClass(value: number): string {
  if (value > 0) return 'text-primary'
  if (value < 0) return 'text-destructive'
  return 'text-foreground'
}

export function OverviewView({ onGoLedger }: { onGoLedger: () => void }) {
  const qc = useQueryClient()
  const localMonth = currentMonthString()
  const overview = useQuery({
    queryKey: ['moneyhelper', 'overview', localMonth],
    queryFn: () => fetchMoneyOverview(localMonth),
    staleTime: 15_000,
  })
  const createMut = useMutation({
    mutationFn: createMoneyTransaction,
    onSuccess: () => {
      toast.success('记下了')
      void qc.invalidateQueries({ queryKey: ['moneyhelper'] })
    },
  })

  if (overview.isLoading) {
    return (
      <div className="money-card p-5">
        <LoadingSkeleton rows={5} />
      </div>
    )
  }
  if (overview.isError || !overview.data) {
    return (
      <ErrorState
        message="财务总览没加载出来"
        onRetry={() => void overview.refetch()}
      />
    )
  }
  const data = overview.data
  const { monthly, totals, trend, categories, recent } = data
  const maxTrend = Math.max(
    1,
    ...trend.flatMap((point) => [point.income, point.expense]),
  )
  const currentMonth = data.month

  return (
    <div className="space-y-5">
      <section className="money-hero money-card" aria-labelledby="money-month-title">
        <div className="money-hero-main">
          <div className="flex flex-wrap items-center gap-2">
            <span className="money-kicker">本月结余</span>
            <span className="money-month-chip">{formatMonthLabel(currentMonth)}</span>
          </div>
          <h2 id="money-month-title" className="money-hero-number">
            {formatMoney(monthly.balance)}
          </h2>
          <p className="money-hero-note">
            {totals.count === 0
              ? '还没有账目。先记下一笔，总览会从这一刻开始长出来。'
              : monthly.balance >= 0
                ? `本月收入 ${formatMoney(monthly.income)}，支出 ${formatMoney(monthly.expense)}。`
                : `本月支出比收入多 ${formatMoney(Math.abs(monthly.balance))}，可以从分类占比里看看花在哪儿。`}
          </p>
          <div className="money-hero-actions">
            <Button type="button" onClick={onGoLedger}>
              <NotebookPen className="h-4 w-4" />
              去记账页
            </Button>
            <span className="money-hero-total">
              累计结余 <strong>{formatMoney(totals.balance)}</strong>
              <small> · 共 {totals.count} 笔</small>
            </span>
          </div>
        </div>
        <div className="money-hero-stats">
          <div>
            <span className="money-stat-label">本月收入</span>
            <strong className="text-primary">{formatMoney(monthly.income)}</strong>
          </div>
          <div>
            <span className="money-stat-label">本月支出</span>
            <strong>{formatMoney(monthly.expense)}</strong>
          </div>
          <div>
            <span className="money-stat-label">本月笔数</span>
            <strong>{monthly.count}</strong>
          </div>
          <div>
            <span className="money-stat-label">累计收入</span>
            <strong>{formatMoney(totals.income)}</strong>
          </div>
        </div>
      </section>

      <section className="money-card p-4 sm:p-5" aria-labelledby="money-quick-title">
        <div className="money-section-head">
          <div>
            <span className="money-kicker">快速记一笔</span>
            <h3 id="money-quick-title" className="money-section-title">
              不用先切页，先把这笔钱落下来
            </h3>
          </div>
          <span className="money-section-hint">日期默认今天，收入和支出都能记</span>
        </div>
        <TransactionForm
          compact
          submitLabel="记下这笔"
          onSubmit={(draft) => createMut.mutateAsync(draft)}
        />
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <section className="money-card p-4 sm:p-5" aria-labelledby="money-trend-title">
          <div className="money-section-head">
            <div>
              <span className="money-kicker">近半年</span>
              <h3 id="money-trend-title" className="money-section-title">
                收入与支出走势
              </h3>
            </div>
            <div className="money-legend" aria-hidden="true">
              <span>
                <i className="money-legend-dot money-legend-income" />
                收入
              </span>
              <span>
                <i className="money-legend-dot money-legend-expense" />
                支出
              </span>
            </div>
          </div>
          {trend.every((p) => p.income === 0 && p.expense === 0) ? (
            <div className="money-empty-inline">近半年还没有账目，记一笔后这里会出现柱状趋势。</div>
          ) : (
            <div
              className="money-trend-chart"
              role="img"
              aria-label="近六个月收入与支出柱状趋势"
            >
              {trend.map((point) => {
                const incomeHeight = point.income > 0 ? Math.max(4, (point.income / maxTrend) * 100) : 0
                const expenseHeight = point.expense > 0 ? Math.max(4, (point.expense / maxTrend) * 100) : 0
                return (
                  <div key={point.month} className="money-trend-col">
                    <div className="money-trend-bars">
                      <span
                        className="money-bar money-bar-income"
                        style={{ height: `${incomeHeight}%` }}
                        title={`${point.month} 收入 ${formatMoney(point.income)}`}
                      />
                      <span
                        className="money-bar money-bar-expense"
                        style={{ height: `${expenseHeight}%` }}
                        title={`${point.month} 支出 ${formatMoney(point.expense)}`}
                      />
                    </div>
                    <div className="money-trend-month">{formatMonthLabel(point.month)}</div>
                    <div className="money-trend-values">
                      <span>{point.income > 0 ? formatMoney(point.income, 0) : '—'}</span>
                      <span>{point.expense > 0 ? formatMoney(point.expense, 0) : '—'}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section className="money-card p-4 sm:p-5" aria-labelledby="money-cat-title">
          <div className="money-section-head">
            <div>
              <span className="money-kicker">{formatMonthLabel(currentMonth)}</span>
              <h3 id="money-cat-title" className="money-section-title">
                支出分类
              </h3>
            </div>
            <span className="money-section-hint">
              合计 {formatMoney(monthly.expense)}
            </span>
          </div>
          {categories.length === 0 ? (
            <div className="money-empty-inline">本月还没有支出记录。</div>
          ) : (
            <ul className="money-cat-list">
              {categories.map((slice) => (
                <li key={slice.category}>
                  <div className="money-cat-head">
                    <span className="font-medium">{slice.category}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {formatMoney(slice.amount)} · {slice.share}%
                    </span>
                  </div>
                  <div
                    className="money-progress"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(slice.share)}
                    aria-label={`${slice.category}占本月支出 ${slice.share}%`}
                  >
                    <span style={{ width: `${Math.max(2, Math.min(100, slice.share))}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="money-card overflow-hidden" aria-labelledby="money-recent-title">
        <div className="money-section-head px-4 pt-4 sm:px-5 sm:pt-5">
          <div>
            <span className="money-kicker">流水</span>
            <h3 id="money-recent-title" className="money-section-title">
              最近几笔
            </h3>
          </div>
          <button
            type="button"
            onClick={onGoLedger}
            className="money-text-link"
          >
            查看全部 <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
        {recent.length === 0 ? (
          <div className="money-empty-block">
            <ReceiptText className="h-7 w-7 text-muted-foreground" strokeWidth={1.4} />
            <p>还没有流水。记下第一笔，这里就会列出最近的收支。</p>
            <Button type="button" size="sm" onClick={onGoLedger}>
              <NotebookPen className="h-4 w-4" />
              去记第一笔
            </Button>
          </div>
        ) : (
          <ul className="money-tx-list">
            {recent.map((tx) => {
              const income = tx.amount >= 0
              return (
                <li key={tx.id} className="money-tx-row">
                  <span
                    className={`money-tx-icon ${income ? 'is-income' : 'is-expense'}`}
                    aria-hidden="true"
                  >
                    {income ? <ArrowDownLeft /> : <ArrowUpRight />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{tx.item}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {formatDateShort(tx.date)} · {tx.category}
                    </span>
                  </span>
                  <span className={`money-tx-amount ${pnlTextClass(tx.amount)}`}>
                    {formatSignedMoney(tx.amount)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {totals.count > 0 ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <TrendingUp className="h-3.5 w-3.5" />
          总览只做收支整理，不构成投资或税务建议；所有金额按人民币记账。
        </p>
      ) : null}
    </div>
  )
}
