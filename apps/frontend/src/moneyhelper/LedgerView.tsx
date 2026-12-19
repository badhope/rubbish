import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CalendarDays,
  Check,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { cn } from '@/lib/utils'
import {
  createMoneyTransaction,
  deleteMoneyTransaction,
  fetchMoneyTransactions,
  updateMoneyTransaction,
} from './api'
import {
  currentMonthString,
  formatDateShort,
  formatMoney,
  formatMonthLabel,
  formatSignedMoney,
} from './format'
import { TransactionForm } from './TransactionForm'

export function LedgerView() {
  const qc = useQueryClient()
  const [month, setMonth] = useState(currentMonthString())
  const [editingId, setEditingId] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const ledger = useQuery({
    queryKey: ['moneyhelper', 'transactions', month],
    queryFn: () => fetchMoneyTransactions(month || undefined),
    staleTime: 10_000,
  })

  const createMut = useMutation({
    mutationFn: createMoneyTransaction,
    onSuccess: (created) => {
      const createdMonth = created.date.slice(0, 7)
      if (month && createdMonth !== month) {
        toast.success(`记下了；这笔在 ${formatMonthLabel(createdMonth)}，切到那个月可以看到`)
      } else {
        toast.success('记下了')
      }
      void qc.invalidateQueries({ queryKey: ['moneyhelper'] })
    },
  })

  const updateMut = useMutation({
    mutationFn: ({ id, draft }: { id: number; draft: Parameters<typeof updateMoneyTransaction>[1] }) =>
      updateMoneyTransaction(id, draft),
    onSuccess: () => {
      toast.success('改好了')
      setEditingId(null)
      void qc.invalidateQueries({ queryKey: ['moneyhelper'] })
    },
  })

  const deleteMut = useMutation({
    mutationFn: deleteMoneyTransaction,
    onSuccess: () => {
      toast.success('删掉了')
      setConfirmDeleteId(null)
      void qc.invalidateQueries({ queryKey: ['moneyhelper'] })
    },
    onError: () => toast.error('没删掉，稍后再试一次'),
  })

  const items = ledger.data?.items ?? []
  const summary = ledger.data?.summary

  return (
    <div className="space-y-5">
      <section className="money-card p-4 sm:p-5" aria-labelledby="money-new-title">
        <div className="money-section-head">
          <div>
            <span className="money-kicker">记一笔</span>
            <h3 id="money-new-title" className="money-section-title">
              新增收支
            </h3>
          </div>
          <span className="money-section-hint">正负由「收入 / 支出」决定，金额只填正数</span>
        </div>
        <TransactionForm onSubmit={(draft) => createMut.mutateAsync(draft)} />
      </section>

      <section className="money-card overflow-hidden">
        <div className="money-ledger-toolbar">
          <div className="flex flex-wrap items-center gap-2">
            <LabelForMonth />
            <Input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="h-9 w-[9.5rem]"
              aria-label="选择月份"
            />
            {month ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setMonth('')}
              >
                看全部
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setMonth(currentMonthString())}
              >
                回到本月
              </Button>
            )}
            <span className="text-xs text-muted-foreground">
              {month ? formatMonthLabel(month) : '全部月份'} · {ledger.data?.total ?? 0} 笔
            </span>
          </div>
          {summary ? (
            <div className="money-ledger-summary">
              <span>
                收入 <strong className="text-primary">{formatMoney(summary.income)}</strong>
              </span>
              <span>
                支出 <strong>{formatMoney(summary.expense)}</strong>
              </span>
              <span>
                结余 <strong>{formatMoney(summary.balance)}</strong>
              </span>
            </div>
          ) : null}
        </div>

        {ledger.isLoading ? (
          <div className="p-5">
            <LoadingSkeleton rows={4} />
          </div>
        ) : ledger.isError ? (
          <div className="p-5">
            <ErrorState
              message="流水没加载出来"
              onRetry={() => void ledger.refetch()}
            />
          </div>
        ) : items.length === 0 ? (
          <div className="money-empty-block">
            <ReceiptText className="h-7 w-7 text-muted-foreground" strokeWidth={1.4} />
            <p>
              {month
                ? `${formatMonthLabel(month)}还没有账目。`
                : '还没有任何账目。'}
            </p>
            <span className="text-xs text-muted-foreground">
              填一下上面的表单，就能记下第一笔。
            </span>
          </div>
        ) : (
          <ul className="money-tx-list">
            {items.map((tx) => {
              const income = tx.amount >= 0
              if (editingId === tx.id) {
                return (
                  <li key={tx.id} className="money-edit-row">
                    <TransactionForm
                      initial={tx}
                      onCancel={() => setEditingId(null)}
                      onSubmit={async (draft) => {
                        await updateMut.mutateAsync({ id: tx.id, draft })
                      }}
                    />
                  </li>
                )
              }
              const confirming = confirmDeleteId === tx.id
              return (
                <li key={tx.id} className="money-ledger-row">
                  <div className="money-ledger-row-main">
                    <span
                      className={cn(
                        'money-tx-icon',
                        income ? 'is-income' : 'is-expense',
                      )}
                      aria-hidden="true"
                    >
                      {income ? <Plus /> : <ReceiptText />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{tx.item}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3 w-3" />
                          {formatDateShort(tx.date)}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-0.5">
                          {tx.category}
                        </span>
                      </p>
                    </div>
                    <span
                      className={cn(
                        'money-tx-amount',
                        income
                          ? 'text-primary'
                          : 'text-foreground',
                      )}
                    >
                      {formatSignedMoney(tx.amount)}
                    </span>
                  </div>

                  <div className="money-row-actions">
                    {confirming ? (
                      <>
                        <span className="text-xs text-destructive">确定删除？</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={deleteMut.isPending}
                          onClick={() => deleteMut.mutate(tx.id)}
                        >
                          <Check className="h-3.5 w-3.5" />
                          删除
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          <X className="h-3.5 w-3.5" />
                          取消
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`编辑 ${tx.item}`}
                          onClick={() => {
                            setEditingId(tx.id)
                            setConfirmDeleteId(null)
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          编辑
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`删除 ${tx.item}`}
                          onClick={() => setConfirmDeleteId(tx.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          删除
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {ledger.data && ledger.data.total > items.length ? (
          <p className="border-t px-4 py-3 text-xs text-muted-foreground">
            只显示最近 {items.length} 笔，共 {ledger.data.total} 笔；可按月份缩小范围。
          </p>
        ) : null}
      </section>
    </div>
  )
}

function LabelForMonth() {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium">
      <CalendarDays className="h-4 w-4 text-primary" aria-hidden="true" />
      月份
    </span>
  )
}
