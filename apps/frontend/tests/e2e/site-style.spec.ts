import { expect, test } from '@playwright/test'
import { primeCookieConsent } from './helpers'

test.beforeEach(async ({ page }) => {
  await primeCookieConsent(page)
})

const style = () => document.documentElement.dataset.palette

test('site style · green is the default and the chosen brightness persists', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/catalog?lang=zh')
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-palette', 'jade')
  await expect(html).not.toHaveClass(/\bdark\b/)
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull()
  const appearance = page.getByRole('button', { name: /^外观设置/ })
  await appearance.click()
  await page.getByRole('menuitem', { name: '暗色' }).click()
  await expect(html).toHaveClass(/\bdark\b/)
  await page.goto('/forum?lang=zh')
  await expect(html).toHaveAttribute('data-palette', 'jade')
  await expect(html).toHaveClass(/\bdark\b/)
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark')
  await appearance.click()
  await page.getByRole('menuitem', { name: '跟随系统' }).click()
  await expect(html).not.toHaveClass(/\bdark\b/)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveClass(/\bdark\b/)
  await appearance.click()
  await page.getByRole('menuitem', { name: '亮色' }).click()
  await expect(html).not.toHaveClass(/\bdark\b/)
})

test('site style · boot restores the saved brightness and clears a retired palette', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('palette', 'plain')
    localStorage.setItem('theme', 'dark')
  })
  await page.route('**/src/main.tsx*', (route) => route.abort())
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  expect(await page.evaluate(style)).toBe('jade')
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  expect(await page.evaluate(() => localStorage.getItem('palette'))).toBeNull()
})

for (const [name, width] of [['desktop', 1280], ['phone', 390]] as const) {
  test(`site frame · every public page opens with one board and one title on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['/', '/catalog', '/catalog?track=paper&kind=serious', '/search?q=E2E', '/forum', '/issues', '/explore', '/tags', '/guide', '/about', '/status', '/levels', '/login', '/register', '/forgot-password']) {
      await page.goto(path)
      await expect(page.getByRole('banner')).toHaveCount(1)
      // The homepage opens with the instrument and the name; every other page with the title area under the bar.
      await expect(page.locator(path === '/' ? '.opening' : '.masthead')).toHaveCount(1)
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main')].some((el) => { el.scrollLeft = 99; const moved = el.scrollLeft > 0; el.scrollLeft = 0; return moved }))
      expect(overflow, path).toBe(false)
    }
  })
}

test('site response · a scope answers before its list does, and the last tap wins', async ({ page }) => {
  await page.goto('/catalog?track=paper&kind=serious&lang=zh')
  await expect(page.locator('.result-count')).toContainText('篇')
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  await page.route((url) => url.pathname === '/api/catalog', async (route) => { await gate; await route.continue() })
  const scope = (name: RegExp) => page.getByRole('navigation', { name: '检索范围' }).getByRole('button', { name })
  await scope(/荒诞写作/).click()
  await expect(scope(/荒诞写作/)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.result-list')).toHaveAttribute('aria-busy', 'true')
  await expect(page.locator('.result-count')).toHaveText('正在更新…')
  await scope(/自由创作/).click()
  await expect(scope(/自由创作/)).toHaveAttribute('aria-pressed', 'true')
  release()
  await expect(page.locator('.result-list')).toHaveAttribute('aria-busy', 'false')
  await expect(page).toHaveURL(/track=essay/)
})
