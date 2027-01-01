import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ProgressRing } from '../progress-ring'

describe('ProgressRing', () => {
  it('展示夹紧后的百分比与可读名称', () => {
    render(<ProgressRing value={140} label="平均共读进度" caption="2 篇共读" />)
    const ring = screen.getByRole('img', { name: '平均共读进度 100%' })
    expect(ring).toBeInTheDocument()
    expect(screen.getByText('100')).toBeInTheDocument()
    expect(screen.getByText('2 篇共读')).toBeInTheDocument()
  })

  it('负数按 0% 处理', () => {
    render(<ProgressRing value={-12} label="平均共读进度" />)
    expect(screen.getByRole('img', { name: '平均共读进度 0%' })).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
  })
})
