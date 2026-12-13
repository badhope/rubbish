import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { GamificationProfile } from '@/lib/types'
import { GrowthLog, GrowthNotice } from '../feedback'
import { useXpBubble, XpBubbleProvider } from '../xp-bubble'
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
  vi.useRealTimers()
  localStorage.removeItem('rubbish.growth.quiet')
  localStorage.removeItem('rubbish.growth.seen.41')
  localStorage.removeItem('rubbish.growth.seen.42')
})

function Trigger({ xp }: { xp?: number }) {
  const show = useXpBubble()
  return <button onClick={event => show('comment', xp, { anchor: event.currentTarget })}>回应</button>
}

describe('Quiet growth feedback', () => {
  it('only shows actual positive XP, never an estimate or a capped reward', () => {
    for (const xp of [0, undefined, -2, 2.5, Number.NaN]) {
      const view = render(<XpBubbleProvider><Trigger xp={xp} /></XpBubbleProvider>)
      fireEvent.click(screen.getByText('回应'))
      expect(view.container.querySelector('.xp-bubble')).toBeNull()
      view.unmount()
    }
  })
  it('keeps focus on the action, merges receipts into one bubble and resets its timer', () => {
    vi.useFakeTimers()
    render(<XpBubbleProvider><Trigger xp={2} /></XpBubbleProvider>)
    const submit = screen.getByText('回应')
    submit.focus()
    fireEvent.click(submit)
    expect(submit).toHaveFocus()
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('+2 经验')
    act(() => vi.advanceTimersByTime(2600))
    fireEvent.click(submit)
    expect(status.querySelectorAll('.xp-bubble')).toHaveLength(1)
    expect(status).toHaveTextContent('+4 经验')
    expect(status).toHaveTextContent('谢谢你的回应')
    act(() => vi.advanceTimersByTime(3950))
    expect(status).toHaveTextContent('+4 经验')
    act(() => vi.advanceTimersByTime(50))
    expect(status).toBeEmptyDOMElement()
    fireEvent.click(submit)
    expect(status).toHaveTextContent('+2 经验')
  })
  it('dismisses a visible bubble when muted or switching accounts, without replay', () => {
    const content = (id: number) => <XpBubbleProvider accountId={id}>
      <Trigger xp={2} />
      <GrowthLog profile={profile(2, [], id)} />
    </XpBubbleProvider>
    const view = render(content(41))
    const submit = screen.getByText('回应')
    const toggle = screen.getByRole('checkbox')
    fireEvent.click(submit)
    expect(screen.getByText('+2')).toBeVisible()
    fireEvent.click(toggle)
    fireEvent.click(submit)
    fireEvent.click(toggle)
    expect(screen.queryByText('+2')).toBeNull()
    fireEvent.click(submit)
    expect(screen.getByText('+2')).toBeVisible()
    view.rerender(content(42))
    expect(screen.queryByText('+2')).toBeNull()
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
  })
  it('keeps the medal list intact when moving, and ignores invalid targets', () => {
    const keys = ['read.first','comment.first','submit.first']
    expect(moveMedal(keys, 0, 2)).toEqual(['comment.first','submit.first','read.first'])
    expect(moveMedal(keys, -1, 2)).toBe(keys)
    expect(keys[0]).toBe('read.first')
  })
})
