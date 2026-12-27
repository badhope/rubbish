import { useLayoutEffect } from 'react'
import { prefersReducedMotion } from '@/lib/motion'

/**
 * 页面级滚动入场与退场。元素只写 data-reveal="left|right|up"，这里统一观察：
 * 进入视口时按方向滑入并淡入；离开视口后回到入场前的一侧，向下或向上继续滚动时
 * 会自然“退出去”，回滚回来再重新入场。prefers-reduced-motion 时直接全部显示。
 */
export function ScrollMotion() {
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return
    const reduced = prefersReducedMotion()
    const revealAll = () => {
      document.querySelectorAll('.motion-reveal').forEach((el) => el.classList.add('is-visible'))
    }
    // 减少动效时内容本来就靠 CSS 直接显示；这里仍保留观察器，
    // 以免用户中途改回“允许动效”后，新挂载的区块永远停在位移状态。
    if (typeof IntersectionObserver === 'undefined') {
      revealAll()
      const fallbackMutations = new MutationObserver(revealAll)
      fallbackMutations.observe(document.body, { childList: true, subtree: true })
      return () => fallbackMutations.disconnect()
    }

    const observed = new WeakSet<Element>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const target = entry.target
          if (entry.isIntersecting) {
            target.classList.add('is-visible')
            continue
          }
          // 只让真正离开视口（且已经完成过入场）的区块退场；
          // 尚未入场的区块保持初始状态，避免在首屏外反复触发过渡。
          if (target.classList.contains('is-visible')) {
            target.classList.remove('is-visible')
          }
        }
      },
      // 用 1% 而不是 16%：RevealSection 可能包住整篇长文，区块高于视口时
      // 16% 的可见比例永远达不到，会永久不揭示。
      { threshold: 0.01, rootMargin: '0px 0px -6% 0px' },
    )

    const scan = () => {
      document.querySelectorAll('.motion-reveal').forEach((el) => {
        if (observed.has(el)) return
        observed.add(el)
        observer.observe(el)
      })
    }

    if (reduced) revealAll()
    scan()
    const mutations = new MutationObserver(scan)
    mutations.observe(document.body, { childList: true, subtree: true })
    return () => {
      mutations.disconnect()
      observer.disconnect()
    }
  }, [])

  return null
}
