import { describe, expect, it } from 'vitest'

import {
  categoriesFor,
  currentMonthString,
  defaultCategory,
  formatMonthLabel,
  formatSignedMoney,
  localDateString,
} from './format'

describe('moneyhelper format helpers', () => {
  it('按收支给出各自分类与默认值', () => {
    expect(categoriesFor('expense')).toContain('餐饮')
    expect(categoriesFor('income')).toContain('工资')
    expect(defaultCategory('expense')).toBe('餐饮')
    expect(defaultCategory('income')).toBe('工资')
    expect(formatMonthLabel('2026-12')).toBe('12 月')
  })

  it('本地日期不受 UTC 跨日影响', () => {
    const now = new Date(2026, 11, 19, 0, 5, 0)
    expect(localDateString(now)).toBe('2026-12-19')
    expect(currentMonthString(now)).toBe('2026-12')
  })

  it('正负金额带符号与千分位', () => {
    expect(formatSignedMoney(8200)).toContain('+')
    expect(formatSignedMoney(-32.5)).toContain('−')
    expect(formatSignedMoney(0).startsWith('¥')).toBe(true)
  })
})
