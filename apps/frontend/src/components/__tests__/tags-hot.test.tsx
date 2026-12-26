import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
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

import { TagInkCloud } from '@/components/tags/tag-ink-cloud'
import { YearRuler } from '@/components/tags/year-ruler'
import { HotGauge } from '@/components/explore/hot-gauge'

describe('TagInkCloud', () => {
  it('scales the word size by count and links each tag to its page', () => {
    const { container } = render(
      <TagInkCloud buckets={[{ value: '心理学', count: 43 }, { value: '社会学', count: 5 }]} />,
    )
    const items = container.querySelectorAll<HTMLAnchorElement>('.tag-ink-item')
    expect(items).toHaveLength(2)
    expect(items[0].style.getPropertyValue('--tag-size')).toBe('26px')
    expect(items[1].style.getPropertyValue('--tag-size')).toBe('13px')
    expect(items[0].getAttribute('data-tier')).toBe('4')
    expect(items[0].getAttribute('href')).toContain('/tags/心理学')
    // 链接列在 aria 允许的导航角色里，不再把 role="listitem" 塞给 <a>。
    expect(container.querySelector('nav.tag-ink-cloud')).not.toBeNull()
    expect(container.querySelector('[role="listitem"]')).toBeNull()
  })
})

describe('YearRuler', () => {
  it('uses a single archive card when only one year exists', () => {
    const { container } = render(<YearRuler years={[{ value: '2026', count: 291 }]} />)
    const link = container.querySelector<HTMLAnchorElement>('.year-ruler-single')
    expect(link).not.toBeNull()
    expect(link?.textContent).toContain('2026')
    expect(link?.textContent).toContain('291 篇作品')
    expect(link?.getAttribute('href')).toBe('/catalog?year=2026')
  })

  it('sorts multiple years from old to new and scales stem height', () => {
    const { container } = render(
      <YearRuler years={[{ value: '2026', count: 100 }, { value: '2024', count: 25 }]} />,
    )
    const links = container.querySelectorAll<HTMLAnchorElement>('.year-ruler-year')
    expect(links).toHaveLength(2)
    expect(links[0].textContent).toContain('2024')
    expect(links[1].textContent).toContain('2026')
    const stems = container.querySelectorAll<HTMLElement>('.year-ruler-stem')
    expect(stems[0].style.getPropertyValue('--year-height')).toBe('43px')
    expect(stems[1].style.getPropertyValue('--year-height')).toBe('92px')
  })
})

describe('HotGauge', () => {
  it('clamps the arc between 0 and 100 and keeps a readable label', () => {
    const { container } = render(<HotGauge score={55} label="火候" />)
    expect(screen.getByRole('img', { name: '火候 55' })).toBeInTheDocument()
    expect(container.querySelector('.hot-gauge strong')).toHaveTextContent('55')
    const path = container.querySelector<SVGPathElement>('.hot-gauge-arc')
    expect(path?.style.strokeDasharray).toContain('55')
  })
})
