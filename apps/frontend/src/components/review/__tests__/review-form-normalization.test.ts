import { describe, expect, it } from 'vitest'
import {
  mergeDimensionReviews,
  dimensionIssue,
  normalizeDimensionScore,
  scoreReviewTotal,
} from '../rubric-score-fields'
import { normalizeReviewForm } from '../review-report-fields'
import { reviewDimensionEntries } from '@/lib/review-dimensions'

describe('互评表单容错', () => {
  it('旧草稿缺字段、缺 suggestion 也能补齐并正常读取', () => {
    const form = normalizeReviewForm({
      track: 'academic',
      dimensions: { question: { score: '95', reason: 12 } },
      is_anonymous: false,
    })
    expect(form.track).toBe('academic')
    expect(form.recommendation).toBe('minor_revision')
    expect(form.comments_to_author).toBe('')
    expect(form.comments_to_editor).toBe('')
    expect(form.special_issue_reason).toBe('')
    expect(form.special_issue).toBe(false)
    expect(form.is_anonymous).toBe(false)
    expect(form.dimensions.question).toEqual({
      score: 95,
      reason: '12',
      evidence: '',
      suggestion: '',
    })
    expect(form.dimensions.method).toEqual({ score: null, reason: '', evidence: '', suggestion: '' })
  })

  it('非对象 / 损坏 JSON / 非法赛道都不会抛错', () => {
    for (const raw of [null, undefined, 42, [], '{bad json']) {
      const form = normalizeReviewForm(raw)
      expect(form.track).toBe('academic')
      expect(Object.keys(form.dimensions)).toHaveLength(5)
      expect(form.comments_to_author).toBe('')
    }
  })

  it('JSON 字符串草稿与荒诞赛道可恢复', () => {
    const form = normalizeReviewForm(
      JSON.stringify({
        track: 'absurd',
        dimensions: { absurdity: { score: 150 }, voice: { score: -8 } },
        recommendation: 'accept',
      }),
    )
    expect(form.track).toBe('absurd')
    expect(form.recommendation).toBe('accept')
    expect(form.dimensions.absurdity.score).toBe(100)
    expect(form.dimensions.voice.score).toBe(0)
    expect(Object.keys(form.dimensions)).toHaveLength(6)
  })

  it('NaN / Infinity / 非数字分数不会污染合计', () => {
    expect(normalizeDimensionScore(Number.NaN)).toBeNull()
    expect(normalizeDimensionScore(Number.POSITIVE_INFINITY)).toBeNull()
    expect(normalizeDimensionScore('abc')).toBeNull()
    expect(normalizeDimensionScore(88.6)).toBe(89)
    const dims = mergeDimensionReviews('academic', {
      question: { score: Number.NaN as unknown as number },
    })
    expect(dimensionIssue({ key: 'question', label: '', hint: '', weight: 1, watch: '' }, dims.question)).toBe('未给分')
    const summary = scoreReviewTotal('academic', {
      ...dims,
      question: { score: 100, reason: '', evidence: '', suggestion: '' },
      argument: { score: 96, reason: '', evidence: '', suggestion: '' },
      method: { score: 95, reason: '', evidence: '', suggestion: '' },
      evidence: { score: 94, reason: '', evidence: '', suggestion: '' },
      integrity: { score: 92, reason: '', evidence: '', suggestion: '' },
    })
    expect(summary.complete).toBe(true)
    expect(summary.total).toBeGreaterThanOrEqual(95)
    expect(summary.grade).toBe('T1+')
  })

  it('高分 100 五个维度总分正常，不产生 NaN', () => {
    const dims = mergeDimensionReviews('academic', {
      question: { score: 100 },
      argument: { score: 100 },
      method: { score: 100 },
      evidence: { score: 100 },
      integrity: { score: 100 },
    })
    const summary = scoreReviewTotal('academic', dims)
    expect(summary.total).toBe(100)
    expect(summary.grade).toBe('T1+')
    expect(Number.isFinite(summary.total)).toBe(true)
  })

  it('旧报告/脏 scores 维度展示不崩', () => {
    expect(reviewDimensionEntries(null)).toEqual([])
    expect(reviewDimensionEntries('bad')).toEqual([])
    expect(reviewDimensionEntries({ originality: 4 })).toEqual([['originality', { score: 4 }]])
    expect(reviewDimensionEntries({ dimensions: { question: null, argument: { score: '80' } } })).toEqual([
      ['question', {}],
      ['argument', { score: 80, reason: undefined, evidence: undefined, suggestion: undefined }],
    ])
  })
})
