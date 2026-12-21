import { describe, expect, it } from 'vitest'
import { locatePassage, numberedParagraphs, parseLocator, passageHash } from '../locator'

describe('research paragraph addresses', () => {
  it('numbers manuscript prose consistently and omits non-body material', () => {
    const el = document.createElement('article')
    el.innerHTML = '<h2>Start</h2><p>One.</p><ul><li><p>Item</p></li></ul><div class="md-abstract"><p>Summary</p></div><p class="md-caption">Fig 1</p><p>Two.</p><section id="refs"><p>Reference</p></section>'
    expect(numberedParagraphs(el).map((p) => p.element.textContent)).toEqual(['One.', 'Two.'])
    expect(passageHash(' A\n B ')).toBe(passageHash('A B'))
  })
  it('keeps the same numbers when an inline image fails and shows its placeholder', () => {
    const el = document.createElement('article')
    el.innerHTML = '<p>One.</p><p><img alt=""></p><p>Two, with <img alt=""> inside.</p><p>Three.</p>'
    const before = numberedParagraphs(el).map((p) => [p.number, p.hash])
    el.querySelectorAll('img').forEach((img) => {
      const missing = document.createElement('span')
      missing.className = 'md-img-missing'
      missing.textContent = 'RUBBISH · FIGURE图示未随稿附上'
      img.replaceWith(missing)
    })
    expect(numberedParagraphs(el).map((p) => [p.number, p.hash])).toEqual(before)
    expect(numberedParagraphs(el).map((p) => p.element.textContent)).toEqual(['One.', 'Two, with RUBBISH · FIGURE图示未随稿附上 inside.', 'Three.'])
  })
  it('finds moved text, reports changes, and rejects unbounded input', () => {
    const items = [1, 2, 3].map((number) => ({ number, hash: passageHash(String(number)) }))
    expect(locatePassage(items, { number: 3, hash: items[0].hash })).toEqual({ number: 1, changed: false })
    expect(locatePassage(items, { number: 3, hash: '000000' })).toEqual({ number: 3, changed: true })
    expect(parseLocator('3.k9f2a1')).toEqual({ number: 3, hash: 'k9f2a1' })
    expect(parseLocator('3.some text')).toBeNull()
    expect(parseLocator('0.000000')).toBeNull()
  })
})
