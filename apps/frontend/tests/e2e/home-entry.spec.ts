import { expect, test } from '@playwright/test'
import { ADMIN, loginViaUi, primeCookieConsent } from './helpers'

test.beforeEach(async ({ page }) => {
  await primeCookieConsent(page)
})

const sections = [
  { name: '科学前沿', path: '/advances' },
  { name: '未来展望', path: '/perspectives' },
  { name: '开放平台', path: '/open' },
  { name: '荒诞科学', path: '/rubbish' },
  { name: '质疑交锋', path: '/inquiry' },
  { name: 'AI 实验室', path: '/ai-lab' },
]

for (const [name, width] of [['desktop', 1280], ['phone', 390]] as const) {
  test(`home entry · covers keep their colours without hovering on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const cover = '/sec6/news-name.webp'
    await page.route(/\/api\/catalog\/department-index(\?|$)/, (route) =>
      route.fulfill({ json: { data: [{
        id: 1, title: 'Colour', content_track: 'paper', track: 'serious',
        discipline: '计算机科学', created_at: '2026-10-15T00:00:00Z', cover_image: cover,
      }], has_more: false } }))
    await page.goto('/?lang=zh')
    await page.mouse.move(0, 0)
    const lead = page.locator('.lead-work a')
    await expect(lead).toHaveAttribute('href', '/catalog/1')
    await expect(lead).toBeInViewport({ ratio: 1 })
    await expect(lead).toContainText('Colour')
    const slide = page.locator('.news-row .news-slide').first()
    await expect(slide.locator('img')).toHaveCSS('filter', 'none')
    await page.locator('.home-latest').scrollIntoViewIfNeeded()
    const picture = page.locator('[aria-labelledby="latest-advances"] .story-picture')
    await expect(picture.locator('img')).toHaveAttribute('src', cover)
    await expect(picture).toHaveCSS('filter', 'none')
    await expect(picture.locator('img')).toHaveCSS('filter', 'none')
    await slide.click()
    await expect(page.locator('.news-cover')).toHaveCSS('filter', 'none')
  })

  test(`home entry · all six sections open from the menu on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/?lang=zh')
    for (const section of sections) {
      await page.getByRole('button', { name: name === 'phone' ? '打开导航' : '栏目', exact: true }).click()
      await page.getByRole('navigation', { name: '六个栏目' }).getByRole('link', { name: new RegExp(`^${section.name}`) }).click()
      await expect(page).toHaveURL((url) => url.pathname === section.path)
      await expect(page.getByRole('heading', { level: 1 })).toContainText(section.name)
      await expect(page.getByRole('navigation', { name: '六个栏目' })).toBeHidden()
      // The scale above the title starts at the section the reader is in, also where it has to scroll sideways.
      await expect(page.locator('.section-scale [data-here]')).toHaveText(section.name)
      await expect(page.locator('.section-scale [data-here]')).toBeInViewport({ ratio: 1 })
      await page.goBack()
    }
  })
}

test('home entry · the instrument on the homepage leads to each section too', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 })
  await page.goto('/?lang=zh')
  const rings = page.getByRole('navigation', { name: '转到一个栏目' })
  await expect(rings.getByRole('link')).toHaveCount(sections.length)
  for (const [index, section] of sections.entries()) {
    await expect(rings.getByRole('link').nth(index)).toHaveAttribute('href', section.path)
    await expect(rings.getByRole('link').nth(index)).toContainText(section.name)
  }
  await rings.getByRole('link').nth(4).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('质疑交锋')
})

test('home entry · on a phone the first screen shows the name and the first news headline', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route(/\/api\/catalog\/department-index(\?|$)/, (route) =>
    route.fulfill({ json: { data: [{ id: 17, title: '基于时序差分与视觉分割的工业进料口堵塞检测研究', content_track: 'paper', track: 'serious', discipline: '计算机科学', created_at: '2026-10-15T00:00:00Z' }] } }))
  await page.goto('/?lang=zh')
  await expect(page.locator('.lead-work a')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('heading', { level: 1, name: '科情六处', exact: true })).toBeInViewport()
  await expect(page.locator('.news-row .news-slide').first().locator('strong')).toBeInViewport({ ratio: 1 })
})

test('home entry · a single headline query supplies the lead and shelves without loading individual papers', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (req) => {
    if (/\/api\/(catalog|forum)(\/|\?|$)/.test(req.url())) asked.push(new URL(req.url()).pathname)
  })
  // Keep the shelves outside the prefetch margin even when previous tests
  // have populated the catalogue or the administrator has withdrawn all news.
  await page.setViewportSize({ width: 390, height: 560 })
  await page.goto('/?lang=zh', { waitUntil: 'networkidle' })
  await expect(page.locator('.home-latest')).not.toBeInViewport()
  expect(asked).toEqual(['/api/catalog/department-index'])
  await page.locator('.home-latest').scrollIntoViewIfNeeded()
  await expect.poll(() => asked).toContain('/api/forum/topics')
  await expect(page.locator('.latest-wait')).toHaveCount(0)
  expect(asked.filter((path) => /\/catalog\/\d+$/.test(path))).toEqual([])
  // An empty index is a successful response too. No extra paged catalogue request.
  expect(asked.sort()).toEqual(['/api/catalog/department-index', '/api/forum/topics'])
})

