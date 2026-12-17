import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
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

  return (
    <div className="admin-domain">
      <aside className="admin-module-rail">
        <div className="admin-module-brand">
          <span className="admin-module-eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
          <p>{summary}</p>
        </div>

        <nav aria-label={`${title}模块`} className="admin-module-groups">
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
