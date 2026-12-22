import { beforeEach, describe, expect, it, vi } from 'vitest'

const { errorMock, warningMock } = vi.hoisted(() => ({
  errorMock: vi.fn(() => 'toast-id'),
  warningMock: vi.fn(() => 'toast-id'),
}))
vi.mock('sonner', () => ({
  toast: { error: errorMock, warning: warningMock },
}))

import { installProblemToasts, validationError } from '../notify'
import { subscribeProblems, type Problem } from '../problem'

describe('notify validationError', () => {
  beforeEach(() => {
    errorMock.mockClear()
    warningMock.mockClear()
  })

  it('表单校验只弹轻提示，不进入全站异常诊断卡', () => {
    installProblemToasts()
    const seen: Problem[] = []
    const unsubscribe = subscribeProblems((problem) => seen.push(problem))
    validationError('标题至少写 2 个字')
    expect(errorMock).toHaveBeenCalledWith('标题至少写 2 个字', undefined)
    expect(seen).toHaveLength(0)
    unsubscribe()
  })

  it('普通 error toast 仍会进入诊断卡', async () => {
    installProblemToasts()
    const seen: Problem[] = []
    const unsubscribe = subscribeProblems((problem) => seen.push(problem))
    const { toast } = await import('sonner')
    toast.error('接口真的失败了')
    expect(seen).toHaveLength(1)
    expect(seen[0].message).toBe('接口真的失败了')
    unsubscribe()
  })
})
