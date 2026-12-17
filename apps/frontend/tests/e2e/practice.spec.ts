import { expect, test } from '@playwright/test'
import { primeCookieConsent } from './helpers'

test.describe('题小星站内刷题', () => {
  test('在 /practice/ 独立成站，深链可直达，缺失资源返回真 404', async ({
    page,
    request,
  }) => {
    await primeCookieConsent(page)

    await page.goto('/practice/')
    await expect(page).toHaveTitle(/题小星/)
    await expect(page.locator('.home-title')).toContainText('找题的路')

    // 深链不能掉进 Rubbish 的 SPA 壳，也不能 404。
    await page.goto('/practice/catalog')
    await expect(page.locator('.page-title')).toContainText('最后挑题库')
    await expect(page.getByPlaceholder('直接搜题库、考试或考点')).toBeVisible()

    const missing = await request.get('/practice/assets/not-exist-123.js')
    expect(missing.status()).toBe(404)

    const manifest = await request.get('/practice/manifest.webmanifest')
    expect(manifest.status()).toBe(200)
    const icon = await request.get('/practice/icons/icon-192.png')
    expect(icon.status()).toBe(200)
  })

  test('工具库刷题分类以站内主卡呈现题小星，不重复铺卡片', async ({ page }) => {
    await primeCookieConsent(page)
    const tixing = {
      id: 99,
      slug: 'tixing',
      name: '题小星 · 离线题库',
      url: '/practice/',
      category: 'practice',
      summary: '离线题库',
      caveat: '记录只保存在本机浏览器。',
      tags: '刷题,离线',
      sort_order: 0,
      used_count: 0,
      used_by_me: false,
      discussion: null,
    }
    const leetcode = {
      id: 100,
      slug: 'leetcode-cn',
      name: '力扣 LeetCode 中国站',
      url: 'https://leetcode.cn/',
      category: 'practice',
      summary: '分级题单。',
      caveat: '会员权益另计。',
      tags: '刷题,算法',
      sort_order: 1,
      used_count: 0,
      used_by_me: false,
      discussion: null,
    }
    await page.route(
      (url) => url.pathname === '/api/toolbox',
      (route) =>
        route.fulfill({
          json: {
            items: [tixing, leetcode],
            categories: [{ key: 'practice', label: '刷题', count: 2 }],
            discussions: [],
          },
        }),
    )

    await page.goto('/toolbox?category=practice')
    const banner = page.locator('.practice-banner')
    await expect(banner).toBeVisible()
    await expect(banner.getByRole('heading', { name: '题小星' })).toBeVisible()
    const open = banner.getByRole('link', { name: '打开题小星' })
    await expect(open).toHaveAttribute('href', '/practice/')
    await expect(open).not.toHaveAttribute('target', /_blank/)

    // 站内主卡已经讲清题小星，下面的清单不再重复一张同名卡。
    await expect(
      page.locator('ul').getByRole('link', { name: '题小星 · 离线题库', exact: true }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: '力扣 LeetCode 中国站', exact: true }),
    ).toBeVisible()

    await open.click()
    await expect(page).toHaveURL(/\/practice\/$/)
    await expect(page.locator('.home-title')).toContainText('找题的路')
  })

  test('题小星详情页的站内按钮直接开始刷题', async ({ page }) => {
    await primeCookieConsent(page)
    const tixing = {
      id: 99,
      slug: 'tixing',
      name: '题小星 · 离线题库',
      url: '/practice/',
      category: 'practice',
      summary: '离线题库。',
      caveat: '记录只保存在本机浏览器。',
      tags: '刷题,离线',
      sort_order: 0,
      used_count: 0,
      used_by_me: false,
      discussion: null,
    }
    await page.route(
      (url) => url.pathname === '/api/toolbox/tixing',
      (route) =>
        route.fulfill({ json: { item: tixing, discussions: [], users: [], related: [] } }),
    )
    await page.goto('/toolbox/tixing')
    const start = page.getByRole('link', { name: '开始刷题' })
    await expect(start).toHaveAttribute('href', '/practice/')
    await expect(start).not.toHaveAttribute('target', /_blank/)
  })
})