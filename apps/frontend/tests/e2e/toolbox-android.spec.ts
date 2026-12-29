import { expect, test } from '@playwright/test'
import { primeCookieConsent } from './helpers'

test('安卓版在工具库和详情页均提供官网下载和 GitHub 备用下载', async ({ page }) => {
  await primeCookieConsent(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const filename = 'Rubbish-Android-0.3.3.apk'
  const item = {
    id: 1, slug: 'rubbish-android', name: 'Rubbish 安卓版', category: 'client',
    summary: '阅读论文、投稿和审稿。', caveat: '适用于 Android 8.0 及以上。',
    tags: 'Android,APK', sort_order: 0, used_count: 0, used_by_me: false, discussion: null,
    url: `https://rubbish.argjiemi.cn/assets/android/${filename}`,
    github_download_url: `https://github.com/badhope/si6/releases/download/android-v0.3.3/${filename}`,
  }
  await page.route(url => url.pathname === '/api/toolbox', route => route.fulfill({
    json: { items: [item], categories: [{ key: 'client', label: '客户端', count: 1 }], discussions: [] },
  }))
  await page.route('**/api/toolbox/rubbish-android', route => route.fulfill({
    json: { item, discussions: [], users: [], related: [] },
  }))

  await page.goto('/toolbox')
  const official = page.getByRole('link', { name: '官网下载 APK', exact: true })
  const mirror = page.getByRole('link', { name: 'GitHub 备用下载', exact: true })
  await expect(official).toBeVisible()
  await expect(official).toHaveAttribute('href', item.url)
  await expect(official).toHaveAttribute('download', '')
  await expect(mirror).toHaveAttribute('href', item.github_download_url)

  await page.getByRole('link', { name: item.name, exact: true }).click()
  await expect(page).toHaveURL(/\/toolbox\/rubbish-android$/)
  await expect(page.getByRole('heading', { name: item.name, exact: true })).toBeVisible()
  await expect(official).toHaveAttribute('href', item.url)
  await expect(mirror).toHaveAttribute('href', item.github_download_url)
})
