import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { GamificationProfile } from '@/lib/types'
import { GrowthLog, GrowthNotice, rewardText } from '../feedback'
import { moveMedal } from '../showcase'

vi.mock('@/lib/i18n', () => ({ useLang: () => 'zh' }))
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <span>{children}</span> }))

function profile(level: number, keys: string[], user = 41) {
  return {
    user_id: user, level: { activity: { level } }, unlocked_count: keys.length,
    badges: keys.map(key => ({ key, name: '首次发声', unlocked: true })),
  } as GamificationProfile
}

afterEach(() => {
  cleanup()
  localStorage.removeItem('rubbish.growth.quiet')
  localStorage.removeItem('rubbish.growth.seen.41')
  localStorage.removeItem('rubbish.growth.seen.42')
})

describe('Quiet growth feedback', () => {
  it('never invents a reward for old servers, a capped comment or a retry', () => {
    expect(rewardText('comment', 2)).toMatch(/^\+2 经验/)
    for (const amount of [0, undefined, -2, Number.NaN]) {
      expect(rewardText('comment', amount)).not.toMatch(/\+/)
    }
    localStorage.setItem('rubbish.growth.quiet', '1')
    expect(rewardText('read', 2)).toBe('')
  })
  it('combines a new medal, level and frame without replay or cross-account notices', async () => {
    const initial = render(<GrowthNotice profile={profile(4, [])} />)
    expect(screen.queryByRole('status')).toBeNull()
    initial.rerender(<GrowthNotice profile={profile(5, ['comment.first'])} />)
    const notice = await screen.findByRole('status')
    expect(notice).toHaveTextContent('首次发声')
    expect(notice).toHaveTextContent('Lv.5')
    expect(notice).toHaveTextContent('头像框')
    initial.unmount()
    render(<GrowthNotice profile={profile(5, ['comment.first'])} />)
    render(<GrowthNotice profile={profile(6, ['comment.first'], 42)} />)
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('dismisses an existing celebration immediately and never queues awards while muted', async () => {
    const view = (p: GamificationProfile) => <><GrowthNotice profile={p} /><GrowthLog profile={p} /></>
    const page = render(view(profile(2, [])))
    page.rerender(view(profile(3, ['comment.first'])))
    expect(await screen.findByRole('status')).toBeInTheDocument()
    const toggle = screen.getByRole('checkbox', { name: '本机显示成长反馈' })
    fireEvent.click(toggle)
    expect(screen.queryByRole('status')).toBeNull()
    page.rerender(view(profile(4, ['comment.first', 'read.100'])))
    fireEvent.click(toggle)
    page.unmount()
    render(view(profile(4, ['comment.first', 'read.100'])))
    expect(screen.queryByRole('status')).toBeNull()
    expect(rewardText('read', 2)).toMatch(/^\+2 经验/)
  })
  it('keeps the medal list intact when moving, and ignores invalid targets', () => {
    const keys = ['read.first','comment.first','submit.first']
    expect(moveMedal(keys, 0, 2)).toEqual(['comment.first','submit.first','read.first'])
    expect(moveMedal(keys, -1, 2)).toBe(keys)
    expect(keys[0]).toBe('read.first')
  })
})
