import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownContent } from '@/components/common/markdown-content'
import { api } from '@/lib/api'

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async () => ({ svg: '<svg data-testid="mermaid-svg"></svg>' })),
  },
}))

describe('MarkdownContent', () => {
  it('renders headings, GFM tables, math and inline HTML in one pass', () => {
    const { container } = render(
      <MarkdownContent
        text={[
          '# 标题',
          '',
          '| 项目 | 数值 |',
          '| --- | --- |',
          '| 甲 | 1 |',
          '',
          '行内公式 $E=mc^2$',
          '',
          '<mark>高亮</mark> 与 <u>下划线</u>',
          '',
          '**作者：**马必略',
        ].join('\n')}
      />,
    )
    expect(container.querySelector('h1')?.textContent).toBe('标题')
    expect(container.querySelector('.md-table-wrap table')).toBeTruthy()
    expect(container.querySelector('.md-table-block .md-table-hint')?.textContent).toBe('左右滑动查看完整表格')
    expect(container.querySelector('.katex')).toBeTruthy()
    expect(container.querySelector('mark')?.textContent).toBe('高亮')
    expect(container.querySelector('u')?.textContent).toBe('下划线')
    expect(container.querySelector('strong')?.textContent).toBe('作者：')
  })

  it('highlights fenced code blocks with hljs token classes', () => {
    const { container } = render(
      <MarkdownContent text={'```js\nconst answer = 42\n```'} />,
    )
    expect(container.querySelector('pre code.hljs')).toBeTruthy()
    expect(container.querySelector('.hljs-keyword')?.textContent).toBe('const')
    expect(container.querySelector('.hljs-number')?.textContent).toBe('42')
    expect(container.querySelector('.md-pre-wrap button[aria-label="复制代码"]')?.textContent).toBe('复制')
  })

  it('renders ```mermaid blocks through the lazy mermaid renderer', async () => {
    const { container } = render(
      <MarkdownContent text={'```mermaid\ngraph TD\n  A --> B\n```'} />,
    )
    await waitFor(() => {
      expect(container.querySelector('.md-mermaid[data-mermaid-state="ready"] svg')).toBeTruthy()
    })
  })

  it('keeps figure captions and data images instead of stripping them', () => {
    const data = 'data:image/png;base64,iVBORw0KGgo='
    const { container } = render(
      <MarkdownContent
        text={`<figure><img src="${data}" alt="图" /><figcaption>图 1 测试</figcaption></figure>`}
      />,
    )
    expect(container.querySelector('figure')).toBeTruthy()
    expect(container.querySelector('figcaption')?.textContent).toBe('图 1 测试')
    expect(container.querySelector('img')?.getAttribute('src')).toBe(data)
  })

  it('sanitizes scripts and event handlers', () => {
    const { container } = render(
      <MarkdownContent text={'<img src="x" onerror="alert(1)" /><script>alert(1)</script>'} />,
    )
    const img = container.querySelector('img')
    expect(img?.getAttribute('onerror')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
  })

  it('把 @用户名 变成个人页链接，但只限论坛正文', () => {
    const text = '前一句，@bigbad 看这个；邮箱 a@b.com 不算，代码 `@nobody` 也不算。'
    const { container, rerender } = render(<MarkdownContent text={text} mentions />)
    const link = container.querySelector('a.md-mention')
    expect(link?.getAttribute('href')).toBe('/u/bigbad')
    expect(link?.textContent).toBe('@bigbad')
    // 邮箱、行内代码不生成链接
    expect(container.querySelector('a[href="/u/b.com"]')).toBeNull()
    expect(container.querySelector('a[href="/u/nobody"]')).toBeNull()
    rerender(<MarkdownContent text={text} />)
    expect(container.querySelector('a.md-mention')).toBeNull()
  })

  it('审稿内嵌图通过带鉴权的 axios 拉取 blob 后再显示', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue({
      data: new Blob(['png'], { type: 'image/png' }),
    } as never)
    const createObjectURL = vi.fn(() => 'blob:review-image')
    const revokeObjectURL = vi.fn()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL
    try {
      const { container } = render(
        <MarkdownContent text="![图 1](/api/review/assignments/601/img/1)" />,
      )
      await waitFor(() => {
        expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:review-image')
      })
      expect(getSpy).toHaveBeenCalledWith(
        '/review/assignments/601/img/1',
        expect.objectContaining({ responseType: 'blob' }),
      )
    } finally {
      getSpy.mockRestore()
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
    }
  })
})
