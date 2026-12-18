import { useEffect, useRef } from 'react'
import { useLocation } from '@tanstack/react-router'
import {
  isPrivatePath,
  trackProductEventOnce,
} from '@/lib/product-events'
import { recordRecentPage } from '@/lib/recent-pages'
import { resolveTrafficSource } from '@/lib/traffic-source'

/**
 * 第一方匿名访问统计：只上报路径、来源与入口分类，不采集 IP / UA / 用户 ID。
 * 管理端、审稿台、个人中心等私密路径不上报。
 */
export function PageViewTracker() {
  const location = useLocation()
  const lastPathRef = useRef<string | null>(null)

  useEffect(() => {
    const currentPath = `${location.pathname}${location.searchStr || ''}`
    const previousPath = lastPathRef.current
    lastPathRef.current = currentPath
    const path = location.pathname
    // 只记功能页，给「全部功能」页的「最近打开」用；不涉及任何上报。
    recordRecentPage(path)
    if (isPrivatePath(path)) return
    const key = `pv:${path}`
    let firstVisit = true
    try {
      firstVisit = !sessionStorage.getItem(key)
      if (firstVisit) sessionStorage.setItem(key, '1')
    } catch {
      // 禁用存储/隐私模式：按首次访问照常统计，不因读取标记抛错。
    }
    if (!firstVisit) return

    const referrer = document.referrer || null
    const source = resolveTrafficSource(previousPath, referrer)
    const body = JSON.stringify({ path, referrer, source })
    // keepalive 让页面切换/关闭时也能把最后一个事件发出去。
    void fetch('/api/telemetry/pageview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {
      // 统计失败不能影响阅读；下次进入同一路径仍会重试。
      try {
        sessionStorage.removeItem(key)
      } catch {
        // 存储不可用时不影响页面。
      }
    })

    // 漏斗的第一步与阅读步；同一会话同一作品只记一次。
    trackProductEventOnce('visit', 'session', { path })
    const match = path.match(/^\/catalog\/(\d+)(?:\/)?$/)
    if (match) {
      const resourceId = Number(match[1])
      trackProductEventOnce('read_work', `work:${resourceId}`, {
        path,
        resourceId,
      })
    }
  }, [location.pathname, location.searchStr])

  return null
}
