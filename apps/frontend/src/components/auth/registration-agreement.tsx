import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import Markdown from 'react-markdown'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog'

interface Agreement {
  version: string
  markdown: string
}

export const agreementKey = ['registration-agreement'] as const

function AgreementReader({ confirm }: { confirm?: (version: string) => ReactNode }) {
  const article = useRef<HTMLElement>(null)
  const query = useQuery({
    queryKey: agreementKey,
    queryFn: async ({ signal }) => (await api.get<Agreement>('/privacy/registration-agreement', {
      signal, inlineTransientErrors: true,
    })).data,
    staleTime: Infinity,
    retry: false,
  })
  // /privacy#agreement opens at the second document. The text arrives after the page, so the browser cannot do it.
  const ready = Boolean(query.data?.markdown)
  useEffect(() => {
    if (ready && !confirm && window.location.hash === '#agreement') article.current?.querySelectorAll('h2')[1]?.scrollIntoView({ block: 'start' })
  }, [ready, confirm])

  if (query.isPending) return <p role="status">正在加载协议全文…</p>
  if (query.isError || !query.data?.markdown || !query.data.version) {
    return (
      <div className="space-y-3">
        <p role="alert">协议全文加载失败，请重试。</p>
        <Button type="button" variant="outline" onClick={() => void query.refetch()}>重新加载协议</Button>
        <a className="ml-3 text-sm underline" href="/api/privacy" target="_blank" rel="noreferrer">打开纯文字版</a>
      </div>
    )
  }

  function goToSection(index: number) {
    const heading = article.current?.querySelectorAll('h2')[index]
    heading?.focus()
    heading?.scrollIntoView({ block: 'start' })
  }
  return (
    <>
      <nav aria-label="协议目录" className="mb-5 flex flex-wrap gap-x-5 gap-y-2 border-b pb-4 text-sm text-primary">
        <button type="button" className="underline underline-offset-4" onClick={() => goToSection(0)}>隐私政策</button>
        <button type="button" className="underline underline-offset-4" onClick={() => goToSection(1)}>用户服务协议</button>
      </nav>
      <article ref={article} lang="zh-CN" data-i18n-skip="" className="space-y-3 break-words text-base leading-7
        [&_h2]:mt-8 [&_h2]:scroll-mt-24 [&_h2]:text-xl [&_h2]:font-semibold [&_h2:first-child]:mt-0
        [&_h3]:mt-7 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:mt-4 [&_h4]:font-semibold
        [&_ol]:list-decimal [&_ul]:list-disc [&_ol]:pl-7 [&_ul]:pl-7 [&_li]:my-1">
        <Markdown components={{ h2: ({ children }) => <h2 tabIndex={-1}>{children}</h2> }}>
          {query.data.markdown}
        </Markdown>
      </article>
      {confirm?.(query.data.version)}
    </>
  )
}

export { AgreementReader }

export function RegistrationConsent({ version, updated, onChange, invalid = false }: {
  version: string | null
  updated: boolean
  onChange: (value: string | null) => void
  invalid?: boolean
}) {
  const [open, setOpen] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  return (
    <div
      id="registration-consent"
      tabIndex={-1}
      data-invalid={invalid || undefined}
      className={`space-y-2 border-t pt-4 outline-none ${invalid ? 'rounded-md border border-destructive/40 bg-destructive/5 px-3 pb-3' : ''}`}
    >
      <p className={invalid ? 'text-sm text-destructive' : 'text-sm'} role={invalid ? 'alert' : 'status'}>
        {updated ? '协议已更新，请重新阅读并确认两份协议。'
          : invalid ? '还没同意两份协议。点下面的按钮，读到文末点「我已阅读并同意」，注册才会生效。'
          : version ? '已同意隐私政策和用户服务协议。'
          : '注册前必须完成：阅读两份协议，并在文末点「我已阅读并同意」。'}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button type="button" variant={invalid ? 'default' : 'outline'}>
              {version ? '重新阅读协议' : '阅读并同意两份协议（必填）'}
            </Button>
          </DialogTrigger>
          <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" onOpenAutoFocus={(event) => {
            event.preventDefault()
            title.current?.focus()
          }}>
            <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6 sm:pr-12">
              <DialogTitle ref={title} tabIndex={-1}>隐私政策及用户服务协议</DialogTitle>
              <DialogDescription>请阅读全文，在文末确认后返回注册。</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
              <AgreementReader confirm={(displayedVersion) => (
                <div className="mt-8 border-t pt-5">
                  <Button type="button" className="w-full sm:w-auto" onClick={() => {
                    onChange(displayedVersion)
                    setOpen(false)
                  }}>我已阅读并同意以上两份协议</Button>
                </div>
              )} />
            </div>
          </DialogContent>
        </Dialog>
        {version && <button type="button" className="text-sm underline underline-offset-4" onClick={() => onChange(null)}>撤销同意</button>}
      </div>
    </div>
  )
}
