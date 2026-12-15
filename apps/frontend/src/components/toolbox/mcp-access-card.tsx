import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Check, Clipboard, PlugZap } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useLang } from '@/lib/i18n'

/**
 * MCP 与 CLI 共用同一枚个人 Token。这里不替用户创建 Token：
 * 明文只出现一次，必须在设置页当场复制；工具库只负责把配置写清楚。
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

export function McpAccessCard({ compact = false }: { compact?: boolean }) {
  const en = useLang() === 'en'
  const [copied, setCopied] = useState<string | null>(null)
  const origin =
    typeof window === 'undefined' ? 'https://rubbish.argjiemi.cn' : window.location.origin
  const endpoint = `${origin}/api/mcp`

  const remoteConfig = JSON.stringify(
    {
      mcpServers: {
        rubbish: {
          type: 'http',
          url: endpoint,
          headers: { Authorization: 'Bearer rbk_...' },
        },
      },
    },
    null,
    2,
  )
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
        <Button asChild size="sm" variant="outline" className="min-h-9">
          <Link to="/me" search={{ tab: 'settings', section: 'ai' }}>
            {en ? 'Create a token' : '创建 Token'}
          </Link>
        </Button>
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
        <CodeBlock
          id="remote"
          label={en ? 'Remote HTTP' : '远程 HTTP 配置'}
          code={remoteConfig}
          copied={copied}
          en={en}
          onCopy={(key, text) => void copy(key, text)}
        />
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
      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        {en
          ? 'Token scopes cannot exceed your real role. A missing scope returns 403; a stale editor decision returns 409 and asks you to reread.'
          : 'Token 作用域不能超过账号真实角色。缺权限会返回 403；编辑决定过期会返回 409，要求重新读一遍再决定。'}
      </p>
    </section>
  )
}