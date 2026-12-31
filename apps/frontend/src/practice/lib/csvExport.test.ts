import { describe, expect, it } from 'vitest'

import { toCsv } from './csvExport'

describe('practice csv export', () => {
  it('neutralises spreadsheet formulas and quotes commas/newlines', () => {
    const csv = toCsv(
      ['题干', '选项'],
      [
        ['=HYPERLINK("http://evil")', '+SUM(1,1)'],
        ['  @cmd', '正常,含逗号\n换行"引号"'],
        ['＝全角', 12],
      ],
    )
    expect(csv).toBe(
      '题干,选项\r\n' +
        '"\'=HYPERLINK(""http://evil"")","\'+SUM(1,1)"\r\n' +
        '\'  @cmd,"正常,含逗号\n换行""引号"""\r\n' +
        '\'＝全角,12\r\n',
    )
  })
})
