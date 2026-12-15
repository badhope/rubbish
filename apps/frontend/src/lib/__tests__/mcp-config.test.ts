import { describe, expect, it } from 'vitest'

import { MCP_PRESETS, buildMcpConfig } from '@/lib/mcp-config'

const endpoint = 'https://rubbish.argjiemi.cn/api/mcp'

describe('buildMcpConfig', () => {
  it('Cherry Studio 用 streamableHttp 并带认证头', () => {
    const parsed = JSON.parse(buildMcpConfig('cherry', endpoint, 'rbk_test'))
    expect(parsed.mcpServers.rubbish.type).toBe('streamableHttp')
    expect(parsed.mcpServers.rubbish.url).toBe(endpoint)
    expect(parsed.mcpServers.rubbish.headers.Authorization).toBe('Bearer rbk_test')
  })

  it('Cursor 不写 type，只给 url 与 headers', () => {
    const parsed = JSON.parse(buildMcpConfig('cursor', endpoint))
    expect(parsed.mcpServers.rubbish).toEqual({
      url: endpoint,
      headers: { Authorization: 'Bearer rbk_...' },
    })
  })

  it('通用 HTTP 用 type=http', () => {
    const parsed = JSON.parse(buildMcpConfig('generic', endpoint))
    expect(parsed.mcpServers.rubbish.type).toBe('http')
  })

  it('Claude Code 生成一条可执行命令', () => {
    const text = buildMcpConfig('claude-code', endpoint, 'rbk_test')
    expect(text).toContain('claude mcp add --transport http rubbish')
    expect(text).toContain(endpoint)
    expect(text).toContain('Authorization: Bearer rbk_test')
  })

  it('预设顺序把国内客户端放前面，且覆盖四种形态', () => {
    expect(MCP_PRESETS.map((item) => item.id)).toEqual(['cherry', 'cursor', 'claude-code', 'generic'])
    expect(new Set(MCP_PRESETS.map((item) => item.language))).toEqual(new Set(['json', 'bash']))
  })
})