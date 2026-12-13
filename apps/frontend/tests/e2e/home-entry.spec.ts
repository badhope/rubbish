import { expect, test } from '@playwright/test'
import { primeCookieConsent } from './helpers'

test.beforeEach(async ({ page }) => {
  await primeCookieConsent(page)
})

const destinations = [
  { label: '全部作品', heading: '作品', track: null, kind: null },
  { label: '实证研究', heading: '实证研究', track: 'paper', kind: 'serious' },
  { label: '荒诞写作', heading: '荒诞写作', track: 'paper', kind: 'absurd' },
  { label: '自由创作', heading: '自由创作', track: 'essay', kind: null },
  { label: '讨论 →', heading: '主题论坛', track: null, kind: null },
]

for (const [name, width] of [['desktop', 1280], ['phone', 390]] as const) {
  test(`home entry · all five destinations respond on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/?lang=zh')
    for (const item of destinations) {
      const link = page.getByRole('navigation', { name: '检索范围' }).getByRole('link', { name: item.label, exact: true })
      await link.click()
      await expect(page).toHaveURL((url) =>
        url.pathname === (item.label === '讨论 →' ? '/forum' : '/catalog') &&
        url.searchParams.get('track') === item.track && url.searchParams.get('kind') === item.kind &&
        !url.searchParams.has('q'))
      await expect(page.getByRole('heading', { level: 1, name: item.heading, exact: true })).toBeVisible()
      await page.goBack()
    }
  })
}

test('home entry · keep the typed term when choosing a work category or discussions', async ({ page }) => {
  for (const item of destinations) {
    await page.goto('/?lang=zh')
    await page.getByRole('searchbox', { name: '检索作品' }).fill('  青年  ')
    await page.getByRole('navigation', { name: '检索范围' }).getByRole('link', { name: item.label, exact: true }).press('Enter')
    const topics = item.label === '讨论 →'
    await expect(page).toHaveURL((url) =>
      url.pathname === (topics ? '/search' : '/catalog') && url.searchParams.get('q') === '青年' &&
      url.searchParams.get('type') === (topics ? 'topics' : null) &&
      url.searchParams.get('track') === item.track && url.searchParams.get('kind') === item.kind)
    await expect(page.getByRole('heading', { level: 1, name: topics ? '检索' : '搜索结果', exact: true })).toBeAttached()
  }
})

test('home entry · refresh and public settings overlap without requesting restricted content', async ({ page }) => {
  await page.addInitScript(() => { document.cookie = 'rubbish_region=restricted; path=/' })
  let resume!: () => void
  const gate = new Promise<void>((resolve) => { resume = resolve })
  const probes: string[] = []
  const content: string[] = []
  page.on('request', (req) => {
    if (/\/api\/(catalog|explore|forum)(\/|\?|$)/.test(req.url())) content.push(req.url())
  })
  await page.route('**/api/auth/refresh', async (route) => {
    probes.push('refresh')
    await gate
    await route.fulfill({ status: 401, json: { detail: 'No session' } })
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
    await expect(page.locator('.home-board, .guest-cover')).toHaveCount(0)
  } finally {
    resume()
  }
  await expect(page.locator('.guest-cover .guest-actions a[href^="/login"]')).toBeVisible()
  await expect(page.locator('.page-opening:visible')).toHaveCount(0)
  expect(content).toEqual([])
  expect(probes).toHaveLength(2)
})

test('home entry · one failed shelf keeps the rest of the page usable', async ({ page }) => {
  let failed = 0
  await page.route('**/api/catalog**', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/catalog' && !url.searchParams.get('track') && url.searchParams.get('page_size') === '8') {
      failed += 1
      return route.fulfill({ status: 500, json: { detail: 'e2e_recent_failure' } })
    }
    return route.continue()
  })

  await page.goto('/?lang=zh')
  await expect(page.getByText('今天的作品没加载出来。')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.home-work-placeholder')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '最近公开的研究', exact: true })).toBeVisible()
  expect(failed).toBeGreaterThan(0)
})
