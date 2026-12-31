import { useState, type ReactNode } from 'react'
import { useLang } from '@/lib/i18n'

type Kind = 'work' | 'news' | 'concern'
const paths = {
  work: /^\/catalog\/[0-9]+$/,
  news: /^\/news\/[a-z0-9][a-z0-9-]{0,63}$/,
  concern: /^\/inquiry\/[0-9]+$/,
}

// Keep the document's links usable during the first API read. Never put this
// partial list in the query cache or use it as a reading permission.
export function PendingLinks({ kind, children }: { kind: Kind; children?: ReactNode }) {
  const en = useLang() === 'en'
  const [items] = useState(() => {
    const links = document.querySelectorAll<HTMLAnchorElement>('#boot-splash a[data-open-link="' + kind + '"]')
    return Array.from(links).flatMap(anchor => {
      const href = anchor.getAttribute('href')
      const title = anchor.querySelector('strong')
      const lang = en ? '[lang=en]' : '[lang=zh-CN]'
      const text = (title?.querySelector(lang) ?? title)?.textContent
      const label = anchor.querySelector('small ' + lang)?.textContent
      return href && paths[kind].test(href) && text ? [{ href, text, label }] : []
    })
  })
  if (!items.length) return children
  return (
    <div className="first-links" data-i18n-skip>
      {items.map(({ href, text, label }) => (
        <a key={href} href={href}>{label && <span>{label}</span>}<strong>{text}</strong></a>
      ))}
    </div>
  )
}
