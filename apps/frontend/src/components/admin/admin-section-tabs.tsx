import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface AdminSectionItem<K extends string = string> {
  key: K
  label: string
  description?: string
  icon?: LucideIcon
}

export interface AdminSectionGroup<K extends string = string> {
  key: string
  label: string
  caption?: string
  items: readonly AdminSectionItem<K>[]
}

interface AdminModuleLayoutProps<K extends string> {
  eyebrow: string
  title: string
  summary: string
  groups: readonly AdminSectionGroup<K>[]
  active: K
  onChange: (key: K) => void
  footer?: ReactNode
  children: ReactNode
}

/**
 * 管理后台二级工作区：左边是带分组的模块目录，右边是当前模块的工作面。
 * 同域不再把所有页签平铺成一行，也不让每个子页直接摊在空白底上。
 */
export function AdminModuleLayout<K extends string>({
  eyebrow,
  title,
  summary,
  groups,
  active,
  onChange,
  footer,
  children,
}: AdminModuleLayoutProps<K>) {
  const activeItem = groups.flatMap((group) => group.items).find((item) => item.key === active)
  const groupsRef = useRef<HTMLElement | null>(null)
  const activeRef = useRef<HTMLButtonElement | null>(null)
  const firstScrollRef = useRef(true)

  // 窄屏模块导轨横向滚动：进页或切模块时把当前项带回视野，末尾的模块不再藏在屏幕外。
  useEffect(() => {
    const nav = groupsRef.current
    const item = activeRef.current
    if (!nav || !item || nav.scrollWidth <= nav.clientWidth) return
    const navRect = nav.getBoundingClientRect()
    const itemRect = item.getBoundingClientRect()
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = firstScrollRef.current || reduceMotion ? 'auto' : 'smooth'
    firstScrollRef.current = false
    const target = nav.scrollLeft + (itemRect.left - navRect.left) - (nav.clientWidth - itemRect.width) / 2
    nav.scrollTo({ left: Math.max(0, target), behavior })
  }, [active])

  return (
    <div className="admin-domain">
      <aside className="admin-module-rail">
        <div className="admin-module-brand">
          <span className="admin-module-eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
          <p>{summary}</p>
        </div>

        <nav ref={groupsRef} aria-label={`${title}模块`} className="admin-module-groups">
          {groups.map((group) => (
            <div key={group.key} className="admin-module-group">
              <div className="admin-module-group-head">
                <span>{group.label}</span>
                {group.caption ? <small>{group.caption}</small> : null}
              </div>
              <div className="admin-module-items">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const selected = item.key === active
                  return (
                    <button
                      key={item.key}
                      ref={selected ? activeRef : undefined}
                      type="button"
                      aria-current={selected ? 'page' : undefined}
                      data-active={selected ? 'true' : 'false'}
                      onClick={() => onChange(item.key)}
                      className={cn('admin-module-item', selected && 'is-active')}
                    >
                      {Icon ? <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
                      <span className="min-w-0">
                        <span className="admin-module-item-label">{item.label}</span>
                        {item.description ? (
                          <span className="admin-module-item-desc">{item.description}</span>
                        ) : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>

        {footer ? <div className="admin-module-foot">{footer}</div> : null}
      </aside>

      <section className="admin-workspace" aria-label={activeItem ? `${activeItem.label}工作区` : `${title}工作区`}>
        <div className="admin-workspace-grip" aria-hidden="true" />
        <div className="admin-workspace-inner">{children}</div>
      </section>
    </div>
  )
}
