import { useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { prefersReducedMotion } from '@/lib/motion'

interface Props {
  page: number
  totalPages: number
  onPageChange: (page: number) => void
}

/** 手机端滚动发生在 main 里，不是 window；找到真正滚动的那一层。 */
function findScrollParent(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement
  while (parent) {
    const overflow = getComputedStyle(parent).overflowY
    if (/(auto|scroll)/.test(overflow) && parent.scrollHeight > parent.clientHeight) return parent
    parent = parent.parentElement
  }
  return null
}

export function Pagination({ page, totalPages, onPageChange }: Props) {
  const nav = useRef<HTMLElement>(null)

  function go(next: number) {
    onPageChange(next)
    const element = nav.current
    // 弹窗里的分页不能把背后的页面滚走。
    if (!element || element.closest('[role="dialog"]')) return
    const scroller = findScrollParent(element)
    const current = scroller ? scroller.scrollTop : window.scrollY
    // 短页面、已经在顶部时没有回顶的必要。
    if (current <= 120) return
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
    window.requestAnimationFrame(() => {
      if (scroller) scroller.scrollTo({ top: 0, behavior })
      else if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0, behavior })
    })
  }

  if (totalPages <= 1) return null
  return (
    <nav ref={nav} aria-label="分页" className="flex items-center justify-center gap-2 py-4">
      <Button
        variant="outline"
        size="sm"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
      >
        <ChevronLeft className="h-4 w-4" />
        上一页
      </Button>
      <span className="text-sm text-muted-foreground" aria-live="polite">
        {`第 ${page} / ${totalPages} 页`}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= totalPages}
        onClick={() => go(page + 1)}
      >
        下一页
        <ChevronRight className="h-4 w-4" />
      </Button>
    </nav>
  )
}