for (const refreshStatus of [204, 401]) {
  test(`home entry · refresh and public settings overlap without requesting restricted content (${refreshStatus})`, async ({ page }) => {
    await page.addInitScript(() => { document.cookie = 'rubbish_region=restricted; path=/' })
    let resume!: () => void
    const gate = new Promise<void>((resolve) => { resume = resolve })
    const probes: string[] = []
    const content: string[] = []
    page.on('request', (req) => {
      if (/\/api\/(catalog|explore|forum|inquiries|news)(\/|\?|$)/.test(req.url())) content.push(req.url())
    })
    await page.route('**/api/auth/refresh', async (route) => {
      probes.push('refresh')
      await gate
      if (refreshStatus === 204) return route.fulfill({ status: 204 })
      await route.fulfill({ status: 401, json: { detail: 'Expired session' } })
    })
    await page.route('**/api/capabilities', async (route) => {
      probes.push('settings')
      await gate
      await route.fulfill({ json: { auth_wall_enabled: true } })
    })
    try {
      await page.goto('/?lang=en', { waitUntil: 'domcontentloaded' })
      await expect.poll(() => [...probes].sort()).toEqual(['refresh', 'settings'])
      await expect(page.getByRole('status').filter({ hasText: 'Opening page…' })).toBeVisible()
      await expect(page.locator('.home-news, .guest-gate')).toHaveCount(0)
    } finally {
      resume()
    }
    await expect(page.locator('.guest-gate a[href^="/login"]').first()).toBeVisible()
    await expect(page.locator('.page-opening:visible')).toHaveCount(0)
    expect(content).toEqual([])
    // A guest gets a single 204. Rejecting an existing cookie exhausts the
    // bounded retry sequence without reloading settings or requesting content.
    expect(probes.filter(p => p === 'settings')).toHaveLength(1)
    expect(probes.filter(p => p === 'refresh')).toHaveLength(refreshStatus === 204 ? 1 : 3)
  })
}

test('home entry · unknown access has a bounded retry without fetching restricted lists', async ({ page }) => {
  let settings = 0
  const content: string[] = []
  await page.addInitScript(() => { document.cookie = 'rubbish_region=restricted; path=/' })
  await page.route('**/api/auth/refresh', route => route.fulfill({ status: 401, json: { detail: 'No session' } }))
  await page.route('**/api/capabilities', route => {
    settings += 1
    if (settings <= 2) return route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
    // An incomplete reply must not leave a spinner or silently grant access.
    return route.fulfill({ json: settings === 3 ? {} : { auth_wall_enabled: true } })
  })
  page.on('request', req => {
    if (/\/api\/(catalog|explore|forum|inquiries|news)(\/|\?|$)/.test(req.url())) content.push(req.url())
  })
  await page.goto('/?lang=en')
  const waiting = page.locator('.home-waiting')
  await expect(waiting.getByRole('status')).toContainText('Could not check reading access')
  await expect(waiting.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page.locator('.home-news, .guest-gate')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(settings).toBe(2)
  const retry = waiting.getByRole('button', { name: 'Retry' })
  await retry.click()
  await expect.poll(() => settings).toBe(3)
  await expect(retry).toBeVisible()
  await retry.click()
  await expect(page.locator('.guest-gate')).toBeVisible()
  expect(settings).toBe(4)
  expect(content).toEqual([])
})

for (const sparse of [false, true]) {
  test(`home entry · ${sparse ? 'fills a sparse shelf from the full catalogue' : 'uses only a bounded set of headlines'}`, async ({ page }) => {
    const calls: (string | null)[] = []
    const works = Array.from({ length: 36 }, (_, i) => {
      const kind = sparse && i < 24 ? 0 : i % 3
      return {
        id: i + 1, title: 'Headline ' + (i + 1), content_track: 'paper',
        track: kind === 2 ? 'absurd' : 'serious', discipline: kind === 1 ? '经济学' : '计算机科学',
        created_at: new Date(Date.UTC(2026, 9, 15) - i * 60_000).toISOString(),
      }
    })
    await page.route(/\/api\/catalog\/department-index(\?|$)/, (route) => {
      const limit = new URL(route.request().url()).searchParams.get('latest_limit')
      calls.push(limit)
      return route.fulfill({ json: limit ? { data: works.slice(0, Number(limit)), has_more: true } : { data: works } })
    })
    await page.goto('/?lang=zh')
    await page.locator('.home-latest').scrollIntoViewIfNeeded()
    const links = page.locator('.home-latest a[href^="/catalog/"]')
    await expect(links).toHaveCount(9)
    const perspectives = page.locator('[aria-labelledby="latest-perspectives"] .latest-first strong')
    await expect(perspectives).toHaveText(sparse ? 'Headline 26' : 'Headline 2')
    expect(calls).toEqual(sparse ? ['24', null] : ['24'])
  })
}

test('home entry · a failed list says so, offers another try, and leaves the rest of the page usable', async ({ page }) => {
  let broken = true
  await page.route(/\/api\/catalog(\?|\/department-index)/, (route) =>
    broken ? route.fulfill({ status: 500, json: { detail: 'e2e_latest_failure' } }) : route.continue())

  await page.goto('/?lang=zh')
  await page.locator('.home-latest').scrollIntoViewIfNeeded()
  const retry = page.locator('.home-latest').getByRole('button', { name: /重试|再试/ }).first()
  await expect(retry).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.news-row .news-slide').first()).toBeVisible()
  await expect(page.getByText('今日一句').first()).toBeAttached()
  await expect(page.locator('#latest-open')).toBeVisible()
  broken = false
  await retry.click()
  await expect(retry).toBeHidden({ timeout: 15_000 })
})

test('news editor · both cover previews keep the original colours', async ({ page }) => {
  await loginViaUi(page, ADMIN)
  await page.goto('/studio/news?edit=a-new-name')
  for (const size of ['wide', 'phone']) {
    await expect(page.locator(`.preview-pair [data-size="${size}"] img`)).toHaveCSS('filter', 'none')
  }
})
