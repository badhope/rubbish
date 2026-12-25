import type { ReactNode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, ...rest }: { children: ReactNode; to?: string; params?: Record<string, string>; [key: string]: unknown }) => {
    let path = String(to ?? '#')
    for (const [key, value] of Object.entries(params ?? {})) path = path.replace(`$${key}`, value)
    return <a href={path} {...rest}>{children}</a>
  },
}))

vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ isAuthenticated: true }) }))

const apiMock = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))
vi.mock('@/lib/api', () => ({ api: apiMock }))

import { DirectMessagesPanel } from '@/components/messages/direct-messages-panel'
import { parseInternalLink } from '@/lib/internal-link'
import { isProfileTab } from '@/lib/profile-tabs'

beforeEach(() => {
  apiMock.get.mockReset()
  apiMock.post.mockReset()
  Element.prototype.scrollIntoView = vi.fn()
})

describe('public profile tab validation', () => {
  it('accepts known profile tabs and ignores unknown values', () => {
    expect(isProfileTab('collections')).toBe(true)
    expect(isProfileTab('about')).toBe(true)
    expect(isProfileTab('settings')).toBe(false)
    expect(isProfileTab(undefined)).toBe(false)
  })
})

describe('internal link parsing', () => {
  it('keeps query and hash when a site link moves to router props', () => {
    expect(parseInternalLink('/explore?tab=authors#authors')).toEqual({
      to: '/explore',
      search: { tab: 'authors' },
      hash: 'authors',
    })
    expect(parseInternalLink('/catalog')).toEqual({ to: '/catalog' })
  })
})

describe('DirectMessagesPanel', () => {
  it('refreshes the thread list after opening a conversation marks it read', async () => {
    let threadsReads = 0
    apiMock.get.mockImplementation(async (url: string) => {
      if (url === '/dm/threads') {
        threadsReads += 1
        return {
          data: [
            {
              peer: { id: 2, username: 'alice', display_name: 'Alice' },
              last_body: '在吗',
              last_at: '2026-12-25T10:00:00+08:00',
              last_mine: false,
              unread: threadsReads === 1 ? 2 : 0,
            },
          ],
        }
      }
      if (url === '/dm/with/alice') {
        return {
          data: [
            {
              id: 1,
              body: '在吗',
              mine: false,
              read: true,
              created_at: '2026-12-25T10:00:00+08:00',
            },
          ],
        }
      }
      throw new Error(`unexpected GET ${url}`)
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <DirectMessagesPanel peer="alice" onPeerChange={vi.fn()} />
      </QueryClientProvider>,
    )

    await waitFor(() => expect(threadsReads).toBe(2))
    await waitFor(() => expect(screen.queryByText('2')).not.toBeInTheDocument())
  })
})
