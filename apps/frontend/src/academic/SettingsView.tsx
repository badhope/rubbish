import { useEffect, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  Brain,
  Check,
  FileText,
  Loader2,
  MonitorSmartphone,
  Moon,
  RefreshCw,
  Server,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useTheme, type Theme } from '@/components/theme-provider'
import { PalettePicker } from '@/components/palette-picker'
import { useAuthStore } from '@/lib/auth'
import {
  addMemory,
  deleteAttachment,
  deleteMemory,
  errorMessage,
  fetchAgentHealth,
  fetchAttachments,
  fetchMemory,
  fetchSettings,
  probeModels,
  saveSettings,
  suggestMemories,
  type AgentAttachment,
  type AgentMemory,
  type AgentSettings,
} from './agentApi'

const THEME_OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: '亮色', icon: Sun },
  { value: 'dark', label: '暗色', icon: Moon },
  { value: 'system', label: '跟随系统', icon: MonitorSmartphone },
]

function ToggleRow({
  title,
  note,
  checked,
  onChange,
}: {
  title: string
  note: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="ac-toggle-row">
      <div className="ac-toggle-copy">
        <strong>{title}</strong>
        <span>{note}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        className={checked ? 'ac-switch is-on' : 'ac-switch'}
        onClick={() => onChange(!checked)}
      >
        <span aria-hidden="true" />
      </button>
    </div>
  )
}

function SettingsCard({
  id,
  kicker,
  title,
  note,
  icon,
  aside,
  children,
}: {
  id: string
  kicker: string
  title: string
  note?: string
  icon: ReactNode
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} className="academic-card ac-settings-card">
      <header className="ac-settings-card-head">
        <span className="ac-settings-card-icon" aria-hidden="true">
          {icon}
        </span>
        <div className="ac-settings-card-title">
          <span className="academic-kicker">{kicker}</span>
          <h3>{title}</h3>
          {note && <p>{note}</p>}
        </div>
        {aside && <div className="ac-settings-card-aside">{aside}</div>}
      </header>
      {children}
    </section>
  )
}

