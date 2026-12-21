import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from '@tanstack/react-router'
import { toast } from 'sonner'
import { locatePassage, locatorPath, numberedParagraphs, parseLocator } from '@/lib/locator'
import { recordNumber } from '@/lib/evidence'
import { pinnedEdge, placeOnArrival, registerAnchors } from '@/lib/arrival'
import { useLang } from '@/lib/i18n'

export function ParagraphLocators({ article, id, token }: { article: HTMLElement; id: number; token?: unknown }) {
  const en = useLang() === 'en'
  const paragraphs = useMemo(() => numberedParagraphs(article), [article])
  const target = useMemo(() => parseLocator(token), [token])
  const landing = useMemo(() => target ? locatePassage(paragraphs, target) : null, [paragraphs, target])
  const [active, setActive] = useState<number | null>(landing?.changed ? null : landing?.number ?? null)
  const [cursor, setCursor] = useState(landing?.number ?? 1)
  const [changed, setChanged] = useState(Boolean(landing?.changed))
  const selected = active ? paragraphs[active - 1] : undefined
  // A passage that is gone from the manuscript is reported where the reader lands, at the top of the text.
  const goneSlot = useMemo(() => {
    if (!target || landing?.number) return null
    const slot = document.createElement('div')
    slot.setAttribute('data-locator-ui', '')
    slot.className = 'locator-gone'
    return slot
  }, [target, landing])
  useLayoutEffect(() => {
    if (!goneSlot) return
    article.prepend(goneSlot)
    return () => goneSlot.remove()
  }, [article, goneSlot])
  useLayoutEffect(() => {
    paragraphs.forEach(({ element }) => element.classList.add('locator-paragraph'))
    // Round 11 review: a shared link must arrive readable. The passage (and its changed-text notice) is
    // placed below the pinned bars and held there while fonts and images above it settle; a step back or
    // forward keeps the place the reader left instead.
    const destination = landing?.number ? paragraphs[landing.number - 1].element : goneSlot
    const letGo = placeOnArrival(destination)
    return () => {
      letGo()
      paragraphs.forEach(({ element }) => element.classList.remove('locator-paragraph'))
    }
  }, [paragraphs, landing, goneSlot])
  // Reply 4 review: a reload, back or forward brings back the passage the reader was looking at, named by
  // its paragraph and its place on the screen, once that paragraph has rendered again.
  useEffect(() => registerAnchors({
    current: () => {
      const edge = pinnedEdge() + 14
      let lo = 0
      let hi = paragraphs.length - 1
      let found = -1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (paragraphs[mid].element.getBoundingClientRect().bottom >= edge) { found = mid; hi = mid - 1 } else lo = mid + 1
      }
      if (found < 0) return null
      const top = paragraphs[found].element.getBoundingClientRect().top
      return top < window.innerHeight ? { n: found + 1, off: Math.round(top) } : null
    },
    resolve: ({ n, off }) => {
      const element = paragraphs[n - 1]?.element
      return element?.isConnected ? element.getBoundingClientRect().top + window.scrollY - off : null
    },
  }), [paragraphs])
  useLayoutEffect(() => {
    const element = selected?.element
    element?.setAttribute('data-locator-active', '')
    return () => { element?.removeAttribute('data-locator-active') }
  }, [selected])
  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') { setActive(null); setChanged(false) }
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [])
  function move(number: number) {
    const next = Math.max(1, Math.min(paragraphs.length, number))
    setCursor(next)
    paragraphs[next - 1]?.element.querySelector<HTMLButtonElement>('.locator-number')?.focus()
  }
  const copy = async () => {
    if (!selected) return
    try {
      await navigator.clipboard.writeText(new URL(locatorPath(id, selected), window.location.origin).href)
      toast.success(en ? 'Locator copied' : '定位已复制')
    } catch { toast.error(en ? 'Copy the link manually.' : '请手动复制定位链接') }
  }
  return <>
    {paragraphs.map((p) => createPortal(<button type="button" data-locator-ui="" data-number={p.number} className="locator-number"
      aria-label={en ? `Paragraph ${p.number}` : `第 ${p.number} 段`} aria-pressed={p.number === active} tabIndex={p.number === cursor ? 0 : -1}
      onFocus={() => setCursor(p.number)} onClick={() => { setChanged(false); setActive(p.number); setCursor(p.number) }}
      onKeyDown={(e) => {
        if (['ArrowDown','ArrowRight','ArrowUp','ArrowLeft','Home','End'].includes(e.key)) {
          e.preventDefault()
          move(e.key === 'Home' ? 1 : e.key === 'End' ? paragraphs.length : p.number + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1))
        }
      }} />, p.element, String(p.number)))}
    {changed && (landing?.number ? createPortal(<span role="status" className="locator-changed" data-locator-ui="">
      {en ? `This passage has changed since. This is now paragraph ${landing.number}.` : `这段文字后来改过。这里是现在的第 ${landing.number} 段。`}
    </span>, paragraphs[landing.number - 1].element) : goneSlot && createPortal(<p role="status" className="locator-changed">{en ? 'This passage is no longer in the manuscript.' : '原文中的这段已经移除。'}</p>, goneSlot))}
    {selected && <div className="locator-tools" role="group" aria-label={en ? 'Paragraph tools' : '段落工具'} data-locator-ui="">
      <button type="button" onClick={copy}>{en ? 'Copy locator' : '复制定位'} {recordNumber(id)} ¶{selected.number}</button>
      <Link to="/forum" search={{ compose: 1, board: 'study', paperId: id, locator: `${selected.number}.${selected.hash}` }}>{en ? 'Discuss' : '去讨论'}</Link>
      <button type="button" aria-label={en ? 'Close paragraph tools' : '关闭段落工具'} onClick={() => setActive(null)}>×</button>
    </div>}
  </>
}
