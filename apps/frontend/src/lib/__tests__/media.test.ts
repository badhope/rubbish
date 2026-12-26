import { describe, expect, it } from 'vitest'
import { mediaThumb, stripInlineDataImages } from '@/lib/media'

describe('mediaThumb', () => {
  it('adds a width query to local media URLs', () => {
    expect(mediaThumb('/api/media/images/abc.png', 96)).toBe('/api/media/images/abc.png?w=96')
    expect(mediaThumb('https://rubbish.argjiemi.cn/api/media/images/abc.png', 48)).toBe(
      'https://rubbish.argjiemi.cn/api/media/images/abc.png?w=48',
    )
  })

  it('preserves existing query and hash', () => {
    expect(mediaThumb('/api/media/images/abc.png?v=2#top', 64)).toBe(
      '/api/media/images/abc.png?v=2&w=64#top',
    )
  })

  it('leaves static covers and external images alone', () => {
    expect(mediaThumb('/covers/physics-1.jpg', 96)).toBe('/covers/physics-1.jpg')
    expect(mediaThumb('https://example.com/avatar.png', 96)).toBe('https://example.com/avatar.png')
    expect(mediaThumb('/api/media/images/abc.gif', 96)).toBe('/api/media/images/abc.gif')
    expect(mediaThumb(null, 96)).toBeUndefined()
  })
})

describe('stripInlineDataImages', () => {
  it('replaces legacy base64 images with a readable note and keeps text', () => {
    const out = stripInlineDataImages('正文开头\n\n![图 1 截图](data:image/png;base64,AAAA)\n\n正文结尾')
    expect(out).toContain('正文开头')
    expect(out).toContain('正文结尾')
    expect(out).not.toContain('base64')
    expect(out).toContain('旧草稿中的图片「图 1 截图」已省略')
  })

  it('leaves normal media URLs untouched', () => {
    expect(stripInlineDataImages('![图](/api/media/images/a.png)')).toBe('![图](/api/media/images/a.png)')
  })
})
