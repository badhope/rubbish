import { describe, expect, it } from 'vitest'
import { PLACES, pageLabel, pageOf, placeHome, placeOf, visiblePages, visiblePlaces, type Viewer } from '@/lib/places'

const guest: Viewer = { isAuthenticated: false, isAdmin: false, roles: [] }
const member: Viewer = { isAuthenticated: true, isAdmin: false, roles: ['user'] }
const reviewer: Viewer = { isAuthenticated: true, isAdmin: false, roles: ['reviewer'] }
const editor: Viewer = { isAuthenticated: true, isAdmin: false, roles: ['editor'] }
const chief: Viewer = { isAuthenticated: true, isAdmin: false, roles: ['editor_in_chief'] }
const admin: Viewer = { isAuthenticated: true, isAdmin: true, roles: [] }

const keys = (viewer: Viewer) => visiblePlaces(viewer).map((place) => place.key)
const paths = (viewer: Viewer, key: string) =>
  visiblePages(PLACES.find((place) => place.key === key)!, viewer).map((page) => page.to)

describe('places: one map for header, place row and phone drawer', () => {
  it('offers homepage news only to platform administrators', () => {
    for (const viewer of [guest, member, reviewer, editor, chief, { ...member, roles: ['chief_editor', 'deputy_editor'] }]) {
      expect(paths(viewer, 'studio')).not.toContain('/studio/news')
    }
    expect(paths(admin, 'studio')).toContain('/studio/news')
  })

  it('puts 讨论 and 问答 on one page in 社区, distinguished by tag', () => {
    const community = paths(guest, 'community')
    expect(community).toEqual(expect.arrayContaining(['/forum', '/thoughts', '/explore']))
    for (const retired of ['/roundtables', '/conjectures', '/academic-verification', '/invite', '/library']) {
      expect(community).not.toContain(retired)
      expect(paths(guest, 'site')).not.toContain(retired)
      expect(placeOf(retired)).toBeUndefined()
    }
    expect(community).not.toContain('/hot')
    expect(community).not.toContain('/dm')
    expect(community).not.toContain('/qa')
    expect(PLACES.map((place) => place.to)).not.toContain('/qa')
  })

  it('shows guests the public places only, the six sections first', () => {
    expect(keys(guest)).toEqual(['home', 'advances', 'perspectives', 'community', 'rubbish', 'inquiry', 'ailab', 'works', 'books', 'tools', 'me', 'site'])
    expect(paths(guest, 'me')).toEqual(['/me'])
  })

  it('gives every signed-in member the studio, but not the editorial desk', () => {
    expect(keys(member)).toContain('studio')
    expect(keys(member)).not.toContain('admin')
    expect(paths(member, 'studio')).toEqual(['/studio', '/studio/works', '/write', '/studio/review'])
    expect(paths(reviewer, 'studio')).not.toContain('/studio/editorial')
  })

  it('folds the editorial desk into one workbench and keeps only access settings in 站务', () => {
    expect(paths(editor, 'studio')).toEqual(['/studio', '/studio/works', '/write', '/studio/review', '/studio/editorial'])
    expect(paths(editor, 'admin')).toEqual(['/admin/system'])
  })

  it('opens the whole of 站务 to chiefs and admins, and experience to shop managers', () => {
    for (const viewer of [chief, admin]) {
      expect(paths(viewer, 'admin')).toEqual(['/admin', '/admin/content', '/admin/people', '/admin/economy', '/admin/system'])
    }
    const shop: Viewer = { isAuthenticated: true, isAdmin: false, roles: ['shop_manager'] }
    expect(paths(shop, 'admin')).toEqual(['/admin/economy'])
    expect(keys(shop)).toContain('admin')
  })

  it('finds the place and the page for detail paths, longest prefix first', () => {
    expect(placeOf('/catalog/337')?.key).toBe('works')
    // Institutions are part of the archive map again, with their own page and detail prefix.
    expect(placeOf('/departments')?.key).toBe('works')
    expect(placeOf('/departments/academy')?.key).toBe('works')
    expect(PLACES.flatMap((place) => [place.to, ...place.pages.map((page) => page.to)])).toContain('/departments')
    expect(placeOf('/catalog')?.key).toBe('works')
    expect(placeOf('/collections/1/2')?.key).toBe('works')
    expect(placeOf('/qa/12')).toBeUndefined()
    expect(placeOf('/levels')).toBeUndefined()
    expect(placeOf('/mcp')).toBeUndefined()
    const mapped = PLACES.flatMap((place) => place.pages.map((page) => page.to))
    for (const legacy of ['/more', '/studio/moderation', '/editor/issue-plan', '/editor/calibration', '/admin/community-ops']) {
      expect(mapped).not.toContain(legacy)
    }
    expect(placeOf('/more')).toBeUndefined()
    expect(placeOf('/editor/issue-plan')).toBeUndefined()
    expect(placeOf('/toolbox/openalex')?.key).toBe('tools')
    expect(placeOf('/studio/editorial')?.key).toBe('studio')
    expect(placeOf('/submissions/revise')?.key).toBe('studio')
    expect(placeOf('/admin/people')?.key).toBe('admin')
    expect(placeOf('/login')).toBeUndefined()
    expect(placeOf('/forumx')).toBeUndefined()
    const works = PLACES.find((p) => p.key === 'works')!
    expect(pageOf(works, '/series/3')?.to).toBe('/issues')
    expect(placeOf('/library/3')).toBeUndefined()
    const community = PLACES.find((p) => p.key === 'community')!
    expect(pageOf(community, '/forum', { view: 'feedback' })?.zh).toBe('反馈墙')
    expect(pageOf(community, '/forum', {})?.zh).toBe('讨论问答')
    expect(pageOf(community, '/forum/38')?.zh).toBe('讨论问答')
    expect(pageOf(community, '/qa/38')).toBeUndefined()
  })

  it('keeps the privacy page, search and the on-site apps reachable from the map', () => {
    expect(paths(guest, 'site')).toContain('/privacy')
    expect(paths(guest, 'site')).toContain('/guide')
    expect(paths(guest, 'site')).toContain('/search')
    expect(paths(guest, 'works')).toContain('/issues')
    const site = PLACES.find((p) => p.key === 'site')!
    expect(placeOf('/search')?.key).toBe('site')
    expect(placeOf('/search')?.to).toBe('/about')
    expect(pageOf(site, '/search')?.zh).toBe('检索')

    const lab = PLACES.find((p) => p.key === 'ailab')!
    expect(lab.to).toBe('/ai-lab')
    expect(paths(guest, 'ailab')).toContain('/toolbox/academic')
    expect(placeOf('/toolbox/academic')?.key).toBe('ailab')
    expect(pageOf(lab, '/toolbox/academic')?.zh).toBe('奶龙的助手')
    // 工具库里的普通条目仍归工具，不会被学术助手吞掉。
    expect(placeOf('/toolbox/openalex')?.key).toBe('tools')

    // 刷题跟着工具走（/more 已经下线，手机上要从菜单里直接找得到）。
    expect(placeOf('/practice/catalog')?.key).toBe('tools')
    expect(PLACES.some((place) => (place.key as string) === 'practice')).toBe(false)
    expect(paths(guest, 'tools')).not.toContain('/toolbox/academic')
    expect(paths(guest, 'tools')).toEqual(expect.arrayContaining(['/toolbox', '/practice', '/clients']))
    expect(paths(guest, 'tools')).not.toContain('/mcp')
  })

  it('sends a place name only where the viewer may go (round 11 review: /admin was a 403 for editors)', () => {
    const admin = PLACES.find((p) => p.key === 'admin')!
    const shop: Viewer = { isAuthenticated: true, isAdmin: false, roles: ['shop_manager'] }
    expect(placeHome(admin, editor)).toBe('/admin/system')
    expect(placeHome(admin, shop)).toBe('/admin/economy')
    expect(placeHome(admin, chief)).toBe('/admin')
    expect(placeHome(admin, guest)).toBeUndefined()
    const studio = PLACES.find((p) => p.key === 'studio')!
    expect(placeHome(studio, reviewer)).toBe('/studio')
  })

  it('names the system page by role, everywhere it is drawn', () => {
    const system = PLACES.find((p) => p.key === 'admin')!.pages.find((p) => p.to === '/admin/system')!
    expect(pageLabel(system, editor, 'zh')).toBe('访问设置')
    expect(pageLabel(system, chief, 'zh')).toBe('系统')
    expect(pageLabel(system, editor, 'en')).toBe('Access settings')
  })
})
