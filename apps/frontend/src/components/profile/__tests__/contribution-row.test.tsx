import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ContributionRow } from '@/components/profile/contribution-row'
import { setLang } from '@/lib/i18n'

const counts = {
  asked: 6,
  wanted: 12,
  claimed: 3,
  supplemented: 4,
  written: 2,
}

describe('ContributionRow', () => {
  afterEach(() => {
    cleanup()
    setLang('zh')
  })

  it('shows all five public contribution counters with readable labels', () => {
    setLang('zh')
    render(<ContributionRow counts={counts} />)
    const row = screen.getByTestId('contribution-row')
    expect(within(row).getByRole('heading', { name: '参与足迹' })).toBeInTheDocument()
    for (const label of ['问过', '同问', '认领', '补过', '写过']) {
      expect(within(row).getByText(label)).toBeInTheDocument()
    }
    // CountUp 的读屏层始终给最终值，动画数字不进无障碍树。
    const readable = Array.from(row.querySelectorAll('.sr-only')).map((el) => el.textContent)
    expect(readable).toEqual(['6', '12', '3', '4', '2'])
  })

  it('speaks English in English mode, with short column labels', () => {
    setLang('en')
    render(<ContributionRow counts={counts} />)
    const row = screen.getByTestId('contribution-row')
    expect(row).toHaveAttribute('aria-label', 'Community participation')
    expect(within(row).getByRole('heading', { name: 'Participation' })).toBeInTheDocument()
    expect(within(row).getByText('Public content only')).toBeInTheDocument()
    for (const label of ['Asked', 'Me too', 'Claimed', 'Added', 'Wrote']) {
      expect(within(row).getByText(label)).toBeInTheDocument()
    }
    expect(row.textContent).not.toMatch(/[\u4e00-\u9fff]/)
  })

  it('renders nothing until the profile payload provides counts', () => {
    const { container } = render(<ContributionRow counts={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
