import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Check, Minus, Smartphone, TerminalSquare, Globe, Bot } from 'lucide-react'

import { api } from '@/lib/api'
import { usePageMeta } from '@/lib/page-meta'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/common/page-header'
import { useLang } from '@/lib/i18n'

interface ClientItem {
  id: number
  slug: string
  name: string
  url: string
  github_download_url?: string | null
  summary: string
}

export const Route = createFileRoute('/clients')({
  component: ClientsPage,
})

const META = {
  title: '下载与接入 — Rubbish',
  description:
    'Rubbish 的统一接入入口：Web、Windows 桌面版、Android 客户端、CLI、MCP，安装步骤、下载地址与能力边界都在这一页。',
} as const

type Cell = 'yes' | 'no' | 'partial'

const ROWS: { label: string; web: Cell; exe: Cell; apk: Cell; cli: Cell; mcp: Cell }[] = [
  { label: '注册 / 登录 / 账号', web: 'yes', exe: 'yes', apk: 'yes', cli: 'yes', mcp: 'yes' },
  { label: '检索与阅读作品', web: 'yes', exe: 'yes', apk: 'yes', cli: 'yes', mcp: 'yes' },
  { label: '投稿 / 改稿 / 审稿', web: 'yes', exe: 'yes', apk: 'yes', cli: 'yes', mcp: 'yes' },
  { label: '论坛发帖与回复', web: 'yes', exe: 'no', apk: 'yes', cli: 'yes', mcp: 'yes' },
  { label: '问答 / 想法', web: 'yes', exe: 'no', apk: 'no', cli: 'no', mcp: 'partial' },
  { label: '圆桌专题', web: 'yes', exe: 'no', apk: 'no', cli: 'no', mcp: 'yes' },
  { label: '关注 / 私信 / 通知', web: 'yes', exe: 'partial', apk: 'partial', cli: 'no', mcp: 'no' },
  { label: '编辑 / 管理后台', web: 'yes', exe: 'no', apk: 'yes', cli: 'no', mcp: 'partial' },
]

function Mark({ value, lang }: { value: Cell; lang: string }) {
  if (value === 'yes') return <Check className="mx-auto h-4 w-4 text-emerald-700" aria-label={lang === 'en' ? 'Supported' : '支持'} />
  if (value === 'partial')
    return <span className="text-[11px] text-amber-700">{lang === 'en' ? 'Part' : '部分'}</span>
  return <Minus className="mx-auto h-4 w-4 text-muted-foreground/50" aria-label={lang === 'en' ? 'Not available' : '未接入'} />
}

