export type McpPresetId = 'generic' | 'cherry' | 'cursor' | 'claude-code'

export interface McpPreset {
  id: McpPresetId
  label: string
  labelEn: string
  hint: string
  hintEn: string
  language: 'json' | 'bash'
}

export const MCP_PRESETS: McpPreset[] = [
  {
    id: 'cherry',
    label: 'Cherry Studio',
    labelEn: 'Cherry Studio',
    hint: '设置 → MCP 服务器 → 从 JSON 导入，粘贴后启用。',
    hintEn: 'Settings → MCP servers → Import from JSON, paste, then enable.',
    language: 'json',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    labelEn: 'Cursor',
    hint: '写进 ~/.cursor/mcp.json，或项目里的 .cursor/mcp.json，然后重启。',
    hintEn: 'Put it in ~/.cursor/mcp.json or .cursor/mcp.json in the project, then restart.',
    language: 'json',
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    labelEn: 'Claude Code',
    hint: '在终端执行一次；加 --scope user 可对所有项目生效。',
    hintEn: 'Run once in a terminal; add --scope user to apply it to every project.',
    language: 'bash',
  },
  {
    id: 'generic',
    label: '通用 HTTP',
    labelEn: 'Generic HTTP',
    hint: '任何支持 Streamable HTTP 的客户端都能用这三个字段。',
    hintEn: 'Any Streamable HTTP client can use these three fields.',
    language: 'json',
  },
]

/**
 * 各客户端的配置形状并不一样：Cherry Studio 认 `streamableHttp`，
 * Cursor 只认 `url` + `headers`，Claude Code 则是一条命令。
 * 这里按客户端生成对应文本，避免把一份 JSON 复制到所有地方。
 */
export function buildMcpConfig(preset: McpPresetId, endpoint: string, token = 'rbk_...'): string {
  const authorization = `Bearer ${token}`
  if (preset === 'claude-code') {
    return `claude mcp add --transport http rubbish ${endpoint} \\\n  --header "Authorization: ${authorization}"`
  }
  const server: Record<string, unknown> = {}
  if (preset === 'cherry') server.type = 'streamableHttp'
  if (preset === 'generic') server.type = 'http'
  server.url = endpoint
  server.headers = { Authorization: authorization }
  return JSON.stringify({ mcpServers: { rubbish: server } }, null, 2)
}