import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Route as Advances } from '@/routes/advances'
import { Route as Perspectives } from '@/routes/perspectives/index'
import { Route as Open } from '@/routes/open'
import { Route as Inquiry } from '@/routes/inquiry/index'
import { Route as NewConcern } from '@/routes/inquiry/new'
import { Route as Rubbish } from '@/routes/rubbish'

const { get, account } = vi.hoisted(() => ({ get: vi.fn(), account: { id: 1, username: 'reader' } }))
vi.mock('@/lib/api', () => ({ api: { get } }))
vi.mock('@/lib/auth', () => ({ getAuthState: () => ({ isAuthenticated: true }), useAuthStore: Object.assign(() => 1, { getState: () => ({ sessionVersion: 1 }) }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: account }) }))
vi.mock('@/hooks/use-is-mobile', () => ({ useIsMobile: () => false }))
vi.mock('@/lib/i18n', () => ({ useLang: () => 'zh', translateText: (s: string) => s }))
vi.mock('@/sec6/shell/section-board', () => ({ SectionBoard: () => null }))
vi.mock('@/sec6/pages/section-front', () => ({ SectionFront: ({ kind }: { kind?: string }) => <p>{kind ?? 'all'}</p> }))
vi.mock('@/sec6/pages/section-topics', () => ({ TopicPage: ({ page = 1 }: { page?: number }) => <p>page {page}</p> }))
vi.mock('@/components/home/question-bar', () => ({ QuestionBar: () => null }))
vi.mock('@/components/layout/masthead', () => ({ Masthead: () => null }))
vi.mock('@/components/common/state', () => ({ LoadingSkeleton: () => null, ErrorState: ({ message }: { message: string }) => <p>{message}</p> }))

async function visit(url: string) {
  const root = createRootRoute()
  const tree = root.addChildren([
    Advances.update({ path: '/advances', getParentRoute: () => root } as never),
    Perspectives.update({ path: '/perspectives', getParentRoute: () => root } as never),
    Open.update({ path: '/open', getParentRoute: () => root } as never),
    Inquiry.update({ path: '/inquiry', getParentRoute: () => root } as never),
    NewConcern.update({ path: '/inquiry/new', getParentRoute: () => root } as never),
    Rubbish.update({ path: '/rubbish', getParentRoute: () => root } as never),
  ])
  const router = createRouter({ routeTree: tree, history: createMemoryHistory({ initialEntries: [url] }) })
  // Resolve the initial location before the component assertions start.
  // Otherwise a busy test worker can spend the whole DOM timeout on routing.
  await router.load()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
}

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  account.id = 1
  sessionStorage.clear()
  get.mockReset()
})

it('keeps Q&A selected when recovering from a page that no longer exists', async () => {
  get.mockResolvedValue({ data: { data: [], items: [], meta: { total_pages: 2 } } })
  await visit('/open?view=questions&page=9')
  expect(await screen.findByText('回到第一页', {}, { timeout: 5000 })).toHaveAttribute('href', '/open?view=questions')
  expect(await screen.findByText('还没有可上榜的讨论。')).toBeInTheDocument()
})

it('only accepts declared work types in the Rubbish filter', async () => {
  await visit('/rubbish?kind=constructor')
  expect(await screen.findByText('all')).toBeInTheDocument()
})

it.each(['advances', 'perspectives', 'rubbish'])('starts at page one for a stale %s topic link', async (section) => {
  await visit(`/${section}?topic=bias&page=missing`)
  expect(await screen.findByText('page 1')).toBeInTheDocument()
})

it('handles a numeric keyword in an inquiry deep link', async () => {
  get.mockResolvedValue({ data: { items: [], total: 0, counts: {} } })
  await visit('/inquiry?q=2026')
  expect(await screen.findByText('“2026”的结果')).toBeInTheDocument()
})

it('drops invalid Open pages before querying the API', async () => {
  get.mockResolvedValue({ data: { data: [], items: [] } })
  await visit('/open?page=-8')
  expect(await screen.findByText('还没有讨论。')).toBeInTheDocument()
  expect(get).toHaveBeenCalledWith('/forum/topics', expect.objectContaining({ params: expect.objectContaining({ sort: 'latest', page: 1 }) }))
})

it('retains the stream without pagination metadata and a valid weekly ranking when the fallback fails', async () => {
  get.mockImplementation(async (path, { params }) => {
    if (path === '/explore/hot') return { data: { items: [{ topic_id: 1, title: '仍有热帖', rank: 1, view_count: 5, reply_count: 2 }] } }
    if (params.sort === 'hot') throw new Error('unavailable')
    return { data: { data: [{ id: 2, title: '还在讨论', body: '正文', reply_count: 0, created_at: '2026-01-01' }] } }
  })
  await visit('/open?page=2')
  expect(await screen.findByText('还在讨论')).toBeInTheDocument()
  expect(screen.getByText('上一页')).toHaveAttribute('href', '/open')
  expect(await screen.findByText('仍有热帖')).toBeInTheDocument()
})

it('restores the source and standing of a concern only for the author who saved it', async () => {
  const first = await visit('/inquiry/new')
  fireEvent.click(await screen.findByRole('radio', { name: /已经有人报道/ }))
  fireEvent.click(screen.getByRole('radio', { name: /正在调查/ }))
  fireEvent.change(screen.getByLabelText(/最早由谁报道/), { target: { value: '示例期刊' } })
  first.unmount()
  account.id = 2
  const second = await visit('/inquiry/new')
  expect(await screen.findByRole('radio', { name: /我自己发现的/ })).toBeChecked()
  expect(screen.queryByDisplayValue('示例期刊')).not.toBeInTheDocument()
  second.unmount()
  account.id = 1
  await visit('/inquiry/new')
  expect(await screen.findByRole('radio', { name: /已经有人报道/ })).toBeChecked()
  expect(screen.getByRole('radio', { name: /正在调查/ })).toBeChecked()
  expect(screen.getByLabelText(/最早由谁报道/)).toHaveValue('示例期刊')
})
