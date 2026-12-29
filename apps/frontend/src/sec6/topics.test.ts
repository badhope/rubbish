import { describe, expect, it } from 'vitest'
import { DEPARTMENTS } from '@/lib/departments'
import { movedDepartment } from './moved'
import { readTopicSearch, sectionsOfTopic, topicBySlug, topicOfWork, topicsOf, TOPICS } from './topics'

type Work = Parameters<typeof topicOfWork>[0]
const work = (patch: Partial<Work>): Work => ({ id: 1, title: '', ...patch }) as Work

describe('topics: the former units, inside the sections', () => {
  it('has one topic for every unit, under its own name, and no other', () => {
    expect(TOPICS.map((topic) => topic.zh).sort()).toEqual(DEPARTMENTS.flatMap((department) => department.units).sort())
    expect(new Set(TOPICS.map((topic) => topic.slug)).size).toBe(TOPICS.length)
  })

  it('counts each work once, fullest topic first, and leaves out topics with nothing in them', () => {
    const works = [work({ unit: '非人类智能研究所' }), work({ unit: '地外事务研究部' }), work({ unit: '非人类智能研究所' })]
    expect(topicsOf(works).map(({ topic, count }) => [topic.slug, count])).toEqual([['nonhuman', 2], ['off-world', 1]])
  })

  it('shows one topic in every section that has works on it', () => {
    const works = [
      work({ title: '大模型综述', discipline: '人工智能', track: 'serious', content_track: 'paper' }),
      work({ title: '给大模型算命', discipline: '人工智能', track: 'absurd', content_track: 'paper' }),
    ]
    expect(sectionsOfTopic(topicBySlug('nonhuman')!, works)).toEqual({ advances: 1, rubbish: 1 })
  })

  it('reads the address, and falls back to the section when the topic is unknown', () => {
    expect(readTopicSearch({ topic: 'bias' })).toEqual({ topic: 'bias' })
    expect(readTopicSearch({ topic: 'bias', page: '3' })).toEqual({ topic: 'bias', page: 3 })
    expect(readTopicSearch({ topic: 'bias', page: '-2' })).toEqual({ topic: 'bias' })
    expect(readTopicSearch({ topic: 'nope', page: 2 })).toEqual({})
    expect(readTopicSearch({ page: 2 })).toEqual({})
  })

  it('sends every old department address to where its works are now', () => {
    expect(movedDepartment('/departments')).toEqual({ to: '/catalog', search: {} })
    expect(movedDepartment('/departments/')).toEqual({ to: '/catalog', search: {} })
    expect(DEPARTMENTS.map((department) => movedDepartment(`/departments/${department.slug}`)?.to)).toEqual([
      '/advances', '/perspectives', '/advances', '/rubbish', '/perspectives', '/advances',
    ])
    expect(movedDepartment('/departments/machines')?.search).toEqual({ topic: 'nonhuman' })
    expect(movedDepartment('/departments/closed')).toEqual({ to: '/catalog', search: {} })
    expect(movedDepartment('/departments/toString')).toEqual({ to: '/catalog', search: {} })
    expect(movedDepartment('/advances')).toBeUndefined()
    expect(movedDepartment('/departmentsx')).toBeUndefined()
  })
})
