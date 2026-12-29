import { describe, expect, it } from 'vitest'

import {
  conversationToMarkdown,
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

  it('exports conversations with split streaming runs and sources', () => {
    const md = conversationToMarkdown(
      '文献综述',
      [
        {
          id: 1,
          thread_id: 't',
          question: '睡眠惰性是什么？',
          answer: '起床后一段时间内反应变慢。',
          created_at: '2026-12-30T00:00:00Z',
          sources: [{ title: 'Sleep and Wakefulness', url: 'https://example.org/sleep' }],
        },
        {
          id: 2,
          thread_id: 't',
          question: '怎么缓解？',
          answer: '',
          created_at: '2026-12-30T00:01:00Z',
        },
        {
          id: 3,
          thread_id: 't',
          question: '',
          answer: '先拉开窗帘，接触自然光。',
          created_at: '2026-12-30T00:01:01Z',
        },
      ],
      new Date(2026, 11, 30),
    )
    expect(md).toContain('# 文献综述')
    expect(md).toContain('> 导出自科情六处 SI6 学术助手 · 2026-12-30')
    expect(md).toContain('## 提问 1')
    expect(md).toContain('### 参考资料')
    expect(md).toContain('- [Sleep and Wakefulness](https://example.org/sleep)')
    expect(md).toContain('## 提问 2')
    expect(md).toContain('先拉开窗帘，接触自然光。')
    expect(md).not.toContain('（暂无对话内容）')
  })

  it('maps project stages to badge tones', () => {
    expect(projectStageTone('已发表')).toBe('success')
    expect(projectStageTone('投稿')).toBe('warn')
    expect(projectStageTone('写作')).toBe('primary')
    expect(projectStageTone('选题')).toBe('muted')
  })
})
