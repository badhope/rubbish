import { describe, expect, it } from 'vitest'
import {
  DEPARTMENTS,
  SPECIAL_ACADEMY,
  departmentBySlug,
  departmentOfWork,
  departmentOfTopic,
  institutionBySlug,
  isDepartment,
  unitOfWork,
} from '@/lib/departments'

describe('six-archive taxonomy', () => {
  it('keeps six departments and eighteen units from the organisation table', () => {
    expect(DEPARTMENTS).toHaveLength(6)
    expect(DEPARTMENTS.map((dept) => dept.no)).toEqual(['01', '02', '03', '04', '05', '06'])
    expect(DEPARTMENTS.flatMap((dept) => dept.units)).toHaveLength(18)
    expect(departmentBySlug('paranormal')?.units).toHaveLength(6)
    expect(departmentBySlug('machines')?.units).toEqual(['非人类智能研究所'])
  })

  it('scatters works across departments by discipline and form instead of dumping all absurd work into 04', () => {
    expect(departmentOfWork({ id: 1, title: '大模型推理优化', discipline: '计算机科学', tags: ['人工智能'], track: 'paper', content_track: 'paper' })).toBe('machines')
    expect(departmentOfWork({ id: 2, title: '大学生情绪来源观察', discipline: '心理学', tags: ['心理学'], track: 'paper', content_track: 'paper' })).toBe('field')
    expect(departmentOfWork({ id: 3, title: '青青草原生态位研究', discipline: '生态与环境科学', tags: ['生态学'], track: 'absurd', content_track: 'paper' })).toBe('frontier')
    expect(departmentOfWork({ id: 4, title: '研究生心理焦虑的戏仿研究', discipline: '心理学', tags: ['心理学'], track: 'absurd', content_track: 'paper', content_genre: 'joke' })).toBe('paranormal')
    expect(departmentOfWork({ id: 5, title: '新茶饮定价策略', discipline: '管理学', tags: ['管理'], track: 'paper', content_track: 'paper' })).toBe('strategy')
    expect(departmentOfWork({ id: 6, title: '古籍中的胡椒考', discipline: '人文与文化研究', tags: ['文化'], track: 'serious', content_track: 'paper' })).toBe('special')
  })

  it('assigns each work to a sub-institution inside its department', () => {
    expect(unitOfWork({ id: 1, title: '地外文明信号分析', discipline: '物理与宇宙学', tags: [] }, 'frontier')).toBe('地外事务研究部')
    expect(unitOfWork({ id: 2, title: '实验异常记录', discipline: '化学', tags: [] }, 'frontier')).toBe('未知事物研究中心')
    expect(unitOfWork({ id: 3, title: '失败项目复盘', discipline: '管理学', tags: [] }, 'special')).toBe('失败项目管理处')
    expect(unitOfWork({ id: 4, title: '无用冷知识百科', discipline: '心理学', tags: [], content_genre: 'joke' }, 'paranormal')).toBe('无用知识管理局')
    expect(unitOfWork({ id: 5, title: '任意题目', discipline: '计算机科学', tags: [] }, 'machines')).toBe('非人类智能研究所')
    expect(unitOfWork({ id: 6, title: '城市青年职场关系的田野调查', abstract: '本文围绕该问题展开访谈。', discipline: '社会学', tags: [] }, 'field')).toBe('人类行为观察站')
    expect(unitOfWork({ id: 7, title: '一个未解问题：研究生组会焦虑', abstract: '本文分析其成因。', discipline: '心理学', tags: [] }, 'field')).toBe('未解决问题登记处')
  })

  it('keeps the Special Academy outside the six-department routing', () => {
    expect(SPECIAL_ACADEMY.slug).toBe('academy')
    expect(institutionBySlug('academy')).toBe(SPECIAL_ACADEMY)
    expect(isDepartment(institutionBySlug('academy'))).toBe(false)
    expect(isDepartment(institutionBySlug('paranormal'))).toBe(true)
    expect(institutionBySlug('unknown')).toBeUndefined()
  })

  it('routes forum topics into the same departments', () => {
    expect(departmentOfTopic({ id: 1, title: '大模型写作讨论', board_name: '技术' })).toBe('machines')
    expect(departmentOfTopic({ id: 2, title: '荒诞小说连载', board_name: '创作' })).toBe('paranormal')
    expect(departmentOfTopic({ id: 3, title: '校园调研访谈招募', board_name: '田野' })).toBe('field')
  })
})
