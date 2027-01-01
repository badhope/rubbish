import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ProgressMeter } from '../progress-meter'

describe('ProgressMeter', () => {
  it('暴露 progressbar 语义并把越界值夹紧', () => {
    render(<ProgressMeter value={140} label="共读进度" />)
    const bar = screen.getByRole('progressbar', { name: '共读进度' })
    expect(bar).toHaveAttribute('aria-valuenow', '100')
    expect(bar).toHaveAttribute('aria-valuetext', '100%')
    expect(screen.getByText('100%')).toBeInTheDocument()
  })

  it('showValue 关闭时只保留可视化轨道，读屏文案仍可用', () => {
    const { container } = render(
      <ProgressMeter
        value={37.6}
        label="热门页面会话占比"
        valueText="12 个会话"
        showValue={false}
        height="sm"
      />,
    )
    const bar = screen.getByRole('progressbar', { name: '热门页面会话占比' })
    expect(bar).toHaveAttribute('aria-valuenow', '38')
    expect(bar).toHaveAttribute('aria-valuetext', '12 个会话')
    expect(screen.queryByText('热门页面会话占比')).not.toBeInTheDocument()
    expect(container.querySelector('.progress-meter-track-sm')).not.toBeNull()
    const fill = container.querySelector('.progress-meter-fill') as HTMLElement
    expect(fill.style.width).toBe('37.6%')
  })
})
