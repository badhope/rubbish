export interface MoneyTransaction {
  id: number
  date: string
  item: string
  category: string
  amount: number
  created_at: string
  updated_at: string
}

export interface MoneySummary {
  income: number
  expense: number
  balance: number
  count: number
}

export interface MoneyTrendPoint {
  month: string
  income: number
  expense: number
}

export interface MoneyCategorySlice {
  category: string
  amount: number
  count: number
  share: number
}

export interface MoneyOverview {
  month: string
  totals: MoneySummary
  monthly: MoneySummary
  trend: MoneyTrendPoint[]
  categories: MoneyCategorySlice[]
  recent: MoneyTransaction[]
}

export interface MoneyLedger {
  items: MoneyTransaction[]
  total: number
  summary: MoneySummary
}

export interface MoneyDraft {
  date: string
  item: string
  category: string
  amount: number
}
