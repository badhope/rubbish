import type { CSSProperties } from 'react'
import { Loader2, RotateCcw } from 'lucide-react'
import { CoreSample, type CoreSampleKind } from '@/components/common/core-sample'
import { cn } from '@/lib/utils'

// 全屏骨架占位：三行扫光条，比一个转圈更能提示「内容即将出现」。
// 只在长列表/详情页使用；行内小加载仍用 Loading。
export function LoadingSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3 py-6', className)} role="status" aria-busy="true" aria-label="加载中">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="space-y-2 skeleton-row"
          style={{ '--skeleton-delay': `${i * 90}ms` } as CSSProperties}
        >
          <div className="skeleton-shimmer h-3.5 rounded" style={{ width: `${68 + ((i * 7) % 24)}%` }} />
          <div className="skeleton-shimmer h-3 rounded" style={{ width: `${44 + ((i * 11) % 30)}%` }} />
        </div>
      ))}
    </div>
  )
}

export function Loading({ className }: { className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 py-12 text-muted-foreground', className)}>
      <span className="loading-orb">
        <Loader2 className="h-4 w-4 animate-spin" />
      </span>
      <span className="text-sm">加载中…</span>
    </div>
  )
}

/** 行内/局部等待：三点渐次呼吸 + 文案，比纯文字「加载中…」更像是在等工作。 */
export function InlineLoading({
  label = '正在加载…',
  className,
}: {
  label?: string
  className?: string
}) {
  return (
    <div role="status" aria-live="polite" className={cn('inline-loading', className)}>
      <span className="inline-loading-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  )
}

export function ErrorState({
  message = '这一页没加载出来',
  onRetry,
}: {
  message?: string
  onRetry?: () => void
}) {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  return (
    <div role="alert" className="state-panel state-strata">
      <CoreSample kind={offline ? 'offline' : 'error'} />
      <div className="min-w-0">
        <p className="state-title text-base font-medium">{offline ? '现在没有网络' : message}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {offline ? '连上网络后再点重试。' : '可以重试，或者过一会儿再回来。'}
        </p>
        {onRetry && (
          <button type="button" onClick={onRetry} className="state-retry">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            重试
          </button>
        )}
      </div>
    </div>
  )
}

export function EmptyState({
  kind = 'empty',
  title = '这里还空着',
  description,
  action,
  compact = false,
}: {
  /** 'missing' when an address points at something that is gone, not at a list with nothing in it yet. */
  kind?: CoreSampleKind
  title?: string
  description?: string
  action?: React.ReactNode
  /** 卡片内嵌用：不套玻璃面板，避免出现“卡里再套一张卡”的双层阴影。 */
  compact?: boolean
}) {
  if (compact) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <CoreSample kind={kind} className="core-sample-sm" />
        <p className="text-sm font-medium">{title}</p>
        {description && (
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">{description}</p>
        )}
        {action ? <div className="mt-1 flex justify-center">{action}</div> : null}
      </div>
    )
  }
  return (
    <div className="state-panel state-strata">
      <CoreSample kind={kind} />
      <div className="min-w-0">
        {/* A missing address is a page of its own, so its title is the page's heading. */}
        {kind === 'missing' ? <h1 className="state-title text-base font-medium">{title}</h1> : <p className="state-title text-base font-medium">{title}</p>}
        {description && (
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
        )}
        {action ? <div className="mt-3 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  )
}
