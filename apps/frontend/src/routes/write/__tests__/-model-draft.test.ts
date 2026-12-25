import { describe, expect, it } from 'vitest'
import { EMPTY_FORM, draftPayloadToForm } from '../-model'

describe('作品草稿许可字段', () => {
  it('新作品不再静默带上 CC BY-NC 4.0 许可', () => {
    expect(EMPTY_FORM.license).toBe('')
  })

  it('恢复旧草稿时清掉未选择过的默认许可，但保留显式填写值', () => {
    const legacy = draftPayloadToForm({ license: 'CC BY-NC 4.0' }, '正文')
    expect(legacy.license).toBe('')
    const explicit = draftPayloadToForm({ license: 'CC BY 4.0' }, '正文')
    expect(explicit.license).toBe('CC BY 4.0')
  })
})
