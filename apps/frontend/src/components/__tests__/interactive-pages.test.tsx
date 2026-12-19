import type { ReactNode } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
    params,
    ...rest
  }: {
    children: ReactNode
    to?: string
    search?: Record<string, unknown>
    params?: Record<string, string>
    [key: string]: unknown
  }) => {
    const query = search ? `?${new URLSearchParams(search as Record<string, string>).toString()}` : ''
    let path = String(to ?? '#')
    for (const [key, value] of Object.entries(params ?? {})) {
      path = path.replace(`$${key}`, value)
    }
    return <a href={`${path}${query}`} {...rest}>{children}</a>
  },
}))

import { CreationTrail } from '@/components/me/creation-trail'
import { FieldAtlas } from '@/components/fields/field-atlas'
import { ToolboxCategoryBoard } from '@/components/toolbox/toolbox-category-board'
import { ToolboxDrawerTabs } from '@/components/toolbox/toolbox-drawer-tabs'
import { PracticeBanner } from '@/components/toolbox/practice-banner'
import { CatalogDraw } from '@/components/catalog/catalog-draw'
import type { DisciplineOption, ResourceResponse } from '@/lib/types'

describe('CreationTrail', () => {
  it('renders four linked stations and switches the readout on hover', () => {
    const { container } = render(
      <CreationTrail counts={{ total: 9, draft: 2, under_review: 4, revision: 1, published: 2 }} />,
    )
    const readout = container.querySelector('.creation-trail-readout') as HTMLElement
    expect(container.querySelectorAll('.creation-trail-stop')).toHaveLength(4)
    expect(within(readout).getByText('存在发文向导里，还没投出去。')).toBeInTheDocument()
    fireEvent.mouseEnter(container.querySelector('.creation-trail-stop[data-stage="revision"]')!)
    expect(readout.textContent).toContain('第三站 · 待修改')
    expect(readout.textContent).toContain('按意见改完、逐条回应，再重交。')
    expect(container.querySelector('a[href="/studio/works?status=reviewing"]')).not.toBeNull()
  })
})

describe('FieldAtlas', () => {
  const disciplines: DisciplineOption[] = [
    { id: 1, slug: 'literature', name: '中国语言文学', description: '文本与文学史。', subdisciplines: [] },
    { id: 2, slug: 'sociology', name: '社会学', description: '社会结构与关系。', subdisciplines: [{ id: 11, slug: 'urban', name: '城市社会学' }] },
    { id: 3, slug: 'biology', name: '生命科学', description: '生命系统。', subdisciplines: [] },
  ]

  it('selects a star on hover and keeps a mobile list of every field', () => {
    const { container } = render(<FieldAtlas disciplines={disciplines} />)
    expect(container.querySelector('.field-atlas-core strong')).toHaveTextContent('3')
    expect(container.querySelector('.field-atlas-title')).toHaveTextContent('中国语言文学')
    const nodes = container.querySelectorAll('.field-atlas-node')
    fireEvent.mouseEnter(nodes[1])
    expect(container.querySelector('.field-atlas-title')).toHaveTextContent('社会学')
    expect(screen.getByText('城市社会学')).toBeInTheDocument()
    expect(container.querySelectorAll('.field-atlas-mobile-card')).toHaveLength(3)
    expect(container.querySelector('a[href="/fields/sociology"]')).not.toBeNull()
  })
})

describe('ToolboxDrawerTabs', () => {
  it('reports the chosen category and marks the active drawer', () => {
    const onChoose = vi.fn()
    const { container } = render(
      <ToolboxDrawerTabs
        total={198}
        active=""
        onChoose={onChoose}
        tabs={[
          { key: '', label: '全部', count: 198 },
          { key: 'free', label: '免费资源', count: 89 },
        ]}
      />,
    )
    const buttons = container.querySelectorAll<HTMLButtonElement>('.toolbox-drawer-tab')
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(buttons[1])
    expect(onChoose).toHaveBeenCalledWith('free')
  })
})

describe('ToolboxCategoryBoard', () => {
  it('renders nine shelves without clients and opens the chosen category', () => {
    const onChoose = vi.fn()
    const { container } = render(
      <ToolboxCategoryBoard
        categories={[
          { key: 'finder', label: '查文献', count: 38 },
          { key: 'office', label: '办公与文档', count: 7 },
          { key: 'practice', label: '刷题', count: 3 },
          { key: 'client', label: '客户端', count: 4 },
        ]}
        items={[
          { name: 'iLovePDF', category: 'office' },
          { name: 'WPS Office', category: 'office' },
          { name: '腾讯文档', category: 'office' },
        ]}
        onChoose={onChoose}
      />,
    )
    const tiles = container.querySelectorAll<HTMLButtonElement>('.toolbox-shelf-tile')
    expect(tiles).toHaveLength(3)
    expect(container.textContent).toContain('iLovePDF · WPS Office · 腾讯文档')
    expect(
      Array.from(tiles).some((tile) => tile.getAttribute('aria-label')?.includes('客户端')),
    ).toBe(false)
    fireEvent.click(tiles[1])
    expect(onChoose).toHaveBeenCalledWith('office')
  })
})

describe('CatalogDraw', () => {
  const works = [
    { id: 1, title: '一篇作品', short_title: '一篇作品', authors: ['甲'], year: 2026 },
    { id: 2, title: '另一篇作品', short_title: '另一篇作品', authors: ['乙'], year: 2025 },
  ] as ResourceResponse[]

  it('draws immediately with reduced motion and links to the chosen work', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never
    vi.spyOn(Math, 'random').mockReturnValue(0)
    render(<CatalogDraw works={works} />)
    fireEvent.click(screen.getByRole('button', { name: /抽一卷/ }))
    expect(screen.getByText('一篇作品')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /就读这篇/ })).toHaveAttribute('href', '/catalog/1')
  })
})


describe('PracticeBanner', () => {
  it('puts the self-hosted practice entry in-site with its cost stated', () => {
    const { container } = render(
      <PracticeBanner
        item={{
          slug: 'tixing',
          name: 'Rubbish 刷题 · 离线题库',
          url: '/practice/',
          summary: '离线题库',
          caveat: '记录只保存在本机浏览器。',
        }}
      />,
    )
    expect(container.querySelector('a[href="/practice/"]')).not.toBeNull()
    expect(container.querySelector('a[href="/toolbox/tixing"]')).not.toBeNull()
    expect(container.textContent).toMatch(/装进口袋|question bank in your pocket/i)
    expect(container.textContent).toContain('32')
    expect(container.textContent).toContain('641')
    expect(container.textContent).toContain('记录只保存在本机浏览器')
    // 站内工具不新开标签页
    expect(container.querySelector('a[href="/practice/"]')?.getAttribute('target')).toBeNull()
  })
})
