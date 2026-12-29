import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { SampleNote } from './sample-note'

vi.mock('@/lib/i18n', () => ({ useLang: () => 'zh' }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
afterEach(cleanup)

it('keeps local work on cancel and reports a failed reset', () => {
  const reset = vi.fn(() => false)
  render(<SampleNote zh="本机预览" en="Preview" onReset={reset} />)
  const trigger = () => fireEvent.click(screen.getByRole('button', { name: '恢复示例' }))
  trigger()
  fireEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(reset).not.toHaveBeenCalled()
  trigger()
  fireEvent.click(screen.getByRole('button', { name: '确认恢复' }))
  expect(reset).toHaveBeenCalledTimes(1)
  expect(toast.error).toHaveBeenCalledOnce()
})
