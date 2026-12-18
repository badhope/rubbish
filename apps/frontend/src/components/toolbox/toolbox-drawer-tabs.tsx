import { useState, type CSSProperties } from 'react'
import { ChevronDown } from 'lucide-react'

export interface ToolboxCategoryTab {
  key: string
  label: string
  count: number
}

/**
 * 工具分类不再是一排同款胶囊按钮，而像旧式卡片柜的目录签：
 * 签子高低跟着分类里的工具数走，当前抽屉签抬高、染墨；
 * 抽开哪一格，右上角的账目与下方列表一起更新。
 * 窄屏上十一格并排会互相挤断，收成一枚「当前抽屉」按钮，点开再以两列网格展开。
 */
export function ToolboxDrawerTabs({
  tabs,
  total,
  active,
  onChoose,
  en = false,
}: {
  tabs: ToolboxCategoryTab[]
  total: number
  active: string
  onChoose: (key: string) => void
  en?: boolean
}) {
  const [open, setOpen] = useState(false)
  const activeTab = tabs.find((tab) => tab.key === active) ?? tabs[0]
  const maxCount = Math.max(1, ...tabs.map((tab) => tab.count))

  return (
    <div className="toolbox-cabinet">
      <div className="toolbox-cabinet-head">
        <span className="toolbox-cabinet-kicker">
          {en ? 'Tool index' : '工具目录'}
          <i>{tabs.length - 1} {en ? 'drawers' : '格'}</i>
        </span>
        <span className="toolbox-cabinet-readout" aria-live="polite">
          {en ? 'Open' : '当前抽开'}：<strong>{activeTab?.label}</strong>
          <b>{activeTab?.count ?? total}</b>
        </span>
      </div>

      <button
        type="button"
        className="toolbox-drawer-toggle"
        aria-expanded={open}
        aria-controls="toolbox-drawer-tabs"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="toolbox-drawer-toggle-current">
          <span className="toolbox-drawer-toggle-kicker">{en ? 'Drawer' : '当前类别'}</span>
          <strong>{activeTab?.label}</strong>
          <b>{activeTab?.count ?? total}</b>
        </span>
        <span className="toolbox-drawer-toggle-action">
          {open ? (en ? 'Fold' : '收起') : en ? 'Switch' : '切换类别'}
          <ChevronDown aria-hidden="true" />
        </span>
      </button>

      <div
        id="toolbox-drawer-tabs"
        className="toolbox-drawer-tabs"
        data-open={open || undefined}
        role="group"
        aria-label={en ? 'Tool categories' : '工具分类'}
      >
        {tabs.map((tab, index) => {
          const isActive = tab.key === active
          const height = 46 + Math.round((tab.count / maxCount) * 26)
          const style = {
            '--drawer-height': `${height}px`,
            '--drawer-delay': `${index * 28}ms`,
          } as CSSProperties
          return (
            <button
              key={tab.key || 'all'}
              type="button"
              onClick={() => {
                onChoose(tab.key)
                setOpen(false)
              }}
              aria-pressed={isActive}
              className="toolbox-drawer-tab"
              data-active={isActive || undefined}
              style={style}
            >
              <span className="toolbox-drawer-tab-top">
                <span className="toolbox-drawer-tab-index">{String(index + 1).padStart(2, '0')}</span>
                <span className="toolbox-drawer-tab-count">{tab.count}</span>
              </span>
              <span className="toolbox-drawer-tab-label">{tab.label}</span>
            </button>
          )
        })}
      </div>
      <div className="toolbox-cabinet-shelf" aria-hidden="true" />
    </div>
  )
}