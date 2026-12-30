import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ManuscriptView } from '../manuscript-view'
import { api } from '@/lib/api'

vi.mock('@/hooks/use-is-mobile', () => ({ useIsMobile: () => true }))
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }))

function renderView(md: string, contentCategory?: string) {
 vi.mocked(api.get).mockResolvedValue({ data: md })
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
 return render(
  <QueryClientProvider client={client}>
   <ManuscriptView resourceId={1} initialPercent={0} onProgress={() => {}} contentCategory={contentCategory} />
  </QueryClientProvider>,
 )
}

describe('ManuscriptView', () => {
 it('空白正文按不可用处理，不显示空白阅读页', async () => {
  renderView('  \n  ')
  expect(await screen.findByText('在线作品加载失败')).toBeVisible()
  expect(screen.queryByRole('article')).not.toBeInTheDocument()
 })

 it('把摘要渲染为独立卡片并从正文流中移除', async () => {
  const { container } = renderView('# 论文标题\n\n## 摘要\n\n本文研究排版层级。\n\n**关键词**：排版；层级\n\n## 1 引言\n\n正文第一段。\n\n### 1.1 子节\n\n子节正文。')
  const abstract = await screen.findByRole('region', { name: '摘要' })
  expect(abstract).toHaveTextContent('本文研究排版层级。')
  expect(abstract).not.toHaveTextContent('正文第一段。')
  expect(container.querySelectorAll('.markdown-body')).toHaveLength(1)
  expect(screen.getByRole('heading', { level: 1, name: '论文标题' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: '1 引言' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: '1.1 子节' })).toBeInTheDocument()
  expect(screen.getByText('关键词').closest('p')).toHaveClass('md-keywords')
 })

 it('识别旧稿 blockquote 摘要', async () => {
  renderView('> **摘　要**　旧稿摘要正文。\n\n## 1 引言\n\n正文。')
  const abstract = await screen.findByRole('region', { name: '摘要' })
  expect(abstract).toHaveTextContent('旧稿摘要正文。')
 })

 it('区分图注、表注，并把表格包进横向滚动容器', async () => {
  renderView('## 1 引言\n\n正文。\n\n| 指标 | 值 |\n| --- | --- |\n| 行高 | 1.95 |\n\n*表 1　指标表*\n\n![图 1](https://example.com/a.png)\n\n*图 1　示意图*')
  const table = await screen.findByRole('table')
  expect(table.parentElement).toHaveClass('md-table-wrap')
  expect(screen.getByText(/^表 1/).closest('p')).toHaveClass('md-caption')
  expect(screen.getByText(/^图 1/).closest('p')).toHaveClass('md-caption')
 })

 it('参考文献逐条分段且不重复标题', async () => {
  renderView('## 1 引言\n\n正文。\n\n## 参考文献\n\n[1] 张三. 论文[J]. 期刊, 2026.\n\n[2] 李四. 专著[M]. 出版社, 2025.')
  const first = await screen.findByText(/^\[1\]/)
  const second = screen.getByText(/^\[2\]/)
  expect(first.tagName).toBe('P')
  expect(second.tagName).toBe('P')
  expect(first).not.toBe(second)
  expect(screen.queryByRole('heading', { name: '参考文献' })).not.toBeInTheDocument()
 })

 it('保留移动端题录之前的内容和图片，并让目录指向实际标题', async () => {
 vi.mocked(api.get).mockResolvedValue({ data: '前置内容\n\n# 标题\n\n![机构图](https://example.com/a.png)\n\n> **摘要** 摘要内容\n\n## 1 **方法**\n\n正文\n\n## 1 **方法**\n\n```md\n## 假标题\n```\n\n### 子节' })
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
 render(<QueryClientProvider client={client}><ManuscriptView resourceId={1} initialPercent={0} onProgress={() => {}} /></QueryClientProvider>)
 expect(await screen.findByText('前置内容')).toBeInTheDocument()
 expect(screen.getByAltText('机构图')).toBeInTheDocument()
 const headings = screen.getAllByRole('heading', { name: '1 方法' })
 await waitFor(() => expect(headings[0].id).toBeTruthy())
 expect(headings[0].id).not.toBe(headings[1].id)
 fireEvent(window, new Event('rubbish:open-toc'))
 const dialog = screen.getByRole('dialog', { name: '文章目录' })
 expect(dialog.textContent).not.toContain('假标题')
 expect(dialog.textContent?.match(/方法/g)).toHaveLength(2)
 })

 it('保留编辑器写入的行内排版并清洗脚本', async () => {
  const { container } = renderView(
    '## 1 引言\n\n<mark>高亮</mark> 与 <u>下划线</u>，公式 $E=mc^2$。\n\n<script>alert(1)</script>',
  )
  expect(await screen.findByText('高亮')).toBeInTheDocument()
  expect(container.querySelector('mark')?.textContent).toBe('高亮')
  expect(container.querySelector('u')?.textContent).toBe('下划线')
  expect(container.querySelector('.katex')).toBeTruthy()
  expect(container.querySelector('script')).toBeNull()
 })

 it('渲染 pandoc 转出的多行 aligned 公式与编号', async () => {
  const md = [
    '## 1 引言',
    '',
    '正文。',
    '',
    '$$',
    '\\begin{aligned}',
    'K &= (\\gamma - 1) m_{0} c^{2} \\\\',
    '  &= \\frac{1}{2} m_{0} v^{2}',
    '\\end{aligned}',
    '\\tag{3.5}',
    '$$',
    '',
  ].join('\n')
  const { container } = renderView(md)
  expect(await screen.findByText('正文。')).toBeInTheDocument()
  expect(container.querySelector('.katex-display')).toBeTruthy()
  expect(container.textContent).toContain('3.5')
 })
 it('娱乐稿整节丢弃一级参考文献标题，不留下合并残段', async () => {
  const body = '这是自由创作正文。'.repeat(90)
  renderView(`## 开头\n\n${body}[1] 这里引用了文献。\n\n# 参考文献\n\n[1] 张三. 论文[J]. 期刊, 2026.\n\n[2] 李四. 专著[M]. 出版社, 2025.`, 'fun')
  expect(await screen.findByText(/这是自由创作正文/)).toBeInTheDocument()
  expect(screen.queryByText(/出处与资料/)).not.toBeInTheDocument()
  expect(screen.queryByText(/张三\. 论文/)).not.toBeInTheDocument()
 })

 it('文献引用悬停显示条目预览，Esc 关闭', async () => {
  renderView('## 1 引言\n\n正文[1]引用了结论。\n\n## 参考文献\n\n[1] 张三. 论文[J]. 期刊, 2026.')
  const cite = await waitFor(() => {
   const el = document.querySelector('.md-cite')
   expect(el).toBeTruthy()
   return el as HTMLElement
  })
  fireEvent.mouseOver(cite)
  const tip = document.querySelector('.md-cite-popover') as HTMLElement
  expect(tip).toBeTruthy()
  expect(tip.hidden).toBe(false)
  expect(tip.textContent).toContain('张三. 论文')
  expect(cite.getAttribute('aria-describedby')).toBe('md-cite-popover')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(tip.hidden).toBe(true)
 })

 it('渲染前剥离 Word 转换残留的 HTML 注释', async () => {
  renderView('# 标题\n\n<!-- Start of picture text -->\n\n正文第一段。\n\n<!--\n多行注释\n也应被剥掉\n-->\n\n正文第二段。')
  expect(await screen.findByText('正文第一段。')).toBeInTheDocument()
  expect(screen.queryByText(/Start of picture text/)).not.toBeInTheDocument()
  expect(screen.queryByText(/End of picture text/)).not.toBeInTheDocument()
  expect(screen.queryByText(/多行注释/)).not.toBeInTheDocument()
  expect(screen.getByText('正文第二段。')).toBeInTheDocument()
 })

 it('图片 404 时显示占位元素而不是把 alt 长文本当正文渲染', async () => {
  const longAlt = 'E=mc^2 整段 LaTeX 公式回退内容，原图 404 时不应以正文形式出现'
  renderView(`## 1 引言\n\n正文。\n\n![${longAlt}](data:image/png;base64,AAAABBBB)`)
  const img = await screen.findByAltText(longAlt)
  // 模拟原图加载失败（404）
  fireEvent.error(img)
  const placeholder = await screen.findByText('图示未随稿附上')
  expect(placeholder).toBeInTheDocument()
  // alt 长文本不作为可见文字渲染（只保留在 aria-label 里）
  expect(screen.queryByText(/LaTeX 公式回退内容/)).not.toBeInTheDocument()
  expect(placeholder.closest('[role="img"]')).toHaveAttribute('aria-label', longAlt)
 })
})

describe('D3 附录折叠排版', () => {
 it('附录与补充材料默认收起，点击展开后可再收起，不吞掉后续内容', async () => {
  const { container } = renderView('# 标题\n\n## 1 引言\n\n正文。\n\n## 附录\n\n附录正文。\n\n## 补充材料\n\n补充正文。')
  await screen.findByText('附录正文。')
  const toggle = container.querySelector<HTMLButtonElement>('.md-appendix-toggle')!
  expect(toggle).toBeTruthy()
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  const appendixBody = screen.getByText('附录正文。')
  await waitFor(() => expect(appendixBody.hidden).toBe(true))
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(appendixBody.hidden).toBe(false))
  expect(screen.getByText('补充正文。').hidden).toBe(true)
  fireEvent.click(toggle)
  await waitFor(() => expect(appendixBody.hidden).toBe(true))
 })
})
