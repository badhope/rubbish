/** 只从当前地址去掉指定的查询参数，保留其余参数、hash 与路由 history state。 */
export function stripSearchParamFromLocation(name: string): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (!url.searchParams.has(name)) return
  url.searchParams.delete(name)
  window.history.replaceState(
    window.history.state,
    '',
    url.pathname + url.search + url.hash,
  )
}
