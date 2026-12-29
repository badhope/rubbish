import { useEffect, useRef, useState } from 'react'
import { useRouterState } from '@tanstack/react-router'

function isBusyElement(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false
  if (element.closest('[role="dialog"]')) return true
  if (element.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)
}

/**
 * SPA 换页时，浏览器不会像整页加载那样把焦点和标题重新读一遍。
 * 这里在路径真正变化后把焦点放回主内容，并让读屏播报新页面的 h1
 * （没有 h1 时退回 document.title）。只处理 pathname：筛选、翻页、
 * 打开弹层这些 search 变化不该抢走用户手里的焦点。
 * 例外是栏目里的话题（/advances?topic=…）：它有自己的标题，对读者就是另一页。
 *
 * 等新页面画完（resolvedLocation）再读标题。地址一变就读，读到的还是上一页的 h1。
 */
export function RouteFocus() {
  const pathname = useRouterState({
    select: (state) => {
      const location = state.resolvedLocation ?? state.location
      const { topic } = location.search as { topic?: unknown }
      return typeof topic === 'string' ? `${location.pathname}?topic=${topic}` : location.pathname
    },
  })
  const previousPath = useRef(pathname)
  const [announcement, setAnnouncement] = useState('')

  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    const main = document.getElementById('main-content')
    if (!main) return
    if (isBusyElement(document.activeElement)) return

    main.focus({ preventScroll: true })
    // 让标题类页面先完成自己的 usePageMeta 更新，再统一播报一次。
    // 先清空，保证连续两个页面标题相同时读屏仍会收到一次更新。
    setAnnouncement('')
    const timer = window.setTimeout(() => {
      const heading = main.querySelector('h1')
      setAnnouncement((heading?.innerText ?? heading?.textContent ?? '').replace(/\s+/g, ' ').trim() || document.title)
    }, 80)
    return () => window.clearTimeout(timer)
  }, [pathname])

  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announcement}
    </div>
  )
}
