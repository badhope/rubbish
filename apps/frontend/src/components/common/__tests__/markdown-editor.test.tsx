import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownEditor } from '@/components/common/markdown-editor'

function renderEditor(ui: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
}

describe('MarkdownEditor', () => {
  it('wraps the full toolbar on narrow screens so every control stays visible', () => {
    renderEditor(<MarkdownEditor value="" onChange={vi.fn()} snapshotKey="toolbar-test" />)
    const toolbar = screen.getByRole('button', { name: '加粗（Ctrl+B）' }).parentElement
    expect(toolbar?.className).toContain('flex-wrap')
    expect(toolbar?.className).not.toContain('overflow-x-auto')
    const count = screen.getByTestId('md-char-count')
    expect(count.parentElement?.className).toContain('max-sm:w-full')
    expect(count.parentElement?.className).toContain('shrink-0')
    expect(count.parentElement?.className).toContain('flex-nowrap')
  })

  it('wraps compact toolbar controls instead of clipping or squeezing them', () => {
    renderEditor(<MarkdownEditor value="" onChange={vi.fn()} compact />)
    const toolbar = screen.getByRole('button', { name: '加粗（Ctrl+B）' }).parentElement
    expect(toolbar?.className).toContain('flex-wrap')
    expect(toolbar?.className).not.toContain('overflow-x-auto')
  })

  it('portals focus mode to body and exits with Escape', () => {
    const { container } = renderEditor(<MarkdownEditor value="正文" onChange={vi.fn()} snapshotKey="focus-test" />)
    fireEvent.click(screen.getByRole('button', { name: '专注模式' }))
    const editor = screen.getByTestId('markdown-editor')
    expect(editor.parentElement).toBe(document.body)
    expect(editor.className).toContain('fixed inset-0')
    expect(editor.className).toContain('z-[70]')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(container.contains(screen.getByTestId('markdown-editor'))).toBe(true)
  })
})
