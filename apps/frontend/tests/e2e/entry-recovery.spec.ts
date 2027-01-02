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

test('the first news link stays usable until the news API is ready', async ({ page }) => {
  let resume!: () => void
  const hold = new Promise<void>(resolve => { resume = resolve })
  let allowSettings!: () => void
  const settings = new Promise<void>(resolve => { allowSettings = resolve })
  await page.route(url => url.pathname === '/api/capabilities', async route => {
    await settings
    await route.continue()
  })
  await page.route(url => url.pathname === '/api/news', async route => {
    await hold
    await route.continue()
  })
  try {
    const response = await page.goto('/?lang=en', { waitUntil: 'commit' })
    const html = await response!.text()
    if (!html.includes('src="/assets/index-')) return
    expect(response!.headers()['cache-control']).toContain('no-store')
    const path = html.match(/data-open-link="news" href="(\/news\/[a-z0-9-]+)"/)?.[1]
    expect(path).toBeTruthy()
    // Force a completed guest session and a still-pending access check.
    await expect(page.locator('.home-waiting[role="status"]')).toBeAttached()
    const initial = page.locator('#boot-splash [data-open-link="news"]')
    await expect(initial).toBeVisible()
    await expect(initial).toHaveAttribute('href', path!)
    allowSettings()
    const link = page.locator('.home-news .first-links a')
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', path!)
  } finally {
    allowSettings()
    resume()
  }
  await expect(page.locator('.news-slide').first()).toBeVisible()
  await expect(page.locator('.home-news .first-links')).toHaveCount(0)
})

test('typing before startup preserves the inquiry, focus and selection', async ({ page }) => {
  let resume!: () => void
  const hold = new Promise<void>(resolve => { resume = resolve })
  await page.route(entry, async route => {
    await hold
    await route.continue()
  })
  const term = '材料 & 2026'
  try {
    const response = await page.goto('/inquiry?lang=zh&q=2025', { waitUntil: 'commit' })
    if (!(await response!.text()).includes('src="/assets/index-')) return
    expect(response!.headers()['cache-control']).toContain('no-store')
    const before = page.locator('#boot-q')
    await expect(before).toHaveValue('2025')
    await before.focus()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText(term)
    await before.evaluate((field: HTMLInputElement) => field.setSelectionRange(1, 3))
  } finally {
    resume()
  }
  await expect(page.locator('#boot-splash')).toHaveCount(0)
  const after = page.locator('#inquiry-q')
  await expect(after).toBeFocused()
  await expect(after).toHaveValue(term)
  await expect(after).toHaveJSProperty('selectionStart', 1)
  await expect(after).toHaveJSProperty('selectionEnd', 3)
  await after.press('Enter')
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe(term)
})

test('an unfinished composition is not cut short by startup', async ({ page }) => {
  let resume!: () => void
  const hold = new Promise<void>(resolve => { resume = resolve })
  await page.route(entry, async route => {
    await hold
    await route.continue()
  })
  try {
    const response = await page.goto('/inquiry', { waitUntil: 'commit' })
    if (!(await response!.text()).includes('src="/assets/index-')) return
    await expect(page.locator('html')).toHaveAttribute('data-palette', /.+/)
    const field = page.locator('#boot-q')
    await field.focus()
    await field.dispatchEvent('compositionstart')
    // Firefox's fill() commits a separate composition. Keep the test composition open
    // until the new search form is attached underneath it.
    await field.evaluate((input: HTMLInputElement) => {
      input.value = 'yan'
      input.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'yan', isComposing: true }))
    })
    resume()
    await expect(page.locator('#inquiry-q')).toBeAttached()
    await expect(field).toBeFocused()
    await field.evaluate((input: HTMLInputElement) => { input.value = '研究' })
    await field.dispatchEvent('compositionend')
  } finally {
    resume()
  }
  await expect(page.locator('#inquiry-q')).toBeFocused()
  await expect(page.locator('#inquiry-q')).toHaveValue('研究')
})

test('a failed entry cannot erase an unfinished search', async ({ page }) => {
  let resume!: () => void
  const hold = new Promise<void>(resolve => { resume = resolve })
  const documents = countDocuments(page)
  await page.route(entry, async route => {
    await hold
    await route.abort('failed')
  })
  try {
    const response = await page.goto('/inquiry', { waitUntil: 'commit' })
    if (!(await response!.text()).includes('src="/assets/index-')) return
    await expect(page.locator('html')).toHaveAttribute('data-palette', /.+/)
    const field = page.locator('#boot-q')
    await field.focus()
    await page.keyboard.insertText('光学')
  } finally {
    resume()
  }
  await expect(page.locator('#boot-splash[data-failed] .boot-status a')).toBeVisible()
  await page.waitForTimeout(1200)
  expect(documents()).toBe(1)
  await expect(page.locator('#boot-q')).toHaveValue('光学')
  await page.locator('#boot-q').press('Enter')
  await page.waitForURL(url => url.pathname === '/inquiry' && url.searchParams.get('q') === '光学', { waitUntil: 'commit' })
})

