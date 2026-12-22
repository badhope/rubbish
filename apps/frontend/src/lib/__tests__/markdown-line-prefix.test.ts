import { describe, expect, it } from 'vitest'
import { applyLinePrefix } from '../markdown-line-prefix'

describe('applyLinePrefix', () => {
  it('在文末空行点标题会插入前缀，光标停在可输入位置', () => {
    const result = applyLinePrefix('第一段\n', 4, 4, '## ')
    expect(result.value).toBe('第一段\n## ')
    expect(result.selectionStart).toBe(7)
    expect(result.selectionEnd).toBe(7)
  })

  it('折叠光标给非空行加前缀时不再整行选中，打字不会覆盖正文', () => {
    const result = applyLinePrefix('第一段\n第二段', 7, 7, '## ')
    expect(result.value).toBe('第一段\n## 第二段')
    expect(result.selectionStart).toBe(10)
    expect(result.selectionEnd).toBe(10)
  })

  it('光标在行中时保留相对位置，只顺移前缀长度', () => {
    const result = applyLinePrefix('abcdef', 3, 3, '## ')
    expect(result.value).toBe('## abcdef')
    expect(result.selectionStart).toBe(6)
    expect(result.selectionEnd).toBe(6)
  })

  it('跨行选区只给有内容的行加前缀，空行保持原样', () => {
    const result = applyLinePrefix('甲\n\n乙', 0, 4, '- ')
    expect(result.value).toBe('- 甲\n\n- 乙')
    expect(result.selectionStart).toBe(0)
    expect(result.selectionEnd).toBe(8)
  })

  it('选中多行空行时每一行都落前缀', () => {
    const result = applyLinePrefix('\n', 0, 1, '> ')
    expect(result.value).toBe('> \n> ')
    expect(result.selectionEnd).toBe(5)
  })
})