import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ArticleCover } from '@/components/common/article-cover'
import type { ResourceResponse } from '@/lib/types'

const cover = {
  title: '测试封面',
  cover_image: '/covers/physics-2.jpg',
  cover_theme: 'paper',
} as ResourceResponse

describe('ArticleCover', () => {
  it('offers 320/800/1600 candidates and keeps the caller sizes', () => {
    const { container } = render(<ArticleCover resource={cover} sizes="(max-width: 640px) 45vw" />)
    const img = container.querySelector('img')
    expect(img?.getAttribute('srcset')).toBe(
      '/covers/physics-2-320.webp 320w, /covers/physics-2-800.webp 800w, /covers/physics-2.jpg 1600w',
    )
    expect(img?.getAttribute('sizes')).toBe('(max-width: 640px) 45vw')
  })

  it('does not add candidates for non-bundled uploads', () => {
    const { container } = render(
      <ArticleCover resource={{ ...cover, cover_image: '/api/catalog/1/img/2' }} />,
    )
    expect(container.querySelector('img')?.hasAttribute('srcset')).toBe(false)
  })

  it('fades the decoded image in instead of hard-swapping the placeholder', () => {
    const { container } = render(<ArticleCover resource={cover} />)
    const img = container.querySelector('img') as HTMLImageElement
    expect(img).toHaveClass('opacity-0')
    fireEvent.load(img)
    expect(img).toHaveClass('opacity-100')
    expect(container.querySelector('[data-cover-placeholder]')).toHaveClass('opacity-0')
  })
})
