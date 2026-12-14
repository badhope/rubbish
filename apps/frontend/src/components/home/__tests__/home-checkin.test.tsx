import { forwardRef, type ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HomeCheckin } from '@/components/home/home-checkin'

const mocks = vi.hoisted(() => ({
  wallet: {
    isError: false,
    data: {
      balance: 12,
      checked_in_today: false,
      streak: 2,
      total_checkins: 6,
      rules: [{ reason: 'checkin.daily', amount: 2 }],
    },
  },
  checkin: vi.fn(),
  show: vi.fn(),
}))

vi.mock('@tanstack/react-router', () => ({
  Link: forwardRef<HTMLAnchorElement, Record<string, unknown> & { children?: ReactNode }>(function Link(
    { to, search, children, ...rest },
    ref,
  ) {
    const query = new URLSearchParams((search as Record<string, string>) ?? {}).toString()
    return <a ref={ref} href={query ? `${String(to)}?${query}` : String(to)} {...(rest as object)}>{children as ReactNode}</a>
  }),
}))

vi.mock('@/hooks/api/use-currency', () => ({
  useWallet: () => mocks.wallet,
  useCheckin: () => ({ mutateAsync: mocks.checkin, isPending: false }),
}))

vi.mock('@/components/growth/feedback', () => ({
  useInlineReward: () => ({ show: mocks.show, line: null }),
}))

vi.mock('@/lib/daily-home', () => ({
  dailyDateLabel: () => '12月15日',
  quoteForDay: () => ({ text: '松风吹解带，山月照弹琴。', author: '王维', source: '酬张少府' }),
}))

vi.mock('@/data/daily-quotes', () => ({ dailyQuotes: [] }))

describe('HomeCheckin', () => {
  beforeEach(() => {
    mocks.wallet.data.checked_in_today = false
    mocks.wallet.isError = false
    mocks.checkin.mockReset()
    mocks.show.mockReset()
  })

  it('checks in from the home page and opens the daily postcard', async () => {
    mocks.checkin.mockResolvedValue({ xp_awarded: 2 })
    render(<HomeCheckin />)

    fireEvent.click(screen.getByRole('button', { name: 'Check in' }))

    await waitFor(() => expect(mocks.checkin).toHaveBeenCalledTimes(1))
    expect(mocks.show).toHaveBeenCalledWith('checkin', 2, 'Checked in.', expect.any(HTMLButtonElement))
    expect(await screen.findByText('RUBBISH · TODAY')).toBeInTheDocument()
    expect(screen.getByText('松风吹解带，山月照弹琴。')).toBeInTheDocument()
    expect(screen.getByText('Day 2')).toBeInTheDocument()
  })

  it('lets an already checked-in reader reopen today’s postcard', async () => {
    mocks.wallet.data.checked_in_today = true
    render(<HomeCheckin />)

    fireEvent.click(screen.getByRole('button', { name: 'Checked in · postcard' }))

    expect(await screen.findByText('RUBBISH · TODAY')).toBeInTheDocument()
    expect(screen.getByText('6 check-ins')).toBeInTheDocument()
  })

  it('stays out of the way when the wallet cannot load', () => {
    mocks.wallet.isError = true
    const { container } = render(<HomeCheckin />)
    expect(container).toBeEmptyDOMElement()
  })
})
