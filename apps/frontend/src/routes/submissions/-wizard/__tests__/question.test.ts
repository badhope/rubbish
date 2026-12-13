import { describe, expect, it } from 'vitest'
import {
  questionAbstract,
  questionDraft,
  submissionTags,
  withQuestionTag,
  type QuestionSeed,
} from '../question'

const question: QuestionSeed = {
  id: 42,
  kind: 'question',
  title: '为什么同一组数据换一种图，结论看起来会更强？',
  body: '坐标轴、起点和配色都在替作者做一部分论证。',
}

describe('question to submission', () => {
  it('writes a question-shaped skeleton with a working backlink', () => {
    const body = questionDraft(question)
    expect(body).toContain('[为什么同一组数据换一种图，结论看起来会更强？](/forum/42)')
    for (const heading of ['一句话回答', '三条证据', '哪里可能错', '怎么继续验证']) {
      expect(body).toContain(`## ${heading}`)
    }
  })

  it('falls back to the title when the question body is empty', () => {
    expect(questionAbstract({ ...question, body: '  ' })).toBe(question.title)
  })

  it('escapes brackets in the question title so the backlink stays intact', () => {
    const body = questionDraft({ ...question, title: '为什么 [A] 与 B 不同？' })
    expect(body).toContain('[为什么 \\[A\\] 与 B 不同？](/forum/42)')
  })

  it('adds the small-question tag without dropping the author tags', () => {
    expect(withQuestionTag('方法之争, 可视化')).toBe('小问题, 方法之争, 可视化')
    expect(withQuestionTag('小问题，可视化')).toBe('小问题, 可视化')
    expect(withQuestionTag('')).toBe('小问题')
  })

  it('merges discipline and subdiscipline into submission tags', () => {
    expect(submissionTags('小问题, 可视化', '社会学', '民俗学')).toEqual([
      '小问题',
      '可视化',
      '社会学',
      '民俗学',
    ])
    expect(submissionTags('小问题', '社会学', '')).toEqual(['小问题', '社会学'])
  })
})
