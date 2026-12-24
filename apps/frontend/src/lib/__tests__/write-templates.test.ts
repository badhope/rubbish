import { describe, expect, it } from 'vitest'
import {
  WRITE_TEMPLATES,
  WRITE_TEMPLATE_IDS,
  isWriteTemplateId,
} from '../write-templates'

describe('write templates', () => {
  it('offers one skeleton per work theme', () => {
    expect(WRITE_TEMPLATE_IDS).toEqual(['research', 'absurd', 'free'])
    for (const id of WRITE_TEMPLATE_IDS) {
      expect(WRITE_TEMPLATES[id].body.trim().length).toBeGreaterThan(30)
    }
  })

  it('keeps the research skeleton aligned with the structure check', () => {
    const body = WRITE_TEMPLATES.research.body
    for (const heading of ['摘要', '关键词', '引言', '材料与方法', '结果', '讨论', '结论与边界', '参考文献']) {
      expect(body).toContain(heading)
    }
  })

  it('requires absurd writing to mark itself as fiction', () => {
    expect(WRITE_TEMPLATES.absurd.body).toContain('虚构创作')
    expect(WRITE_TEMPLATES.absurd.body).toContain('虚构出处')
  })

  it('does not force a research skeleton on free writing', () => {
    expect(WRITE_TEMPLATES.free.body).not.toContain('摘要')
    expect(WRITE_TEMPLATES.free.body).not.toContain('参考文献')
  })

  it('validates template ids', () => {
    expect(isWriteTemplateId('research')).toBe(true)
    expect(isWriteTemplateId('unknown')).toBe(false)
    expect(isWriteTemplateId(null)).toBe(false)
  })
})
