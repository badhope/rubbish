import { useState, type FormEvent } from 'react'
import { Check, Loader2, Plus, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn, extractError } from '@/lib/utils'
import {
  categoriesFor,
  defaultCategory,
  localDateString,
} from './format'
import type { MoneyDraft, MoneyTransaction } from './types'

export function TransactionForm({
  initial,
  compact = false,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: MoneyTransaction
  compact?: boolean
  submitLabel?: string
  onSubmit: (draft: MoneyDraft) => Promise<unknown>
  onCancel?: () => void
}) {
  const initialKind: 'expense' | 'income' =
    initial && initial.amount >= 0 ? 'income' : 'expense'
  const [kind, setKind] = useState<'expense' | 'income'>(initialKind)
  const [date, setDate] = useState(initial?.date ?? localDateString())
  const [item, setItem] = useState(initial?.item ?? '')
  const [category, setCategory] = useState(
    initial?.category ?? defaultCategory(initialKind),
  )
  const [amount, setAmount] = useState(
    initial ? String(Math.abs(initial.amount)) : '',
  )
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const options = categoriesFor(kind)

  const chooseKind = (next: 'expense' | 'income') => {
    setKind(next)
    if (!categoriesFor(next).includes(category)) setCategory(defaultCategory(next))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    setError('')
    const trimmedItem = item.trim()
    const numeric = Number(amount)
    if (!date) return setError('选一下日期')
    if (!trimmedItem) return setError('写一下这笔钱是什么')
    if (!Number.isFinite(numeric) || numeric <= 0) return setError('金额要大于 0')
    if (numeric > 99_999_999.99) return setError('金额太大了，最多 99,999,999.99')
    const rounded = Math.round(numeric * 100) / 100
    const signed = kind === 'income' ? rounded : -rounded
    setSubmitting(true)
    try {
      await onSubmit({ date, item: trimmedItem, category, amount: signed })
      if (!initial) {
        setItem('')
        setAmount('')
        setError('')
      }
    } catch (err) {
      setError(extractError(err, '没保存上，稍后再试一次'))
    } finally {
      setSubmitting(false)
    }
  }

  const idPrefix = initial ? `tx-${initial.id}` : compact ? 'quick-tx' : 'new-tx'

  return (
    <form
      onSubmit={submit}
      className={cn(
        'money-form',
        compact ? 'money-form-compact' : 'money-form-full',
      )}
      noValidate
    >
      <div className="money-kind-switch" role="group" aria-label="收支类型">
        <button
          type="button"
          className={cn(kind === 'expense' && 'is-active')}
          aria-pressed={kind === 'expense'}
          onClick={() => chooseKind('expense')}
        >
          支出
        </button>
        <button
          type="button"
          className={cn(kind === 'income' && 'is-active')}
          aria-pressed={kind === 'income'}
          onClick={() => chooseKind('income')}
        >
          收入
        </button>
      </div>

      <div className="money-field">
        <Label htmlFor={`${idPrefix}-date`} className="money-label">
          日期
        </Label>
        <Input
          id={`${idPrefix}-date`}
          type="date"
          value={date}
          max="9999-12-31"
          onChange={(e) => setDate(e.target.value)}
        />
      </div>

      <div className="money-field money-field-grow">
        <Label htmlFor={`${idPrefix}-item`} className="money-label">
          用途 / 来源
        </Label>
        <Input
          id={`${idPrefix}-item`}
          value={item}
          maxLength={80}
          placeholder={kind === 'income' ? '比如：十月工资' : '比如：午饭'}
          onChange={(e) => setItem(e.target.value)}
          autoComplete="off"
        />
      </div>

      <div className="money-field">
        <Label htmlFor={`${idPrefix}-category`} className="money-label">
          分类
        </Label>
        <select
          id={`${idPrefix}-category`}
          className="money-select"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>

      <div className="money-field money-field-amount">
        <Label htmlFor={`${idPrefix}-amount`} className="money-label">
          金额
        </Label>
        <div className="relative">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
          >
            ¥
          </span>
          <Input
            id={`${idPrefix}-amount`}
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            max="99999999.99"
            value={amount}
            placeholder="0.00"
            className="pl-7 tabular-nums"
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
      </div>

      <div className="money-form-actions">
        <Button type="submit" disabled={submitting} size={compact ? 'sm' : 'default'}>
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : initial ? (
            <Check className="h-4 w-4" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {submitting ? '保存中…' : (submitLabel ?? (initial ? '保存修改' : '记下这笔'))}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            <X className="h-4 w-4" />
            取消
          </Button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="money-form-error">
          {error}
        </p>
      ) : null}
    </form>
  )
}
