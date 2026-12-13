import { afterEach, describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { ProblemDialogHost } from '../problem-dialog'
import { emitProblem } from '@/lib/problem'

const guests: HTMLElement[] = []

afterEach(() => {
  guests.splice(0).forEach((node) => node.remove())
})

describe('ProblemDialogHost', () => {
  it('另一个弹层打开时先排队，关闭后再展示诊断卡', async () => {
    const other = document.createElement('div')
    other.setAttribute('role', 'dialog')
    other.dataset.state = 'open'
    document.body.append(other)
    guests.push(other)

    render(<ProblemDialogHost />)
    act(() => emitProblem({ source: 'manual', message: '弹层里的请求失败了' }))

    await waitFor(() => expect(screen.queryByTestId('problem-dialog')).not.toBeInTheDocument())

    other.dataset.state = 'closed'
    await waitFor(() => expect(screen.getByTestId('problem-dialog')).toBeInTheDocument())
    expect(screen.getByText('弹层里的请求失败了')).toBeInTheDocument()
  })

  it('没有其它弹层时立即展示', async () => {
    render(<ProblemDialogHost />)
    act(() => emitProblem({ source: 'manual', message: '独立页面的请求失败了' }))
    await waitFor(() => expect(screen.getByTestId('problem-dialog')).toBeInTheDocument())
  })
})
