import { useEffect } from 'react'

const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End'])

function tabsOf(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]')).filter(
    (tab) =>
      !tab.hasAttribute('disabled') &&
      !tab.hasAttribute('hidden') &&
      tab.getAttribute('aria-disabled') !== 'true' &&
      tab.getAttribute('aria-hidden') !== 'true',
  )
}

function syncTabStops(list: HTMLElement) {
  const tabs = tabsOf(list)
  if (!tabs.length) return
  const active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? tabs[0]
  for (const tab of tabs) tab.tabIndex = tab === active ? 0 : -1
}

/**
 * 全站 tabs 的键盘兜底。页面里手写的 `role="tablist"` 很多，逐个补
 * ArrowLeft/ArrowRight/Home/End 容易漏；这里在 document 上统一接管，
 * 只处理焦点确实落在 tab 上的键盘事件，不改各页自己的点击逻辑。
 *
 * - 搜索页的 tabs 已经自己处理方向键并 preventDefault，这里会自然跳过。
 * - 聚焦时按 aria-selected 收敛 Tab 停靠点，Tab 键不会在每个 tab 上停一遍。
 */
export function useGlobalTabKeys() {
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const tab = target.closest<HTMLElement>('[role="tab"]')
      const list = tab?.closest<HTMLElement>('[role="tablist"]')
      if (list) syncTabStops(list)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (!NAV_KEYS.has(event.key)) return
      const target = event.target
      if (!(target instanceof Element)) return
      const tab = target.closest<HTMLElement>('[role="tab"]')
      const list = tab?.closest<HTMLElement>('[role="tablist"]')
      if (!tab || !list) return

      const tabs = tabsOf(list)
      const index = tabs.indexOf(tab)
      if (index < 0) return

      const rtl = getComputedStyle(list).direction === 'rtl'
      const forward = event.key === 'ArrowRight' ? !rtl : event.key === 'ArrowLeft' ? rtl : false
      let next: HTMLElement | undefined
      if (event.key === 'Home') next = tabs[0]
      else if (event.key === 'End') next = tabs[tabs.length - 1]
      else if (forward) next = tabs[(index + 1) % tabs.length]
      else next = tabs[(index - 1 + tabs.length) % tabs.length]
      if (!next || next === tab) return

      event.preventDefault()
      next.focus()
      next.click()
      // 点击后 aria-selected 由 React 更新，下一帧再把 Tab 停靠点收一次。
      window.setTimeout(() => syncTabStops(list), 0)
    }

    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}
