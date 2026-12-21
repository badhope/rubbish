import type { ReactNode } from 'react'
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { I18nRuntime } from '@/components/i18n-runtime'
import { getLang, setLang } from '@/lib/i18n'
import { MeReadingHistory } from '../me-reading-history'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ params, children }: { params: { resourceId: string }; children: ReactNode }) => (
    <a href={`/catalog/${params.resourceId}`}>{children}</a>
  ),
}))

vi.mock('@/hooks/api/use-modules', () => ({
  useReadingHistory: () => ({
    data: {
      meta: { total: 3, total_pages: 1 },
      data: [
        { resource_id: 1, title: '已读完', authors: ['继续'], progress_percent: 0, completed: false },
        { resource_id: 2, title: '30 天', authors: ['安全'], progress_percent: 46, completed: false },
        { resource_id: 3, title: '再读', authors: ['通知'], progress_percent: 100, completed: true },
      ],
    },
  }),
  useRemoveFromHistory: () => ({}),
}))

describe('Reading history in both languages', () => {
  it('translates progress and actions inside links and preserves original titles and authors', () => {
    const initial = getLang()
    setLang('en')
    const { unmount } = render(<><I18nRuntime /><MeReadingHistory /></>)
    try {
      expect(screen.getByText('Just started')).toBeInTheDocument()
      expect(screen.getByText('46% read')).toBeInTheDocument()
      expect(screen.getByText('Finished')).toBeInTheDocument()
      expect(screen.getAllByRole('link', { name: 'Continue' })).toHaveLength(2)
      expect(screen.getByRole('link', { name: 'Read again' })).toHaveAttribute('href', '/catalog/3')
      for (const original of ['已读完', '继续', '30 天', '安全', '再读', '通知']) {
        expect(screen.getByText(original)).toBeInTheDocument()
      }
      const remove = screen.getByRole('button', { name: 'Remove from reading history: 30 天' })
      expect(remove).toHaveAttribute('data-size', 'icon-sm')
      act(() => setLang('zh'))
      expect(screen.getByText('读到 46%')).toBeInTheDocument()
      expect(remove).toHaveAccessibleName('从阅读记录移除：30 天')
    } finally {
      unmount()
      setLang(initial)
    }
  })
})
