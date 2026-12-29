import { useEffect, useRef, useState } from 'react'

/** True once the element is about to come on screen. What is only useful there waits until then, so a first visit does not pay for it. */
export function useNear<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || near) return
    const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true) }, { rootMargin: '20% 0px' })
    seen.observe(element)
    return () => seen.disconnect()
  }, [near])
  return { ref, near }
}
