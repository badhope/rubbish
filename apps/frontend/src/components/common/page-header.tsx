import type { ReactNode } from 'react'
import { Masthead, useNestedPage, useQuietNestedTitle } from '@/components/layout/masthead'

interface Props {
  title: string
  description?: string
  actions?: ReactNode
  /** A row above the title that leads to neighbouring pages. */
  back?: ReactNode
  /** Page tabs, drawn on the edge of the board. Only the first heading of a page has them. */
  tabs?: ReactNode
  /** Optional absolute-positioned 3D/illustration stage inside the masthead. */
  ornament?: ReactNode
  /** 页面内再分一层时用 2，避免同一页出现两个 h1。 */
  headingLevel?: 1 | 2
}

/**
 * 全站统一的页面标题。一级标题进入顶部的板面；页面内部（后台子页、工作台面板）
 * 再用时，自动降为分节标题，所以一个页面永远只有一块标题板。
 */
export function PageHeader({ title, description, actions, back, tabs, ornament, headingLevel = 1 }: Props) {
  const nested = useNestedPage()
  const quiet = useQuietNestedTitle()
  if (headingLevel === 1 && !nested) {
    return <Masthead title={title} note={description} actions={actions} back={back}>{tabs}{ornament}</Masthead>
  }
  // Studio pages: the board already says 编辑队列 / 互评与审阅, so the section keeps its tools and
  // its sentence, and its heading is for screen readers only (no second title, no second write button).
  if (quiet) {
    // Same words as the board's h1: say it once. Different words (互评工作台 under 互评与审阅): keep for screen readers.
    const heading = quiet === title ? null : <h2 className="sr-only">{title}</h2>
    if (!description && !actions) return heading
    return (
      <div className="page-tools mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        {heading}
        {description && <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>}
        {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
      </div>
    )
  }
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <h2 className="text-[22px] font-bold leading-snug tracking-[-0.02em]">{title}</h2>
        {description && <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
    </div>
  )
}