export function AssistantSettingsView() {
  const { theme, setTheme } = useTheme()
  const user = useAuthStore((s) => s.user)
  const [loading, setLoading] = useState(true)
  const [savingInfra, setSavingInfra] = useState(false)
  const [savingTools, setSavingTools] = useState(false)
  const [savingMemory, setSavingMemory] = useState(false)
  const [settings, setSettings] = useState<AgentSettings>({})
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [models, setModels] = useState<string[]>([])
  const [probing, setProbing] = useState(false)
  const [modelReady, setModelReady] = useState(false)
  const [healthUnknown, setHealthUnknown] = useState(false)
  const [healthModel, setHealthModel] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [knowledgeEnabled, setKnowledgeEnabled] = useState(true)
  const [reflectEnabled, setReflectEnabled] = useState(true)
  const [toolTurns, setToolTurns] = useState('10')
  const [contextTokens, setContextTokens] = useState('16000')
  const [customPrompt, setCustomPrompt] = useState('')
  const [memories, setMemories] = useState<AgentMemory[]>([])
  const [memoryDraft, setMemoryDraft] = useState('')
  const [memorySuggestions, setMemorySuggestions] = useState<string[]>([])
  const [suggesting, setSuggesting] = useState(false)
  const [files, setFiles] = useState<AgentAttachment[]>([])
  const [busyId, setBusyId] = useState<number | null>(null)

  const applySettings = (data: AgentSettings) => {
    setSettings(data)
    setEnabled(data.ai_enabled !== 'off')
    setKnowledgeEnabled(data.knowledge_enabled !== 'off')
    setReflectEnabled(data.agent_reflect !== 'off')
    setToolTurns(data.agent_tool_turns ?? '10')
    setContextTokens(data.agent_context_tokens ?? '16000')
    setCustomPrompt(data.custom_system_prompt ?? '')
  }

  const refreshHealth = async () => {
    try {
      const health = await fetchAgentHealth()
      setModelReady(Boolean(health.llm_configured))
      setHealthUnknown(false)
      setHealthModel(health.model || '')
    } catch {
      setHealthUnknown(true)
    }
  }

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [settingsData, memoryData, fileData] = await Promise.allSettled([
          fetchSettings(),
          fetchMemory(),
          fetchAttachments(),
        ])
        if (cancelled) return
        if (settingsData.status === 'fulfilled') {
          const data = settingsData.value
          setSettings(data)
          setBaseUrl(data.ai_base_url ?? '')
          setModel(data.ai_model ?? '')
          setEnabled(data.ai_enabled !== 'off')
          setKnowledgeEnabled(data.knowledge_enabled !== 'off')
          setReflectEnabled(data.agent_reflect !== 'off')
          setToolTurns(data.agent_tool_turns ?? '10')
          setContextTokens(data.agent_context_tokens ?? '16000')
          setCustomPrompt(data.custom_system_prompt ?? '')
          setApiKey('')
          setModels([])
          setLoadError(null)
        } else {
          setLoadError(errorMessage(settingsData.reason, '模型与工具设置读取失败'))
        }
        if (memoryData.status === 'fulfilled') setMemories(memoryData.value)
        if (fileData.status === 'fulfilled') setFiles(fileData.value)
        await refreshHealth()
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const saveInfra = async () => {
    if (loadError) {
      toast.error('设置尚未成功读取，请先重试，避免用空值覆盖现有配置')
      return
    }
    setSavingInfra(true)
    try {
      const updates: Record<string, string> = {
        ai_base_url: baseUrl.trim(),
        ai_model: model.trim(),
        ai_enabled: enabled ? 'on' : 'off',
      }
      if (apiKey.trim() && apiKey.trim() !== '********') updates.ai_api_key = apiKey.trim()
      const saved = await saveSettings(updates)
      setSettings(saved)
      setApiKey('')
      await refreshHealth()
      toast.success('模型配置已保存，下一轮对话生效')
    } catch (err) {
      toast.error(errorMessage(err, '保存失败，请检查配置'))
    } finally {
      setSavingInfra(false)
    }
  }

  const probeAvailableModels = async () => {
    if (!baseUrl.trim()) {
      toast.message('先填写模型端点 Base URL')
      return
    }
    setProbing(true)
    try {
      const result = await probeModels(baseUrl, apiKey)
      if (!result.ok) {
        toast.error(result.error || '没有拉到模型列表，请检查端点与 API Key')
        return
      }
      setModels(result.models)
      toast.success(`已获取 ${result.models.length} 个模型，可在模型名称输入框中选择`)
    } catch (err) {
      toast.error(errorMessage(err, '拉取模型列表失败，请检查端点与 API Key'))
    } finally {
      setProbing(false)
    }
  }

  const fillPreset = (base: string, presetModel: string) => {
    setBaseUrl(base)
    if (!model.trim()) setModel(presetModel)
    setModels([])
  }

  const saveTools = async () => {
    if (loadError) {
      toast.error('设置尚未成功读取，请先重试，避免用默认值覆盖现有配置')
      return
    }
    setSavingTools(true)
    try {
      const saved = await saveSettings({
        knowledge_enabled: knowledgeEnabled ? 'on' : 'off',
        agent_reflect: reflectEnabled ? 'on' : 'off',
        agent_tool_turns: toolTurns.trim() || '10',
        agent_context_tokens: contextTokens.trim() || '16000',
        custom_system_prompt: customPrompt,
      })
      setSettings(saved)
      applySettings(saved)
      toast.success('基础工具设置已保存')
    } catch (err) {
      toast.error(errorMessage(err, '保存失败，请检查数值范围'))
    } finally {
      setSavingTools(false)
    }
  }

  const submitMemory = async () => {
    const content = memoryDraft.trim()
    if (!content) return
    setSavingMemory(true)
    try {
      await addMemory(content)
      setMemoryDraft('')
      setMemories(await fetchMemory())
      toast.success('已记住')
    } catch (err) {
      toast.error(errorMessage(err, '保存失败'))
    } finally {
      setSavingMemory(false)
    }
  }

  const rememberSuggestion = async (content: string) => {
    const text = content.trim()
    if (!text || savingMemory) return
    setSavingMemory(true)
    try {
      await addMemory(text)
      setMemories(await fetchMemory())
      setMemorySuggestions((prev) => prev.filter((item) => item !== text))
      toast.success('已记住')
    } catch (err) {
      toast.error(errorMessage(err, '保存失败'))
    } finally {
      setSavingMemory(false)
    }
  }

  const suggestMemoryItems = async () => {
    if (suggesting) return
    setSuggesting(true)
    try {
      const result = await suggestMemories()
      if (!result.ok) {
        toast.error(result.error || '暂时没有可归纳的记忆')
        return
      }
      setMemorySuggestions(result.suggestions)
      if (result.suggestions.length === 0) toast.message('没有归纳出新的长期记忆')
    } catch (err) {
      toast.error(errorMessage(err, '归纳失败，请稍后再试'))
    } finally {
      setSuggesting(false)
    }
  }

  const removeMemoryItem = async (item: AgentMemory) => {
    setBusyId(item.id)
    try {
      await deleteMemory(item.id)
      setMemories((prev) => prev.filter((m) => m.id !== item.id))
    } catch (err) {
      toast.error(errorMessage(err, '删除失败'))
    } finally {
      setBusyId(null)
    }
  }

  const removeFile = async (file: AgentAttachment) => {
    setBusyId(file.id)
    try {
      await deleteAttachment(file.id)
      setFiles((prev) => prev.filter((item) => item.id !== file.id))
      toast.success('资料已删除')
    } catch (err) {
      toast.error(errorMessage(err, '删除失败'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="ac-settings-page">
      <header className="ac-settings-intro">
        <div>
          <span className="academic-kicker">助手设置</span>
          <h2>把模型、工具和资料收在一处</h2>
          <p>
            这里只影响你自己的学术助手账号。模型密钥加密保存、不会回显；记忆与上传资料也只属于你。
          </p>
        </div>
        <span className={modelReady && !healthUnknown ? 'ac-status-pill is-ready' : 'ac-status-pill is-warn'}>
          {modelReady && !healthUnknown ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />}
          {healthUnknown
            ? '模型状态暂时读不到'
            : modelReady
              ? `模型已接入${healthModel ? ` · ${healthModel}` : ''}`
              : '模型尚未接入'}
        </span>
      </header>

      {loadError ? (
        <div className="ac-settings-loading" role="alert">
          <AlertCircle className="h-4 w-4" aria-hidden="true" /> {loadError}
          <Button type="button" size="sm" variant="outline" onClick={() => window.location.reload()}>
            重试
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="ac-settings-loading">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> 正在读取设置…
        </div>
      ) : (
        <div className="ac-settings-stack">
          <SettingsCard
            id="ac-settings-infrastructure"
            kicker="基础设施"
            title="模型接入"
            note="兼容 OpenAI Chat Completions 的国内端点；密钥只保存在你的账号空间里。"
            icon={<Server className="h-4 w-4" />}
            aside={
              <span className={modelReady ? 'ac-status-pill is-ready' : 'ac-status-pill is-warn'}>
                {modelReady ? '运行中' : '待配置'}
              </span>
            }
          >
            <div className="ac-settings-pane">
              <div className="ac-provider-presets">
                <span>快速填入</span>
                <button
                  type="button"
                  onClick={() => fillPreset('https://api.deepseek.com/v1', 'deepseek-chat')}
                >
                  DeepSeek
                </button>
                <button
                  type="button"
                  onClick={() =>
                    fillPreset('https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus')
                  }
                >
                  通义千问
                </button>
              </div>
              <label className="ac-field">
                <span>模型端点 Base URL</span>
                <input
                  value={baseUrl}
                  aria-label="模型端点 Base URL"
                  placeholder="例如 https://api.deepseek.com/v1"
                  onChange={(event) => {
                    setBaseUrl(event.target.value)
                    setModels([])
                  }}
                  autoComplete="off"
                />
                <small>留空则使用站点默认地址。</small>
              </label>
              <div className="ac-field">
                <span>模型名称</span>
                <div className="ac-model-row">
                  <input
                    value={model}
                    aria-label="模型名称"
                    placeholder="例如 deepseek-chat"
                    list="ac-model-options"
                    onChange={(event) => setModel(event.target.value)}
                    autoComplete="off"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void probeAvailableModels()}
                    disabled={probing || !baseUrl.trim()}
                  >
                    {probing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    拉取模型
                  </Button>
                </div>
                <datalist id="ac-model-options">
                  {models.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <small>
                  {models.length > 0
                    ? `已获取 ${models.length} 个可用模型，点开输入框即可选择，也可手动填写。`
                    : '可手动填写，或点“拉取模型”从你的端点获取列表。'}
                </small>
              </div>
              <label className="ac-field">
                <span>API Key</span>
                <input
                  type="password"
                  aria-label="API Key"
                  value={apiKey}
                  placeholder={settings.ai_api_key ? '已配置（留空保持不变）' : '填入你的模型 API Key'}
                  onChange={(event) => setApiKey(event.target.value)}
                  autoComplete="new-password"
                />
                <small>密钥仅用于本账号的模型请求，不会公开展示。</small>
              </label>
              <ToggleRow
                title="启用 AI 回答"
                note="关闭后助手仍可查看你的书桌资料，但不会调用模型。"
                checked={enabled}
                onChange={setEnabled}
              />
              <div className="ac-settings-actions">
                <Button type="button" onClick={() => void saveInfra()} disabled={savingInfra}>
                  {savingInfra && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  保存模型配置
                </Button>
              </div>
            </div>
          </SettingsCard>

          <SettingsCard
            id="ac-settings-tools"
            kicker="基础工具"
            title="检索、思考与回答方式"
            note="控制助手如何查资料、调用工具以及记住你的长期规则。"
            icon={<Wrench className="h-4 w-4" />}
          >
            <div className="ac-settings-pane">
              <div className="ac-settings-toggle-list">
                <ToggleRow
                  title="检索我的学术资料"
                  note="回答前会先看你账号里的项目、日志、待办、文献与站内知识库。"
                  checked={knowledgeEnabled}
                  onChange={setKnowledgeEnabled}
                />
                <ToggleRow
                  title="回答前复核"
                  note="让助手在给出最终回答前多做一轮检查，减少遗漏和错引。"
                  checked={reflectEnabled}
                  onChange={setReflectEnabled}
                />
              </div>
              <div className="ac-settings-grid">
                <label className="ac-field">
                  <span>单轮工具调用上限</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={toolTurns}
                    aria-label="单轮工具调用上限"
                    onChange={(event) => setToolTurns(event.target.value)}
                  />
                  <small>1–30，数值越大越能连续查资料，但响应会更慢。</small>
                </label>
                <label className="ac-field">
                  <span>上下文长度（tokens）</span>
                  <input
                    type="number"
                    min={2000}
                    max={128000}
                    step={1000}
                    value={contextTokens}
                    aria-label="上下文长度 tokens"
                    onChange={(event) => setContextTokens(event.target.value)}
                  />
                  <small>2000–128000，长文写作或大量文献检索时再调高。</small>
                </label>
              </div>
              <label className="ac-field">
                <span>自定义指令</span>
                <textarea
                  rows={4}
                  maxLength={4000}
                  value={customPrompt}
                  aria-label="自定义指令"
                  placeholder="例如：回答保持克制，优先给出可直接执行的研究步骤；引用文献时标注出处。"
                  onChange={(event) => setCustomPrompt(event.target.value)}
                />
                <small>会附加到所有对话中；留空则使用站点默认的学术助手规则。</small>
              </label>
              <div className="ac-settings-actions">
                <Button type="button" onClick={() => void saveTools()} disabled={savingTools}>
                  {savingTools && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  保存基础工具设置
                </Button>
              </div>
            </div>
          </SettingsCard>

          <div className="ac-settings-two-col">
            <SettingsCard
              id="ac-settings-memory"
              kicker="助手资源"
              title="长期记忆"
              note="助手会在之后的回答里参考这些稳定信息，也可以从最近对话里归纳。"
              icon={<Brain className="h-4 w-4" />}
              aside={<span className="ac-settings-count">{memories.length} 条</span>}
            >
              <div className="ac-settings-pane">
                <div className="ac-memory-add">
                  <input
                    value={memoryDraft}
                    maxLength={200}
                    placeholder="例如：我的论文题目是……，每周三晚上写论文"
                    aria-label="新增长期记忆"
                    onChange={(event) => setMemoryDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        void submitMemory()
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void submitMemory()}
                    disabled={savingMemory || !memoryDraft.trim()}
                  >
                    记住
                  </Button>
                </div>
                <div className="ac-memory-tools">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void suggestMemoryItems()}
                    disabled={suggesting || savingMemory}
                  >
                    {suggesting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    从最近对话归纳
                  </Button>
                  <span>只生成建议，点「记住」后才会保存。</span>
                </div>
                {memorySuggestions.length > 0 && (
                  <ul className="ac-memory-suggest-list" aria-label="长期记忆建议">
                    {memorySuggestions.map((text) => (
                      <li key={text}>
                        <span>{text}</span>
                        <button
                          type="button"
                          disabled={savingMemory}
                          onClick={() => void rememberSuggestion(text)}
                        >
                          记住
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {memories.length === 0 ? (
                  <div className="ac-pane-empty">
                    还没有长期记忆。把稳定的研究习惯或背景记下来，助手会记得更久。
                  </div>
                ) : (
                  <ul className="ac-memory-list">
                    {memories.map((item) => (
                      <li key={item.id}>
                        <span>{item.content}</span>
                        <button
                          type="button"
                          aria-label="删除这条记忆"
                          disabled={busyId === item.id}
                          onClick={() => void removeMemoryItem(item)}
                        >
                          {busyId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </SettingsCard>

            <SettingsCard
              id="ac-settings-files"
              kicker="助手资源"
              title="已上传资料"
              note="在对话输入框上传的文本、PDF 和图片会出现在这里，文本类资料会进入你的知识库。"
              icon={<FileText className="h-4 w-4" />}
              aside={<span className="ac-settings-count">{files.length} 份</span>}
            >
              <div className="ac-settings-pane">
                {files.length === 0 ? (
                  <div className="ac-pane-empty">
                    <Upload className="h-5 w-5" aria-hidden="true" />
                    还没有上传资料。
                    <Link to="/toolbox/academic" className="ac-inline-link">
                      去对话里添加
                    </Link>
                  </div>
                ) : (
                  <ul className="ac-files-list">
                    {files.map((file) => (
                      <li key={file.id}>
                        <span className="ac-file-ico" aria-hidden="true">
                          <FileText className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <strong>{file.filename}</strong>
                          <span>
                            {file.kind || 'text'}
                            {typeof file.size === 'number'
                              ? ` · ${Math.max(1, Math.round(file.size / 1024))} KB`
                              : ''}
                            {file.indexed
                              ? ' · 已入知识库'
                              : file.kind === 'image'
                                ? ' · 仅附件'
                                : ' · 未入知识库'}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={`删除 ${file.filename}`}
                          disabled={busyId === file.id}
                          onClick={() => void removeFile(file)}
                        >
                          {busyId === file.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </SettingsCard>
          </div>

          <SettingsCard
            id="ac-settings-appearance"
            kicker="平台与外观"
            title="显示模式与账号"
            note="切换明暗不会离开当前书桌，选择会保存在这台设备上。"
            icon={<MonitorSmartphone className="h-4 w-4" />}
          >
            <div className="ac-settings-pane">
              <div className="ac-theme-options" role="group" aria-label="显示模式">
                {THEME_OPTIONS.map((option) => {
                  const Icon = option.icon
                  const active = theme === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={active ? 'ac-theme-option is-active' : 'ac-theme-option'}
                      aria-pressed={active}
                      onClick={() => setTheme(option.value)}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>{option.label}</span>
                      {active && <Check className="ml-auto h-3.5 w-3.5" aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
              <div className="mt-4">
                <p className="mb-2 text-xs font-medium text-muted-foreground">配色方案</p>
                <PalettePicker />
              </div>
              <div className="ac-settings-account-row">
                <div>
                  <strong>{user?.display_name || user?.username || '当前账号'}</strong>
                  <span>模型密钥、记忆与上传资料只保存在这个账号下。</span>
                </div>
                <div className="ac-settings-account-links">
                  <Link
                    to="/me"
                    search={{ tab: 'settings', section: 'profile' }}
                    className="ac-inline-link"
                  >
                    账号资料
                  </Link>
                  <Link to="/" className="ac-inline-link">
                    返回 Rubbish 平台
                  </Link>
                </div>
              </div>
            </div>
          </SettingsCard>
        </div>
      )}
    </div>
  )
}
