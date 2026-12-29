import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { shareUrl } from '@/components/common/share-dialog'
import { resolveRouteMeta } from '@/lib/route-meta'
import { NAME_EN, NAME_SHORT, NAME_ZH } from './name'
import { SECTIONS } from './sections'

const read = (path: string) => readFileSync(path, 'utf8')
const files = (dir: string, kind: RegExp): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) return files(path, kind)
    return kind.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })

describe('the full names and short name', () => {
  it('are spelled exactly as approved', () => {
    expect(NAME_ZH).toBe('科情六处')
    expect(NAME_EN).toBe('Scientific Intelligence Sec.6')
    expect(NAME_SHORT).toBe('si6')
  })

  it('are the same in every copy the app cannot import', () => {
    const backend = read('../backend/app/core/site_name.py')
    expect(backend).toContain(`NAME_ZH = "${NAME_ZH}"`)
    expect(backend).toContain(`NAME_EN = "${NAME_EN}"`)
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as { name: string; short_name: string; icons: { src: string }[] }
    expect(manifest.short_name).toBe(NAME_SHORT)
    expect(manifest.name).toContain(NAME_ZH)
    for (const icon of manifest.icons) expect(existsSync(`public${icon.src}`)).toBe(true)
    expect(read('public/opensearch.xml')).toContain(`<ShortName>${NAME_SHORT}</ShortName>`)
    const html = read('index.html')
    expect(html).toContain(`<meta name="apple-mobile-web-app-title" content="${NAME_SHORT}" />`)
    expect(html).toContain(`<meta name="application-name" content="${NAME_ZH}" />`)
    expect(html).toContain(`<title>${NAME_ZH}`)
    for (const image of html.matchAll(/(\/brand\/[\w-]+\.png)/g)) expect(existsSync(`public${image[1]}`)).toBe(true)
  })

  it('introduce the lowercase short name in both About pages', () => {
    for (const lang of ['zh-CN', 'en']) {
      const copy = read(`src/sec6/copy/about.${lang}.md`)
      expect(copy).toContain(NAME_EN)
      expect(copy).toContain(NAME_SHORT)
    }
  })

  it('title the homepage and the six sections, in both languages', () => {
    expect(resolveRouteMeta('/')?.title).toContain(NAME_ZH)
    expect(resolveRouteMeta('/')?.titleEn).toContain(NAME_EN)
    for (const section of SECTIONS) {
      const meta = resolveRouteMeta(section.to)
      expect(meta?.title).toContain(section.zh)
      expect(meta?.titleEn).toContain(section.en)
    }
  })

  it('give shared links the same English words on the server as in the app', () => {
    const server = read('../backend/app/api/seo_en.py')
    for (const path of ['/', '/about', '/guidelines', '/catalog', '/forum', '/login', ...SECTIONS.map((section) => section.to)]) {
      const meta = resolveRouteMeta(path)!
      expect(server).toContain(JSON.stringify(meta.titleEn))
      expect(server).toContain(JSON.stringify(meta.descriptionEn))
    }
  })

  it('leave no trace of the retired wordmark', () => {
    const sources = ['index.html', ...files('src', /\.(tsx?|css|md)$/), ...files('../backend/app', /\.py$/)]
    expect(sources.filter((path) => /aporia|APORIA/.test(read(path)))).toEqual([])
  })
})

describe('a shared address', () => {
  it('carries the reader’s language only when it is English', () => {
    expect(shareUrl('https://example.org/catalog/7', false)).toBe('https://example.org/catalog/7')
    expect(shareUrl('https://example.org/forum/7?view=new#r2', true)).toBe('https://example.org/forum/7?view=new&lang=en#r2')
    expect(shareUrl('/catalog/7', true)).toBe('/catalog/7')
  })
})
