import type { CSSProperties } from 'react'
import { ArrowRight } from 'lucide-react'

import {
  TOOLBOX_CATEGORY_RULE,
  toolboxCategoryDescription,
} from '@/lib/toolbox-category'

export interface ToolboxShelfCategory {
  key: string
  label: string
  count: number
}

export interface ToolboxShelfItem {
  name: string
  category: string
}

/**
 * 工具库不再把两百张卡一口气摊到底：先给一张九格书架，
 * 每格写清这一堆放什么、有几条、最近有哪几件；点开哪格再翻那格的完整清单。
 * 客户端单独在书架上方用安装卡展示，这里不重复占一格。
 */
export function ToolboxCategoryBoard({
  categories,
  items,
  onChoose,
  en = false,
}: {
  categories: ToolboxShelfCategory[]
  items: ToolboxShelfItem[]
  onChoose: (key: string) => void
  en?: boolean
}) {
  const shelves = categories.filter((category) => category.key !== 'client')
  if (!shelves.length) return null

  const namesByCategory = new Map<string, string[]>()
  for (const item of items) {
    const names = namesByCategory.get(item.category) ?? []
    if (names.length < 3 && !names.includes(item.name)) names.push(item.name)
    namesByCategory.set(item.category, names)
  }

  return (
    <section
      className="toolbox-shelf-board"
      aria-label={en ? 'Tool shelves' : '工具分类书架'}
    >
      <div className="toolbox-shelf-board-head">
        <div>
          <span className="toolbox-shelf-board-kicker">
            {en ? 'Nine shelves' : '九格书架'}
          </span>
          <h2 className="toolbox-shelf-board-title">
            {en ? 'Pick a shelf first, then open a tool' : '先选一格，再翻里面的工具'}
          </h2>
        </div>
        <p className="toolbox-shelf-board-note">
          {en
            ? 'Each shelf keeps one kind of work together; clients sit just above with their installers.'
            : '每一格只管一类事；客户端安装包在上方单列，不跟网页工具混在一起。'}
        </p>
      </div>
      <div className="toolbox-shelf-grid">
        {shelves.map((category, index) => {
          const sample = namesByCategory.get(category.key) ?? []
          return (
            <button
              key={category.key}
              type="button"
              className="toolbox-shelf-tile"
              style={{ '--shelf-delay': `${index * 35}ms` } as CSSProperties}
              onClick={() => onChoose(category.key)}
              aria-label={
                en
                  ? `${category.label}, ${category.count} tools`
                  : `${category.label}，${category.count} 条`
              }
            >
              <span
                aria-hidden
                className={`toolbox-shelf-tile-rule ${
                  TOOLBOX_CATEGORY_RULE[category.key] ?? 'bg-emerald-600/40'
                }`}
              />
              <span className="toolbox-shelf-tile-top">
                <span className="toolbox-shelf-tile-index">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="toolbox-shelf-tile-count">
                  {category.count}
                  <small>{en ? '' : '条'}</small>
                </span>
              </span>
              <span className="toolbox-shelf-tile-label">{category.label}</span>
              <span className="toolbox-shelf-tile-desc">
                {toolboxCategoryDescription(category.key, en)}
              </span>
              <span className="toolbox-shelf-tile-sample">
                {sample.length
                  ? sample.join(' · ')
                  : en
                    ? 'An empty shelf, waiting for the first entry'
                    : '这一格还空着，等第一条入库'}
              </span>
              <span className="toolbox-shelf-tile-foot">
                {en ? 'Open this shelf' : '翻开这一格'}
                <ArrowRight aria-hidden />
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}