import { describe, expect, it } from 'vitest'

import {
  currentMonthString,
  formatDateCN,
  formatDueLabel,
  formatMinutes,
  formatMonthLabel,
  formatMonthShort,
  formatNumber,
  formatWords,
  projectStageTone,
  todayString,
} from './format'

describe('academic format helpers', () => {
  it('formats dates and months without timezone drift', () => {
    expect(todayString(new Date(2026, 11, 19))).toBe('2026-12-19')
    expect(currentMonthString(new Date(2026, 11, 19))).toBe('2026-12')
    expect(formatMonthLabel('2026-12')).toBe('2026 年 12 月')
    expect(formatMonthShort('2026-03')).toBe('3 月')
    expect(formatDateCN('2026-12-19')).toBe('12 月 19 日 · 周六')
  })

  it('formats durations and counts naturally', () => {
    expect(formatMinutes(0)).toBe('0 分钟')
    expect(formatMinutes(45)).toBe('45 分钟')
    expect(formatMinutes(60)).toBe('1 小时')
    expect(formatMinutes(135)).toBe('2 小时 15 分')
    expect(formatNumber(12345)).toBe('12,345')
    expect(formatWords(1200)).toBe('1,200 字')
  })

  it('describes due dates with urgency tones', () => {
    expect(formatDueLabel(null)).toBeNull()
    expect(formatDueLabel('2026-12-18', '2026-12-19')).toEqual({
      text: '已超期 1 天',
      tone: 'danger',
    })
    expect(formatDueLabel('2026-12-19', '2026-12-19')).toEqual({
      text: '今天截止',
      tone: 'warn',
    })
    expect(formatDueLabel('2026-12-21', '2026-12-19')).toEqual({
      text: '还剩 2 天',
      tone: 'warn',
    })
    expect(formatDueLabel('2026-12-30', '2026-12-19')).toEqual({
      text: '12 月 30 日 截止',
      tone: 'normal',
    })
  })

  it('maps project stages to badge tones', () => {
    expect(projectStageTone('已发表')).toBe('success')
    expect(projectStageTone('投稿')).toBe('warn')
    expect(projectStageTone('写作')).toBe('primary')
    expect(projectStageTone('选题')).toBe('muted')
  })
})