test.describe('inquiry without scripts', () => {
  test.use({ javaScriptEnabled: false })
  test('public searches work as GETs and do not open private queues', async ({ page }) => {
    const response = await page.goto('/inquiry?lang=en')
    if (!(await response!.text()).includes('src="/assets/index-')) return
    const field = page.getByRole('searchbox', { name: 'Find a paper' })
    await expect(field).toBeVisible()
    const term = '研究 & "引号" <b>'
    await field.fill(term)
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.waitForURL(url => url.pathname === '/inquiry' && url.searchParams.get('q') === term)
    await expect(field).toHaveValue(term)
    await expect(page.locator('[data-open-empty]')).toBeVisible()
    await page.goto('/inquiry?view=mine')
    await expect(page.locator('#boot-splash [data-open-link], #boot-q, [data-open-empty]')).toHaveCount(0)
  })
})

// A browser may request the script again after a failed speculative fetch
// within a single document. Count real top-level navigations, not fetches.
function countDocuments(page: Page) {
  let documents = 0
  // WebKit can start two requests for a URL with a fragment, and SPA
  // history changes also fire framenavigated. Count top-level documents only.
  page.on('response', (response) => {
    const request = response.request()
    if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return
    // After unroute(), Firefox can reload by revalidating the cached HTML.
    if (response.ok() || response.status() === 304) documents++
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
  const response = await page.goto('/?lang=en', { waitUntil: 'commit' })
  const built = (await response!.text()).includes('src="/assets/index-')
  await expect.poll(documents).toBe(2)
  const retry = page.getByRole('link', { name: 'Reload page' })
  await expect(retry).toBeVisible()
  await expect(page.getByText('Page failed to load', { exact: true })).toBeVisible()
  if (built) {
    const links = page.locator('#boot-splash nav a')
    await expect(links).toHaveCount(6)
    await expect(links.first()).toBeVisible()
    await expect(links.first()).toHaveAttribute('href', '/advances')
    await expect(page.locator('#boot-splash a[href="/catalog"]')).toBeVisible()
  }
  // Wait past the auto-retry window to catch a reload loop.
  await page.waitForTimeout(1200)
  expect(documents()).toBe(2)
  await page.unroute(entry)
  await retry.click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(retry).toBeHidden()
  expect(documents()).toBe(3)
})

// Keep the 850 ms retry from racing the test on a slow CI worker.
async function pauseRetryClock(page: Page) {
  const now = new Date('2026-12-01T09:00:00Z')
  await page.clock.install({ time: now })
  await page.clock.pauseAt(new Date(now.getTime() + 60_000))
}

test('a keyboard user can follow a public link when the entry fails', async ({ page }) => {
  const documents = countDocuments(page)
  await pauseRetryClock(page)
  await page.route(entry, route => route.abort('failed'))
  const response = await page.goto('/?lang=zh', { waitUntil: 'commit' })
  if (!(await response!.text()).includes('src="/assets/index-')) return

  const first = page.locator('#boot-splash[data-failed] nav a').first()
  await first.focus()
  await page.clock.fastForward(1500)
  await expect(first).toBeFocused()
  expect(documents()).toBe(1)
  await first.press('Enter')
  await page.waitForURL('**/advances', { waitUntil: 'commit' })
  // The section has no interactive opening. Its original manual retry still works.
  await expect(page.locator('#initial-opening[data-failed] #opening-retry')).toBeVisible()
})

test('starting a search during entry recovery cancels the queued reload', async ({ page }) => {
  const documents = countDocuments(page)
  await pauseRetryClock(page)
  await page.route(entry, route => route.abort('failed'))
  const response = await page.goto('/inquiry?lang=en', { waitUntil: 'commit' })
  if (!(await response!.text()).includes('src="/assets/index-')) return

  await expect(page.locator('#boot-splash[data-failed] .boot-status a')).toBeVisible()
  const field = page.getByRole('searchbox', { name: 'Find a paper' })
  await field.fill('研究 & science')
  await page.clock.fastForward(1500)
  expect(documents()).toBe(1)
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('研究 & science')
  expect(await page.evaluate(() => sessionStorage.getItem('rubbish-preload-guard'))).toBeNull()
  await field.press('Enter')
  await page.waitForURL(url => url.pathname === '/inquiry' &&
    url.searchParams.get('lang') === 'en' && url.searchParams.get('q') === '研究 & science', { waitUntil: 'commit' })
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
