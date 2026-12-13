import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NetworkStatus } from '@/components/common/network-status'

const mocks = vi.hoisted(() => ({ toastSuccess: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: mocks.toastSuccess } }))

let online = true
Object.defineProperty(window.navigator, 'onLine', {
  configurable: true,
  get: () => online,
})

afterEach(() => {
  online = true
  mocks.toastSuccess.mockClear()
})

describe('NetworkStatus', () => {
  it('shows an offline notice and refetches when the connection returns', async () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    render(
      <QueryClientProvider client={queryClient}>
        <NetworkStatus />
      </QueryClientProvider>,
    )
    expect(screen.queryByTestId('network-status')).not.toBeInTheDocument()

    online = false
    act(() => window.dispatchEvent(new Event('offline')))
    expect(screen.getByTestId('network-status')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/离线|offline/i)

    online = true
    act(() => window.dispatchEvent(new Event('online')))
    await waitFor(() => expect(screen.queryByTestId('network-status')).not.toBeInTheDocument())
    expect(invalidate).toHaveBeenCalled()
    expect(mocks.toastSuccess).toHaveBeenCalled()
  })
})
