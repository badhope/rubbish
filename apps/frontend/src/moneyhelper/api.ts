import { api } from '@/lib/api'
import type {
  MoneyDraft,
  MoneyLedger,
  MoneyOverview,
  MoneyTransaction,
} from './types'

const silent = { suppressProblemStatuses: [401, 403, 404, 422] as const }

export async function fetchMoneyOverview(month?: string): Promise<MoneyOverview> {
  return (
    await api.get<MoneyOverview>('/moneyhelper/overview', {
      ...silent,
      params: month ? { month } : undefined,
    })
  ).data
}

export async function fetchMoneyTransactions(month?: string): Promise<MoneyLedger> {
  return (
    await api.get<MoneyLedger>('/moneyhelper/transactions', {
      ...silent,
      params: month ? { month } : undefined,
    })
  ).data
}

export async function createMoneyTransaction(draft: MoneyDraft): Promise<MoneyTransaction> {
  return (
    await api.post<MoneyTransaction>('/moneyhelper/transactions', draft, {
      handleErrorInForm: true,
    })
  ).data
}

export async function updateMoneyTransaction(
  id: number,
  draft: MoneyDraft,
): Promise<MoneyTransaction> {
  return (
    await api.put<MoneyTransaction>(`/moneyhelper/transactions/${id}`, draft, {
      handleErrorInForm: true,
    })
  ).data
}

export async function deleteMoneyTransaction(id: number): Promise<{ ok: boolean }> {
  return (
    await api.delete<{ ok: boolean }>(`/moneyhelper/transactions/${id}`, {
      handleErrorInForm: true,
    })
  ).data
}