function ClientsPage() {
  usePageMeta(META)
  const lang = useLang()
  const en = lang === 'en'
  const { data } = useQuery<{ items: ClientItem[] }>({
    queryKey: ['toolbox', 'clients-page'],
    queryFn: async () => (await api.get('/toolbox')).data,
    staleTime: 120_000,
  })
  const clients = (data?.items ?? []).filter((item) => item.slug.startsWith('rubbish-'))
  const clientBySlug = (slug: string) => clients.find((item) => item.slug === slug)
  const { data: ledger } = useQuery<{ items: { channel: string; version: string; force_update?: boolean }[] }>({
    queryKey: ['clients', 'releases'],
    queryFn: async () => (await api.get('/clients/releases')).data,
    staleTime: 60_000,
  })

  return (
    <>
      <PageHeader
        title={en ? 'Download & connect' : '下载与接入'}
        description={en
          ? 'One account works across Web, Windows, Android, CLI and MCP. Pick the surface that fits how you work.'
          : '同一套账号，五个入口：网页、Windows 桌面版、Android 客户端、命令行与 MCP。按你的使用方式选一个，下载和配置都在这里。'}
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-8 sm:px-6">
      {ledger?.items?.length ? (
        <p className="-mt-4 flex flex-wrap gap-2 text-xs text-muted-foreground">
          {ledger.items.map((r) => (
            <span key={r.channel} className="rounded-full border px-2 py-0.5">
              {r.channel.toUpperCase()} {r.version}{r.force_update ? ' · 需升级' : ''}
            </span>
          ))}
        </p>
      ) : null}
      <section>
        <h2 className="mb-3 text-lg font-medium">五个入口</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border p-4">
            <Globe className="mb-2 h-4 w-4 text-primary" />
            <h3 className="text-sm font-medium">{en ? 'Web' : '网页版'}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {en ? 'Full experience: questions, thoughts, roundtables, DM and admin.' : '功能最全：问答、想法、圆桌、私信与管理后台都在这里。打开即用，无需安装。'}
            </p>
            <Button asChild size="sm" variant="outline" className="mt-3">
              <Link to="/qa">{en ? 'Open /qa' : '进入社区'} <ArrowRight className="h-3.5 w-3.5" /></Link>
            </Button>
          </div>

          <div className="rounded-xl border p-4">
            <Bot className="mb-2 h-4 w-4 text-primary" />
            <h3 className="text-sm font-medium">MCP</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {en ? '49 tools for search, reading, writing, forum, thoughts and roundtables. Remote /api/mcp plus stdio bridge.' : '49 个工具：检索、阅读、引用、投稿、论坛、想法、圆桌与审稿。支持远程 /api/mcp 与本地 stdio 桥接。需要个人 API Token。'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/mcp">{en ? 'MCP catalog' : 'MCP 工具目录'} <ArrowRight className="h-3.5 w-3.5" /></Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/me">{en ? 'Create token' : '创建 Token'}</Link>
              </Button>
            </div>
            <pre tabIndex={0} className="mt-3 overflow-x-auto rounded-lg bg-muted px-3 py-2 text-[11px] leading-relaxed"><code>{'claude mcp add --transport http rubbish \\\n  https://rubbish.argjiemi.cn/api/mcp \\\n  -H "Authorization: Bearer rbk_你的令牌"'}</code></pre>
          </div>

          <div className="rounded-xl border p-4">
            <TerminalSquare className="mb-2 h-4 w-4 text-primary" />
            <h3 className="text-sm font-medium">CLI</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {en ? 'rubbish-cli: preflight/submit papers, forum publishing, review queue and MCP tool calls from the terminal.' : 'rubbish-cli：终端里投稿预检与提交、论坛发帖、审稿任务，以及调用全部 MCP 工具。需要 Python 3.10+。'}
            </p>
            <pre tabIndex={0} className="mt-3 overflow-x-auto rounded-lg bg-muted px-3 py-2 text-[11px] leading-relaxed"><code>{'python Rubbish-CLI-0.1.0.pyz --help\n# 或在 tools/rubbish-cli 目录\npip install -e . && rubbish-cli --help'}</code></pre>
            {clientBySlug('rubbish-cli') ? (
              <Button asChild size="sm" variant="outline" className="mt-3">
                <a href={clientBySlug('rubbish-cli')!.url} download>{en ? 'Download CLI' : '下载 CLI'} {en ? '' : '(.pyz)'}</a>
              </Button>
            ) : null}
          </div>

          {(['rubbish-windows', 'rubbish-android'] as const).map((slug) => {
            const item = clientBySlug(slug)
            const isWin = slug === 'rubbish-windows'
            return (
              <div key={slug} className="rounded-xl border p-4">
                {isWin ? <TerminalSquare className="mb-2 h-4 w-4 text-primary" /> : <Smartphone className="mb-2 h-4 w-4 text-primary" />}
                <h3 className="text-sm font-medium">{item?.name ?? (isWin ? (en ? 'Windows desktop' : 'Windows 桌面版') : (en ? 'Android app' : 'Android 客户端'))}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {isWin
                    ? (en ? 'Windows 10/11 x64. Reading, cloud lists, submissions and review workbench. Install set.exe and sign in with your site account.' : 'Windows 10/11 x64。按 Ctrl+K 检索、云书单、投稿与改稿、审稿工作台。下载 set.exe，双击安装后用网站账号登录。')
                    : (en ? 'Android 8.0+. Library, forum, toolbox, submissions, review and editing. Install APK; allow unknown source for this one install.' : 'Android 8.0+。文库、论坛、工具库、投稿审稿、编辑与管理后台。下载 APK 安装；如提示未知来源，只允许这一次。')}
                </p>
                {item ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button asChild size="sm">
                      <a href={item.url} download>{en ? 'Download' : '下载'} {isWin ? 'set.exe' : 'APK'}</a>
                    </Button>
                    {item.github_download_url ? (
                      <Button asChild size="sm" variant="outline">
                        <a href={item.github_download_url} target="_blank" rel="noopener noreferrer">GitHub</a>
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <Button asChild size="sm" variant="outline" className="mt-3">
                    <Link to="/toolbox">{en ? 'Open toolbox' : '去工具库下载'}</Link>
                  </Button>
                )}
                {item ? <p className="mt-2 text-[11px] text-muted-foreground">{item.summary}</p> : null}
              </div>
            )
          })}

          <div className="rounded-xl border p-4">
            <TerminalSquare className="mb-2 h-4 w-4 text-primary" />
            <h3 className="text-sm font-medium">{en ? 'Skill / Agent setup' : 'Skill / 智能体接入'}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {en ? 'Remote MCP works without local install. Local stdio bridge: download rubbish-mcp.py and point your client at it.' : '不想装客户端：直接接远程 /api/mcp。需要本地 stdio 时下载 rubbish-mcp.py，把绝对路径填进客户端配置，Token 与权限在「我的 → AI 接入」管理。'}
            </p>
            <Button asChild size="sm" variant="outline" className="mt-3">
              <Link to="/mcp">{en ? 'Setup guide' : '查看接入步骤'}</Link>
            </Button>
          </div>
        </div>
      </section>

      <section>
        <h2 className="mb-1 text-lg font-medium">能力矩阵</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          {en ? 'What each surface actually supports today. Blank means not connected yet — not hidden.' : '按各端当前实际支持的接口列出，标「未接入」的就是还没接，不对外宣称功能齐全。'}
        </p>
        <div role="region" aria-label={en ? "Client capability matrix" : "各端能力矩阵"} tabIndex={0} className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">{en ? 'Capability' : '能力'}</th>
                <th className="px-3 py-2.5 font-medium">Web</th>
                <th className="px-3 py-2.5 font-medium">EXE</th>
                <th className="px-3 py-2.5 font-medium">APK</th>
                <th className="px-3 py-2.5 font-medium">CLI</th>
                <th className="px-3 py-2.5 font-medium">MCP</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {ROWS.map((row) => (
                <tr key={row.label}>
                  <td className="px-4 py-2.5 text-left text-xs sm:text-sm">{row.label}</td>
                  <td className="px-3 py-2.5 text-center"><Mark value={row.web} lang={lang} /></td>
                  <td className="px-3 py-2.5 text-center"><Mark value={row.exe} lang={lang} /></td>
                  <td className="px-3 py-2.5 text-center"><Mark value={row.apk} lang={lang} /></td>
                  <td className="px-3 py-2.5 text-center"><Mark value={row.cli} lang={lang} /></td>
                  <td className="px-3 py-2.5 text-center"><Mark value={row.mcp} lang={lang} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          {en ? 'MCP “Part” = question browsing and thought posting are covered; following and DM are not yet exposed as tools. CLI/EXE/APK “Part” = subset of notification or following features.' : '说明：MCP 的「部分」= 问答可检索、想法可发布，但关注、私信等尚未做成工具；CLI/EXE/APK 的「部分」= 只覆盖通知或关注相关能力的一部分。未标注为支持的入口，请以网页版为准。'}
        </p>
      </section>
    </div>
    </>
  )
}
