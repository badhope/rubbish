import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Activity, BookOpen, Check, Clipboard, FileText, Loader2, PlugZap } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useLang } from '@/lib/i18n'
import { MCP_PRESETS, buildMcpConfig, type McpPresetId } from '@/lib/mcp-config'

/**
 * MCP 与 CLI 共用同一枚个人 Token。这里不替用户创建 Token：
 * 明文只出现一次，必须在设置页当场复制；工具库负责把配置写清楚，
 * 并在用户粘进 Token 后当场验一次连通性，避免"配了但没通"。
 */
function CodeBlock({
  id,
  label,
  code,
  copied,
  en,
  onCopy,
}: {
  id: string
  label: string
  code: string
  copied: string | null
  en: boolean
  onCopy: (key: string, text: string) => void
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-black/[0.08] bg-[#0d2f26]">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-emerald-200/70">
          {label}
        </span>
        <button
          type="button"
          onClick={() => onCopy(id, code)}
          className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-[11px] text-emerald-100/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          {copied === id ? (
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Clipboard className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {copied === id ? (en ? 'Copied' : '已复制') : en ? 'Copy' : '复制'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[11.5px] leading-5 text-emerald-50/90">
        <code>{code}</code>
      </pre>
    </div>
  )
}

type ProbeState = 'idle' | 'running' | 'ok' | 'error'

export function McpAccessCard({ compact = false }: { compact?: boolean }) {
  const en = useLang() === 'en'
  const [copied, setCopied] = useState<string | null>(null)
  const [preset, setPreset] = useState<McpPresetId>('cherry')
  const [probeToken, setProbeToken] = useState('')
  const [probeState, setProbeState] = useState<ProbeState>('idle')
  const [probeMessage, setProbeMessage] = useState('')
  const origin =
    typeof window === 'undefined' ? 'https://rubbish.argjiemi.cn' : window.location.origin
  const endpoint = `${origin}/api/mcp`
  const samplePrompt = en
    ? 'Using the Rubbish MCP, search for papers about “导师”, read the first abstract, and export its citation in GB/T 7714.'
    : '用 Rubbish MCP 检索站内关于“导师”的论文，读第一篇的摘要，并用 GB/T 7714 导出引用。'

  const activePreset = MCP_PRESETS.find((item) => item.id === preset) ?? MCP_PRESETS[0]
  const presetConfig = buildMcpConfig(activePreset.id, endpoint)
  const stdioConfig = JSON.stringify(
    {
      mcpServers: {
        rubbish: {
          command: 'python3',
          args: ['/absolute/path/rubbish-mcp.py'],
          env: {
            RUBBISH_API_TOKEN: 'rbk_...',
            RUBBISH_BASE_URL: origin,
          },
        },
      },
    },
    null,
    2,
  )

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1600)
      toast.success(en ? 'Copied' : '已复制')
    } catch {
      toast.error(en ? 'Could not copy; select it manually.' : '复制失败，请手动选中。')
    }
  }

  const probe = async () => {
    const token = probeToken.trim()
    if (!token) {
      setProbeState('error')
      setProbeMessage(en ? 'Paste a token first.' : '先粘一枚 Token。')
      return
    }
    setProbeState('running')
    setProbeMessage('')
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 12000)
    const call = async (method: string, params?: unknown) => {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: controller.signal,
      })
      if (response.status === 401) {
        throw new Error(en ? 'Token rejected (401). Create a new one.' : 'Token 被拒绝（401），重新建一枚。')
      }
      if (response.status === 403) {
        throw new Error(en ? 'Missing scope (403).' : '缺少作用域（403）。')
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as { result?: unknown; error?: { message?: string } }
      if (data.error) throw new Error(data.error.message || 'JSON-RPC error')
      return data.result as Record<string, unknown> | undefined
    }
    try {
      const init = await call('initialize', {
        protocolVersion: '2024-11-05',
        clientInfo: { name: 'rubbish-toolbox', version: '1.0' },
      })
      const tools = await call('tools/list')
      const server = (init?.serverInfo ?? {}) as { version?: string }
      const list = (tools?.tools ?? []) as unknown[]
      // 只列工具不等于能调用。这里真跑一次只读工具，把“连上了”变成“调得动”。
      const invoked = await call('tools/call', {
        name: 'search_papers',
        arguments: { page_size: 1 },
      })
      if (invoked?.isError) {
        const detail = Array.isArray(invoked.content)
          ? String((invoked.content[0] as { text?: string } | undefined)?.text || '')
          : ''
        throw new Error(
          en
            ? `Connected, but search_papers failed: ${detail.slice(0, 120)}`
            : `已连通，但 search_papers 调用失败：${detail.slice(0, 120)}`,
        )
      }
      let total = 0
      try {
        const text = Array.isArray(invoked?.content)
          ? String((invoked.content[0] as { text?: string } | undefined)?.text || '')
          : ''
        total = Number((JSON.parse(text) as { meta?: { total?: number } }).meta?.total ?? 0)
      } catch {
        total = 0
      }
      setProbeState('ok')
      setProbeMessage(
        en
          ? `Connected and called · server ${server.version ?? 'unknown'} · ${list.length} tools · search returned ${total} papers`
          : `已连通并真实调用 · server ${server.version ?? '未知'} · 这枚 Token 可用 ${list.length} 个工具 · 检索返回 ${total} 篇`,
      )
    } catch (error) {
      setProbeState('error')
      setProbeMessage(
        error instanceof DOMException && error.name === 'AbortError'
          ? en
            ? 'Timed out after 12s.'
            : '12 秒内没有响应，检查网络后重试。'
          : error instanceof Error
            ? error.message
            : en
              ? 'Check failed.'
              : '检测失败。',
      )
    } finally {
      window.clearTimeout(timer)
    }
  }

  return (
    <section className="sheet" aria-labelledby="mcp-access-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium">
            <PlugZap className="h-4 w-4 text-emerald-800" aria-hidden="true" />
            <span id="mcp-access-title">{en ? 'Connect an AI client' : '接一个 AI 客户端'}</span>
          </p>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
            {en
              ? 'One personal token serves both the CLI and MCP. The assistant can search papers, read public full text, export citations, draft a submission, check the wallet and join forum threads. Writes still stop at confirmation and the site rules.'
              : '和 CLI 共用同一枚个人 Token。接上后可以检索站内论文、读公开正文、导出引用、起草投稿、查积分、参与论坛；所有写操作仍要确认，规则与角色校验不被绕过。'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline" className="min-h-9">
            <Link to="/clients" search={{ tab: 'mcp' }}>
              <BookOpen aria-hidden="true" />
              {en ? 'All tools' : '全部工具'}
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="min-h-9">
            <Link to="/me" search={{ tab: 'settings', section: 'ai' }}>
              {en ? 'Create a token' : '创建 Token'}
            </Link>
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {[
          {
            title: en ? 'Find' : '找',
            body: en ? 'Papers and forum threads, with filters that match the site.' : '论文与论坛一起搜，筛选口径与站内一致。',
          },
          {
            title: en ? 'Read & cite' : '读与引',
            body: en ? 'Metadata, public full text, related work, BibTeX / RIS / GB/T 7714 / APA.' : '题录、公开正文、相关研究，BibTeX / RIS / GB/T 7714 / APA。',
          },
          {
            title: en ? 'Write' : '写',
            body: en ? 'Preflight, submit, revise, review; paid revision checks the wallet first.' : '预检、投稿、修回、审稿；已发表修订先看积分。',
          },
        ].map((item) => (
          <div key={item.title} className="rounded-lg border border-emerald-900/10 bg-emerald-900/[0.02] p-3">
            <p className="text-xs font-medium text-emerald-950">{item.title}</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{item.body}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed px-3 py-2 text-[11.5px] text-muted-foreground">
        <span className="font-medium text-foreground/80">{en ? 'Endpoint' : '远程地址'}</span>
        <code className="break-all text-emerald-900">{endpoint}</code>
        <span className="opacity-60">{en ? 'JSON-RPC 2.0 · no SSE' : 'JSON-RPC 2.0 · 暂不提供 SSE'}</span>
      </div>

      <div className={compact ? 'mt-3' : 'mt-4'}>
        <div role="tablist" aria-label={en ? 'Client presets' : '客户端预设'} className="flex flex-wrap gap-1">
          {MCP_PRESETS.map((item) => {
            const selected = item.id === activePreset.id
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`mcp-preset-${item.id}`}
                aria-controls={`mcp-panel-${item.id}`}
                aria-selected={selected}
                onClick={() => setPreset(item.id)}
                className={`min-h-8 rounded-full border px-3 text-[11.5px] transition-colors ${
                  selected
                    ? 'border-emerald-900/30 bg-emerald-900/[0.06] font-medium text-emerald-950'
                    : 'border-transparent text-muted-foreground hover:border-black/10 hover:text-foreground'
                }`}
              >
                {en ? item.labelEn : item.label}
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
          {en ? activePreset.hintEn : activePreset.hint}
        </p>
        <div className="mt-2" role="tabpanel" id={`mcp-panel-${activePreset.id}`} aria-labelledby={`mcp-preset-${activePreset.id}`}>
          <CodeBlock
            id={`preset-${activePreset.id}`}
            label={
              activePreset.language === 'bash'
                ? en
                  ? 'Run once'
                  : '执行一次'
                : en
                  ? `${activePreset.labelEn} config`
                  : `${activePreset.label} 配置`
            }
            code={presetConfig}
            copied={copied}
            en={en}
            onCopy={(key, text) => void copy(key, text)}
          />
        </div>
      </div>

      <details className="mt-3 rounded-lg border border-black/[0.07] px-3 py-2">
        <summary className="cursor-pointer text-xs font-medium text-foreground/80">
          {en ? 'Local stdio (download one file)' : '本地 stdio（只下一个文件）'}
        </summary>
        <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
          {en ? 'Download ' : '先下载 '}
          <a href="/assets/mcp/rubbish-mcp.py" download className="underline underline-offset-4">
            rubbish-mcp.py
          </a>
          {en
            ? ', put its absolute path into the config, then fill in the token. It proxies to the same remote endpoint, so no schema drift.'
            : '，把绝对路径填进配置，再填 Token。它只代理同一个远程端点，不会出现两套工具清单。'}
        </p>
        <div className="mt-2">
          <CodeBlock
            id="stdio"
            label={en ? 'stdio config' : 'stdio 配置'}
            code={stdioConfig}
            copied={copied}
            en={en}
            onCopy={(key, text) => void copy(key, text)}
          />
        </div>
      </details>

      <div className="mt-4 rounded-xl border border-black/[0.08] p-3">
        <p className="flex items-center gap-1.5 text-xs font-medium">
          <Activity className="h-3.5 w-3.5 text-emerald-800" aria-hidden="true" />
          {en ? 'Check this token' : '验一下这枚 Token'}
        </p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
          {en
            ? 'Paste a token to run initialize, tools/list and one real search_papers call from this browser. It is not stored or sent anywhere else.'
            : '粘一枚 Token，在这台浏览器里跑 initialize、tools/list，并真实调用一次 search_papers；不只看连没连上，也看调不调得动。不保存，也不发往别处。'}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">{en ? 'Personal token' : '个人 Token'}</span>
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={probeToken}
              onChange={(event) => {
                setProbeToken(event.target.value)
                if (probeState !== 'running') {
                  setProbeState('idle')
                  setProbeMessage('')
                }
              }}
              placeholder="rbk_..."
              className="font-mono text-xs"
            />
          </label>
          <Button type="button" size="sm" className="min-h-9" disabled={probeState === 'running'} onClick={() => void probe()}>
            {probeState === 'running' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {probeState === 'running' ? (en ? 'Checking…' : '检测中…') : en ? 'Check' : '检测'}
          </Button>
        </div>
        <p
          role={probeState === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`mt-2 text-[11.5px] ${
            probeState === 'ok'
              ? 'text-emerald-800'
              : probeState === 'error'
                ? 'text-destructive'
                : 'text-muted-foreground'
          }`}
        >
          {probeMessage ||
            (en
              ? 'A working token should come back with a server version, a tool count and a real search result.'
              : '通了会返回服务端版本、可用工具数，以及一次真实检索的结果数。')}
        </p>
      </div>

      <div className="mt-3 rounded-lg bg-emerald-50/60 px-3 py-3">
        <p className="text-xs font-medium">{en ? 'Try this first' : '先试这一句'}</p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-emerald-950/80">{samplePrompt}</p>
        <button
          type="button"
          onClick={() => void copy('sample-prompt', samplePrompt)}
          className="mt-2 inline-flex min-h-8 items-center gap-1 rounded-md border border-emerald-900/15 px-2 text-[11px] text-emerald-900 transition-colors hover:bg-emerald-900/5"
        >
          {copied === 'sample-prompt' ? (
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Clipboard className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {copied === 'sample-prompt' ? (en ? 'Copied' : '已复制') : en ? 'Copy prompt' : '复制提问'}
        </button>
      </div>

      <div className="mt-3 rounded-lg border border-dashed px-3 py-3">
        <p className="flex items-center gap-1.5 text-xs font-medium">
          <FileText className="h-3.5 w-3.5 text-emerald-800" aria-hidden="true" />
          {en ? 'Skill for your agent' : '给智能体的一份说明书'}
        </p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
          {en
            ? 'A SKILL.md with the six invariants, seven workflows and a doctor script. Works as plain instructions in any client; no vendor lock-in.'
            : '一份 SKILL.md：六条不变量、七条工作流、一个自检脚本。放哪个客户端都能读，不绑定某一家。'}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
          <a href="/assets/skills/rubbish-research.zip" download className="underline underline-offset-4">
            {en ? 'Download the skill (.zip)' : '下载 Skill（zip）'}
          </a>
          <a href="/assets/skills/rubbish-research/SKILL.md" className="underline underline-offset-4">
            {en ? 'Read SKILL.md' : '先读 SKILL.md'}
          </a>
        </div>
        <code className="mt-2 block break-all rounded-md bg-muted/40 px-2 py-1.5 font-mono text-[11px]">
          python3 scripts/doctor.py --token rbk_...
        </code>
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        {en
          ? 'Token scopes cannot exceed your real role. A missing scope returns 403; a stale editor decision returns 409 and asks you to reread.'
          : 'Token 作用域不能超过账号真实角色。缺权限会返回 403；编辑决定过期会返回 409，要求重新读一遍再决定。'}
      </p>
    </section>
  )
}