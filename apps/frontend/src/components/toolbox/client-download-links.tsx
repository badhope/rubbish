import { Download, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLang } from '@/lib/i18n'
import { toolboxClient } from '@/lib/toolbox-category'

interface Props {
  slug: string
  officialUrl: string
  githubUrl: string
  /** 列表卡片里只留一颗主按钮，GitHub 收成一行小字，别把第一行卡片撑高。 */
  compact?: boolean
}

export function ClientDownloadLinks({ slug, officialUrl, githubUrl, compact = false }: Props) {
  const en = useLang() === 'en'
  const client = toolboxClient(slug)
  if (!client || client.platform === 'MCP') return null
  const { format } = client
  if (compact) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button asChild size="sm" className="min-h-9 px-3">
          <a href={officialUrl} download>
            <Download aria-hidden="true" />
            {en ? 'Download' : '下载'} {format}
          </a>
        </Button>
        <a
          href={githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground underline underline-offset-4 hover:text-[color:var(--link)]"
        >
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
          {en ? 'GitHub' : 'GitHub 备用'}
        </a>
      </div>
    )
  }
  return (
    <>
      <Button asChild size="sm" className="min-h-11">
        <a href={officialUrl} download>
          <Download aria-hidden="true" />
          {en ? 'Download' : '官网下载'} {format}
        </a>
      </Button>
      <Button asChild size="sm" variant="outline" className="min-h-11">
        <a href={githubUrl} target="_blank" rel="noopener noreferrer">
          <ExternalLink aria-hidden="true" />
          {en ? 'GitHub mirror' : 'GitHub 备用下载'}
        </a>
      </Button>
    </>
  )
}
