import { useEffect } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { resolveRouteMeta } from '@/lib/route-meta'
import { useLang } from '@/lib/i18n'
import { siteName } from '@/sec6/name'

function applyMeta(meta: { title: string; description: string }) {
  document.title = meta.title
  let tag = document.head.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (!tag) {
    tag = document.createElement('meta')
    tag.name = 'description'
    document.head.appendChild(tag)
  }
  tag.content = meta.description
}

function cleanHeading(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * 站内 SPA 换页时同步 document.title 与描述。
 * 静态路由用与后端一致的文案；动态详情页（作品、帖子、书籍等）等页面自己
 * 渲染出 h1 后，用 h1 作为标题，至少不会残留上一页的标题。
 */
export function RouteMetaSync() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const lang = useLang()

  useEffect(() => {
    const resolved = resolveRouteMeta(pathname)
    const meta = resolved && lang === 'en' && resolved.titleEn
      ? { title: resolved.titleEn, description: resolved.descriptionEn ?? resolved.description }
      : resolved
    if (meta) {
      applyMeta(meta)
      return
    }

    // 独立打印页等自己维护标题，不覆盖。
    if (pathname.startsWith('/ops-print')) return
    // 刷题专项是 basename=/practice 的子应用，由 PracticeShell 按子页维护标题。
    if (pathname.startsWith('/practice/')) return

    let cancelled = false
    let lastTitle = ''
    const syncFromHeading = () => {
      if (cancelled) return
      const heading = cleanHeading(document.querySelector('#main-content h1')?.textContent)
      if (!heading) return
      const nextTitle = `${heading} — ${siteName(lang === 'en')}`
      if (nextTitle === lastTitle && document.title === nextTitle) return
      lastTitle = nextTitle
      document.title = nextTitle
    }

    syncFromHeading()
    const main = document.getElementById('main-content')
    if (!main) return
    const observer = new MutationObserver(syncFromHeading)
    observer.observe(main, { childList: true, subtree: true, characterData: true })
    // 动态页数据加载通常几秒内完成；超时后断开，避免长期监听整页 DOM。
    const timer = window.setTimeout(() => observer.disconnect(), 8000)
    return () => {
      cancelled = true
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [lang, pathname])

  return null
}
