import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ContributionRow } from '@/components/profile/contribution-row'

const counts = {
  asked: 6,
  wanted: 12,
  claimed: 3,
  supplemented: 4,
  written: 2,
}

describe('ContributionRow', () => {
  it('shows all five public contribution counters with readable labels', () => {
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

  it('renders nothing until the profile payload provides counts', () => {
    const { container } = render(<ContributionRow counts={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
