import type { TutorSettings } from '../../data/records'

/**
 * 本地模型的默认入口。
 *
 * 只写 127.0.0.1，不写 localhost：部分系统把 localhost 解析到 IPv6，
 * 而 Ollama / llama.cpp 往往只监听 IPv4，用户会得到一个莫名其妙的网络错误。
 */
export const DEFAULT_TUTOR_ENDPOINT = 'http://127.0.0.1:11434/v1/chat/completions'
export const DEFAULT_TUTOR_MODEL = 'qwen2.5:3b'

/** 常见国内模型服务与本机 Ollama；只填 OpenAI 兼容的 /chat/completions 地址。 */
export interface AiProviderPreset {
  id: string
  label: string
  endpoint: string
  model: string
  hint: string
  local?: boolean
}

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/v1/chat/completions',
    model: 'deepseek-chat',
    hint: '在 DeepSeek 开放平台创建 API Key',
  },
  {
    id: 'dashscope',
    label: '通义千问（兼容模式）',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-plus',
    hint: '阿里云百炼 / DashScope API Key',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4-flash',
    hint: '智谱开放平台 API Key',
  },
  {
    id: 'moonshot',
    label: 'Kimi（Moonshot）',
    endpoint: 'https://api.moonshot.cn/v1/chat/completions',
    model: 'moonshot-v1-8k',
    hint: 'Moonshot 开放平台 API Key',
  },
  {
    id: 'siliconflow',
    label: '硅基流动',
    endpoint: 'https://api.siliconflow.cn/v1/chat/completions',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    hint: '硅基流动 API Key',
  },
  {
    id: 'ollama',
    label: 'Ollama 本机',
    endpoint: DEFAULT_TUTOR_ENDPOINT,
    model: DEFAULT_TUTOR_MODEL,
    hint: '无需 API Key，确保本机 Ollama 已启动',
    local: true,
  },
  {
    id: 'custom',
    label: '自定义接口',
    endpoint: '',
    model: '',
    hint: '任何 OpenAI 兼容的 /chat/completions 接口',
  },
] as const

export function getAiProviderPreset(id: string | undefined | null): AiProviderPreset | undefined {
  return AI_PROVIDER_PRESETS.find((preset) => preset.id === id)
}

/** 识别端点属于哪个预设；识别不了就归为自定义。 */
export function detectAiProviderId(endpoint: string | undefined | null): string {
  const raw = (endpoint ?? '').trim().replace(/\/+$/, '')
  if (!raw) return 'ollama'
  const matched = AI_PROVIDER_PRESETS.find(
    (preset) => preset.id !== 'custom' && preset.endpoint.replace(/\/+$/, '') === raw,
  )
  return matched?.id ?? 'custom'
}

/**
 * 用户常常只粘贴服务根地址或 /v1；这里补成 /chat/completions，减少 404。
 * 已经是完整端点的不改；无法解析的原样返回，交给 validateTutorEndpoint 报错。
 */
export function normalizeChatEndpoint(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return value
  }
  const path = url.pathname.replace(/\/+$/, '')
  if (path.endsWith('/chat/completions')) return url.toString()
  if (/\/v\d+$/.test(path)) {
    url.pathname = `${path}/chat/completions`
    return url.toString()
  }
  if (!path) {
    url.pathname = '/v1/chat/completions'
    return url.toString()
  }
  url.pathname = `${path}/chat/completions`
  return url.toString()
}

export const DEFAULT_TUTOR_SETTINGS: TutorSettings = {
  enabled: false,
  configured: false,
  provider: 'ollama',
  endpoint: DEFAULT_TUTOR_ENDPOINT,
  model: DEFAULT_TUTOR_MODEL,
  apiKey: '',
}

/** 旧备份没有 tutor 字段；这里统一补齐，不改动其他设置。 */
export function normalizeTutorSettings(
  settings: Partial<TutorSettings> | null | undefined,
): TutorSettings {
  return {
    ...DEFAULT_TUTOR_SETTINGS,
    ...(settings ?? {}),
    endpoint: (settings?.endpoint ?? '').trim() || DEFAULT_TUTOR_ENDPOINT,
    model: (settings?.model ?? '').trim() || DEFAULT_TUTOR_MODEL,
    provider: (settings?.provider ?? '').trim() || 'ollama',
    apiKey: (settings?.apiKey ?? '').trim(),
    configured: Boolean(settings?.configured),
  }
}
