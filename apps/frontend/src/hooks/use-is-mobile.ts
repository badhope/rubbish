import { useSyncExternalStore } from 'react'

// 移动端断点：< 768px 视为移动设备（与 Tailwind 默认 md 断点对齐）。
// 手机横屏宽度会越过 767px；触摸设备且视口较矮时仍按移动端处理，
// 避免横竖屏旋转触发壳层切换、重建页面而丢掉正在编辑的内容或当前选择。
const MOBILE_QUERY = '(max-width: 767px), (max-height: 480px) and (pointer: coarse)'

function subscribe(callback: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {}
  }
  const mql = window.matchMedia(MOBILE_QUERY)
  mql.addEventListener('change', callback)
  return () => mql.removeEventListener('change', callback)
}

function getSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia(MOBILE_QUERY).matches
}

/**
 * 返回当前是否处于移动视口。
 * 用于在 __root 层切换 MobileAppShell / AppShell，以及页面内做移动专属呈现。
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}


// 手机断点：< 640px 视为手机（与 Tailwind sm 断点对齐）。
// 用于把手机上的重弹窗替换成整页体验，平板/桌面保持原布局。
const PHONE_QUERY = '(max-width: 639px)'

function subscribePhone(callback: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {}
  }
  const mql = window.matchMedia(PHONE_QUERY)
  mql.addEventListener('change', callback)
  return () => mql.removeEventListener('change', callback)
}

function getPhoneSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia(PHONE_QUERY).matches
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribePhone, getPhoneSnapshot, getPhoneSnapshot)
}
