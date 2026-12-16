import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from '@tanstack/react-router'
import { toast } from 'sonner'
import { locatePassage, locatorPath, numberedParagraphs, parseLocator } from '@/lib/locator'
import { recordNumber } from '@/lib/evidence'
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
  useLayoutEffect(() => {
    paragraphs.forEach(({ element }) => element.classList.add('locator-paragraph'))
    const destination = landing?.number ? paragraphs[landing.number - 1].element : null
    const frame = requestAnimationFrame(() => destination?.scrollIntoView({ block: 'start', behavior: 'instant' }))
    return () => {
      cancelAnimationFrame(frame)
      paragraphs.forEach(({ element }) => element.classList.remove('locator-paragraph'))
    }
  }, [paragraphs, landing])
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
    </span>, paragraphs[landing.number - 1].element) : <p role="status">{en ? 'This passage is no longer in the manuscript.' : '原文中的这段已经移除。'}</p>)}
    {selected && <div className="locator-tools" role="group" aria-label={en ? 'Paragraph tools' : '段落工具'} data-locator-ui="">
      <button type="button" onClick={copy}>{en ? 'Copy locator' : '复制定位'} {recordNumber(id)} ¶{selected.number}</button>
      <Link to="/forum" search={{ compose: 1, board: 'study', paperId: id, locator: `${selected.number}.${selected.hash}` }}>{en ? 'Discuss' : '去讨论'}</Link>
      <button type="button" aria-label={en ? 'Close paragraph tools' : '关闭段落工具'} onClick={() => setActive(null)}>×</button>
    </div>}
  </>
}
