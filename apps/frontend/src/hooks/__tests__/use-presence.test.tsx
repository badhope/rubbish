import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { presenceClass, usePresence } from '../use-presence'

function Probe({ value }: { value: string | null }) {
  const { present, leaving } = usePresence(value, 40)
  return present ? <p className={presenceClass(leaving)}>{present}</p> : <span>empty</span>
}

describe('usePresence', () => {
  it('keeps the last value mounted for its exit, then unmounts it', async () => {
    const { rerender } = render(<Probe value="提示" />)
    expect(screen.getByText('提示')).toHaveClass('presence-enter')

    rerender(<Probe value={null} />)
    expect(screen.getByText('提示')).toHaveClass('presence-exit')
    await waitFor(() => expect(screen.getByText('empty')).toBeInTheDocument())
  })

  it('cancels the exit when the value returns', async () => {
    const { rerender } = render(<Probe value="提示" />)
    rerender(<Probe value={null} />)
    rerender(<Probe value="又回来了" />)
    expect(screen.getByText('又回来了')).toHaveClass('presence-enter')
    expect(screen.queryByText('empty')).not.toBeInTheDocument()
  })
})
