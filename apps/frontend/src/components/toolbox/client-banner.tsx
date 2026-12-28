import { Link } from '@tanstack/react-router'
import { Download, ExternalLink, Monitor, PlugZap, Smartphone, Terminal } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useLang } from '@/lib/i18n'
import { toolboxClient } from '@/lib/toolbox-category'

interface ClientItem {
  slug: string
  name: string
  url: string
  summary: string
  caveat: string
  github_download_url?: string | null
}

export function ClientBanner({ item }: { item: ClientItem }) {
  const en = useLang() === 'en'
  const client = toolboxClient(item.slug)
  if (!client) return null
  const Icon = {
    Windows: Monitor,
    Android: Smartphone,
    CLI: Terminal,
    MCP: PlugZap,
  }[client.platform]
  const isMcp = client.platform === 'MCP'
  const titleId = item.slug + '-title'
  return (
    <section
      aria-labelledby={titleId}
      className="relative overflow-hidden rounded-2xl bg-[var(--s-night)] px-5 py-5 text-emerald-50 shadow-[0_16px_40px_-28px_rgba(6,42,32,0.9)]"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -right-12 -top-16 size-52 rounded-full bg-emerald-300/10 blur-2xl"
      />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch lg:justify-start">
        <div className="flex min-w-0 items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.16em] text-emerald-200/70">
              {en ? 'Official app' : '官方客户端'} · {client.platform}
            </p>
            <h2 id={titleId} className="mt-1 text-xl font-semibold leading-snug">
              <Link
                to="/toolbox/$slug"
                params={{ slug: item.slug }}
                className="underline-offset-4 hover:underline"
              >
                {item.name}
              </Link>
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-emerald-50/80">
              {item.summary}
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-emerald-200/55">{item.caveat}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end lg:justify-start">
          {isMcp ? (
            <Button asChild className="min-h-11 bg-white text-emerald-950 hover:bg-emerald-50">
              <Link to="/toolbox/$slug" params={{ slug: item.slug }}>
                <PlugZap aria-hidden="true" />
                {en ? 'Connection guide' : '看接入配置'}
              </Link>
            </Button>
          ) : (
            <>
              <Button asChild className="min-h-11 bg-white text-emerald-950 hover:bg-emerald-50">
                <a href={item.url} download>
                  <Download aria-hidden="true" />
                  {en ? 'Download' : '官网下载'} {client.format}
                </a>
              </Button>
              {item.github_download_url ? (
                <Button
                  asChild
                  variant="outline"
                  className="min-h-11 border-white/25 bg-transparent text-emerald-50 hover:bg-white/10 hover:text-white"
                >
                  <a href={item.github_download_url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink aria-hidden="true" />
                    {en ? 'GitHub mirror' : 'GitHub 备用下载'}
                  </a>
                </Button>
              ) : null}
            </>
          )}
          <Link
            to="/toolbox/$slug"
            params={{ slug: item.slug }}
            className="inline-flex min-h-11 items-center px-1 text-xs text-emerald-200/75 underline underline-offset-4 hover:text-white"
          >
            {en ? 'Install notes' : '安装说明'}
          </Link>
        </div>
      </div>
    </section>
  )
}
