import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { WifiOff } from 'lucide-react'
import { toast } from 'sonner'
import { useLang } from '@/lib/i18n'
import { presenceClass, usePresence } from '@/hooks/use-presence'

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

function getSnapshot() {
  return navigator.onLine
}

/** The server render has no network state; assume online until hydration. */
function getServerSnapshot() {
  return true
}

/**
 * 弱网兜底：断网时给一条明确的、不挡操作的状态，恢复后自动把当前页面的
 * 查询重新拉一遍。它只做提醒和重取，不替用户清缓存，也不假装数据还在。
 */
export function NetworkStatus() {
  const lang = useLang()
  const en = lang === 'en'
  const online = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const queryClient = useQueryClient()
  const wasOffline = useRef(false)
  const { present, leaving } = usePresence(!online)

  useEffect(() => {
    if (!online) {
      wasOffline.current = true
      return
    }
    if (!wasOffline.current) return
    wasOffline.current = false
    toast.success(en ? 'Back online. Refreshing this page.' : '网络恢复了，正在刷新当前页面')
    void queryClient.invalidateQueries()
  }, [en, online, queryClient])

  if (!present) return null

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[45] flex justify-center px-4 sm:bottom-6 ${presenceClass(leaving)}`}
      data-testid="network-status"
    >
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl border border-amber-600/25 bg-background/95 px-3.5 py-2.5 text-xs leading-5 text-foreground shadow-lg backdrop-blur"
      >
        <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
        <span>
          {en
            ? 'You are offline. Some content may not load; this page will refresh when the connection returns.'
            : '当前网络不可用，部分内容可能加载不出来。网络恢复后会自动刷新。'}
        </span>
      </div>
    </div>
  )
}
