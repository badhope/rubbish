import { describe, expect, it } from 'vitest'
import { bodyForEdit } from '../-model'

describe('bodyForEdit', () => {
  it('剥离开头与题录字段重复的标题、摘要与关键词刊头', () => {
    const body = [
      '# 旧标题',
      '',
      '## 摘要',
      '',
      '题录里的摘要。',
      '',
      '## 关键词',
      '',
      'Rubbish，编辑',
      '',
      '## 引言',
      '',
      '这里是作者真正的正文。',
    ].join('\n')
    expect(bodyForEdit(body, '新标题')).toBe('## 引言\n\n这里是作者真正的正文。')
  })

  it('正文中间的摘要章节不会被误删', () => {
    const body = '## 引言\n\n开头。\n\n## 摘要\n\n这是作者自己的章节。'
    expect(bodyForEdit(body, '标题')).toBe(body)
  })

  it('纯正文原样保留，只去掉首尾多余空行', () => {
    expect(bodyForEdit('\n\n第一段。\n\n第二段。\n', '标题')).toBe('第一段。\n\n第二段。\n')
  })
})