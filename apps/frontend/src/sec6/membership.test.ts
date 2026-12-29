import { describe, expect, it } from 'vitest'
import { sectionOfWork } from './membership'

type Work = Parameters<typeof sectionOfWork>[0]
const work = (patch: Partial<Work>): Work => ({ title: '', ...patch }) as Work

describe('which section a work appears in', () => {
  it('keeps every absurd paper, story and joke in Rubbish, whatever it is about', () => {
    expect(sectionOfWork(work({ track: 'absurd', content_track: 'paper', title: '猫科动物占领地球研究', discipline: '生物学' }))).toBe('rubbish')
    expect(sectionOfWork(work({ track: 'absurd', content_track: 'essay', content_genre: 'fiction', title: '未来战略' }))).toBe('rubbish')
    expect(sectionOfWork(work({ track: 'absurd', content_track: 'essay', content_genre: 'joke' }))).toBe('rubbish')
  })

  it('puts serious work in exactly one of the two research sections', () => {
    for (const discipline of ['物理学', '历史学', '计算机科学', '社会学', undefined]) {
      expect(['advances', 'perspectives']).toContain(sectionOfWork(work({ track: 'serious', content_track: 'paper', title: '一项研究', discipline })))
    }
  })
})
