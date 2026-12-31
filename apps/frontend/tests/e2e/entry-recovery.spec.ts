import { expect, test, type Page } from '@playwright/test'
import { primeCookieConsent } from './helpers'

const entry = (url: URL) => /^\/(?:src\/main\.tsx|assets\/index-[\w-]+\.js)$/.test(url.pathname)

test.beforeEach(async ({ page }) => {
  await primeCookieConsent(page)
})

test('the document is usable before either scripts or styles arrive', async ({ page, baseURL }) => {
  let release!: () => void
  const assets = new Promise<void>(resolve => { release = resolve })
  await page.setViewportSize({ width: 390, height: 844 })
  const origin = new URL(baseURL!).origin
  await page.route(url => url.origin === origin, async route => {
    if (!route.request().isNavigationRequest()) await assets
    await route.continue()
  })
  let built: boolean
  try {
    const response = await page.goto('/?lang=en', { waitUntil: 'commit' })
    // The Vite dev server only serves the generic loading status. A production
    // build served by the backend must already have six usable destinations.
    built = (await response!.text()).includes('src="/assets/index-')
    if (built) {
      const links = page.locator('#boot-splash nav a')
      await expect(links).toHaveCount(6)
      await expect(links.first()).toHaveText(/Advances/)
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      const targets = await links.evaluateAll(nodes => nodes.map(link => {
        const rect = link.getBoundingClientRect()
        const x = rect.x + rect.width / 2
        const y = rect.y + rect.height / 2
        return { x, y, usable: rect.height >= 44 && link.contains(document.elementFromPoint(x, y)) }
      }))
      expect(targets.every(t => t.usable)).toBe(true)
      // A real pointer event, while browser animation frames may still be paused.
      await page.mouse.click(targets[0].x, targets[0].y)
      await page.waitForURL('**/advances', { waitUntil: 'commit', timeout: 5000 })
    } else {
      await expect(page.locator('#initial-opening')).toBeVisible()
    }
  } finally {
    release()
  }
  if (built) await expect(page.locator('.section-scale [data-here]')).toBeVisible()
  else await expect(page.locator('.opening-scale a')).toHaveCount(6)
  await expect(page.locator('#boot-splash')).toHaveCount(0)
})

// A browser may request the script again after a failed speculative fetch
// within a single document. Count real top-level navigations, not fetches.
function countDocuments(page: Page) {
  let documents = 0
  // WebKit can start two requests for a URL with a fragment, and SPA
  // history changes also fire framenavigated. Count successful responses.
  page.on('response', (response) => {
    const request = response.request()
    if (response.ok() && request.isNavigationRequest() && request.frame() === page.mainFrame()) documents++
  })
  return () => documents
}

test('a failed entry request gets one retry without losing the address', async ({ page }) => {
  const documents = countDocuments(page)
  await page.route(entry, (route) => documents() < 2 ? route.abort('failed') : route.continue())
  await page.goto('/?lang=zh#top', { waitUntil: 'commit' })
  await expect.poll(documents).toBe(2)
  await expect(page.getByRole('heading', { name: '科情六处', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\?lang=zh#top$/)
  const budget = await page.evaluate(() => JSON.parse(sessionStorage.getItem('rubbish-preload-guard') || 'null'))
  expect(budget?.n).toBe(1)
})

test('repeated entry failure stops at a working manual retry in English', async ({ page }) => {
  const documents = countDocuments(page)
  await page.route(entry, (route) => route.abort('failed'))
  await page.goto('/?lang=en', { waitUntil: 'commit' })
  await expect.poll(documents).toBe(2)
  const retry = page.getByRole('link', { name: 'Reload page' })
  await expect(retry).toBeVisible()
  await expect(page.getByText('Page failed to load', { exact: true })).toBeVisible()
  // Wait past the auto-retry window to catch a reload loop.
  await page.waitForTimeout(1200)
  expect(documents()).toBe(2)
  await page.unroute(entry)
  await retry.click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(retry).toBeHidden()
  expect(documents()).toBe(3)
})

test('optional announcement and opening lines failures leave the section usable', async ({ page }) => {
  let restored = false
  let announcementRequests = 0
  await page.route((url) => url.pathname === '/api/announcements/active', async (route) => {
    announcementRequests++
    await route.fulfill({ status: 503, json: { detail: 'Temporarily unavailable' } })
  })
  await page.route((url) => url.pathname === '/api/explore/first-lines', async (route) => {
    if (!restored) return route.abort('timedout')
    await route.fulfill({ json: { data: [], total_works: 0, shows_openings: false } })
  })
  // Only the homepage requests announcements. Reach the archive via its
  // actual menu to exercise both requests without reloading the app.
  const announcement = page.waitForResponse((r) =>
    new URL(r.url()).pathname === '/api/announcements/active' && r.status() === 503,
  )
  await page.goto('/?lang=zh')
  await announcement
  await page.getByRole('button', { name: '栏目', exact: true }).click()
  await page.getByRole('navigation', { name: '六个栏目' }).getByRole('link', { name: /^荒诞科学/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: /荒诞科学/ })).toBeVisible()
  const retry = page.getByRole('button', { name: '重新加载作品摘录' })
  await expect(retry).toBeVisible({ timeout: 20_000 })
  expect(announcementRequests).toBeGreaterThan(0)
  await expect(page.getByText('请求没有完成', { exact: true })).toHaveCount(0)
  restored = true
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByText('请求没有完成', { exact: true })).toHaveCount(0)
})
