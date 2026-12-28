import { expect, test, type Page } from '@playwright/test'
import { primeCookieConsent } from './helpers'

const entry = (url: URL) => /^\/(?:src\/main\.tsx|assets\/index-[\w-]+\.js)$/.test(url.pathname)

test.beforeEach(async ({ page }) => {
  await primeCookieConsent(page)
})

// A browser may request the script again after a failed speculative fetch
// within a single document. Count real top-level navigations, not fetches.
function countDocuments(page: Page) {
  let documents = 0
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents++
  })
  return () => documents
}

test('a failed entry request gets one retry without losing the address', async ({ page }) => {
  const documents = countDocuments(page)
  await page.route(entry, (route) => documents() === 1 ? route.abort('failed') : route.continue())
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
