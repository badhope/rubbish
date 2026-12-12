import { useEffect, useState, type ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'

const PROGRESS_DELAY_MS = 120

/**
 * 路由切换的“正在路上”细线。
 *
 * 不在 pending 的第一帧就画：TanStack 的 pendingMs 已经是 120ms，
 * 再叠一层 120ms 延迟，快速路由完全不会闪一条进度线；
 * 只有真的开始等数据或等懒加载 chunk 时才出现。
 * 原生 View Transition 负责页面旧/新快照的交叉淡出，这里只补一个
 * 全局、不会改变文档流的进度提示。
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pending = useRouterState({ select: (state) => state.status === 'pending' })
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!pending) {
      setVisible(false)
      return
    }
    const timer = window.setTimeout(() => setVisible(true), PROGRESS_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [pending])

  return (
    <>
      {visible ? (
        <div
          className="route-progress-track pointer-events-none fixed inset-x-0 top-0 z-[80] h-0.5 overflow-hidden"
          aria-hidden
        >
          <div className="route-progress h-full w-1/3 bg-[var(--pad)]" />
        </div>
      ) : null}
      {children}
    </>
  )
}
