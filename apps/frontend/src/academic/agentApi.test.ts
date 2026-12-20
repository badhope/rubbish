import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  request: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  API_BASE_URL: 'http://localhost/api',
  api: { post: mocks.post, request: mocks.request },
}))

vi.mock('@/lib/auth', () => ({
  useAuthStore: { getState: () => ({ token: 'rubbish-token' }) },
}))

import { probeModels, resetAgentTokenCache, suggestMemories } from './agentApi'

describe('academic agent API normalization', () => {
  beforeEach(() => {
    mocks.post.mockReset()
    mocks.request.mockReset()
    resetAgentTokenCache()
    mocks.post.mockResolvedValue({ data: { token: 'academic-token' } })
  })

  it('flattens model probe objects into unique option names', async () => {
    mocks.request.mockResolvedValue({
      data: {
        ok: true,
        count: 3,
        models: [
          { id: 'deepseek-chat', owned_by: 'deepseek' },
          { id: 'qwen-plus', owned_by: 'aliyun' },
          { id: 'deepseek-chat', owned_by: 'duplicate' },
          { id: '  ' },
        ],
      },
    })
    const result = await probeModels(' http://127.0.0.1:18999/v1 ', ' sk-key ')
    expect(result.ok).toBe(true)
    expect(result.models).toEqual(['deepseek-chat', 'qwen-plus'])
    expect(mocks.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        url: '/academic-agent/api/models/probe',
        data: { base_url: 'http://127.0.0.1:18999/v1', api_key: 'sk-key' },
      }),
    )
  })

  it('normalizes memory suggestions and preserves API errors', async () => {
    mocks.request.mockResolvedValueOnce({
      data: { ok: true, suggestions: [' 用户每周三写论文 ', '', '用户偏好 APA 引用'] },
    })
    await expect(suggestMemories()).resolves.toEqual({
      ok: true,
      suggestions: ['用户每周三写论文', '用户偏好 APA 引用'],
      error: undefined,
    })

    mocks.request.mockResolvedValueOnce({
      data: { ok: false, error: '还没有足够的对话记录，先聊几句再来', suggestions: [] },
    })
    await expect(suggestMemories()).resolves.toEqual({
      ok: false,
      suggestions: [],
      error: '还没有足够的对话记录，先聊几句再来',
    })
  })
})