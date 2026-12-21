import { expect, test } from '@playwright/test'
import { primeCookieConsent } from './helpers'

test.describe('Rubbish 刷题站内模块', () => {
  test('并入主站 SPA：保留主站壳层，深链可直达，旧静态资源返回真 404', async ({
    page,
    request,
  }) => {
    await primeCookieConsent(page)

    await page.goto('/practice/')
    await expect(page).toHaveTitle(/Rubbish 刷题/)
    await expect(page.locator('.site-nav')).toBeVisible()
    await expect(page.locator('.tx-root .tx-tabs')).toBeVisible()
    await expect(page.locator('.home-title')).toContainText('找题的路')

    // 深链仍落在主站壳里，由刷题模块内部路由渲染。
    await page.goto('/practice/catalog')
    await expect(page.locator('.site-nav')).toBeVisible()
    await expect(page.locator('.tx-root .page-title')).toContainText('最后挑题库')
    await expect(page.getByPlaceholder('直接搜题库、考试或考点')).toBeVisible()

    const missing = await request.get('/practice/assets/not-exist-123.js')
    expect(missing.status()).toBe(404)
  })

  test('工具库刷题分类以站内主卡呈现 Rubbish 刷题，不重复铺卡片', async ({ page }) => {
    await primeCookieConsent(page)
    const tixing = {
      id: 99,
      slug: 'tixing',
      name: 'Rubbish 刷题 · 离线题库',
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
    await expect(banner.getByRole('heading', { name: 'Rubbish 刷题' })).toBeVisible()
    const open = banner.getByRole('link', { name: '打开 Rubbish 刷题' })
    await expect(open).toHaveAttribute('href', /\/practice\/?$/)
    await expect(open).not.toHaveAttribute('target', /_blank/)

    // 站内主卡已经讲清刷题模块，下面的清单不再重复一张同名卡。
    await expect(
      page.locator('ul').getByRole('link', { name: 'Rubbish 刷题 · 离线题库', exact: true }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: '力扣 LeetCode 中国站', exact: true }),
    ).toBeVisible()

    await open.click()
    await expect(page).toHaveURL(/\/practice\/?$/)
    await expect(page.locator('.home-title')).toContainText('找题的路')
  })

  test('顶栏、首页、手机抽屉与全部功能页都给出 Rubbish 刷题入口', async ({ page }) => {
    await primeCookieConsent(page)
    await page.setViewportSize({ width: 1440, height: 900 })

    // 桌面顶栏：位于工具库之后，站内路由跳到 Rubbish 刷题。
    await page.goto('/more')
    const desktopEntry = page
      .locator('.site-nav')
      .getByRole('link', { name: '刷题', exact: true })
    await expect(desktopEntry).toHaveAttribute('href', /\/practice\/?$/)

    // 首页：首页栏目多，刷题有独立的窄带入口，且直接可达。
    await page.goto('/')
    const homeEntry = page.locator('.home-practice-entry')
    await expect(homeEntry).toBeVisible()
    await expect(homeEntry).toHaveAttribute('href', /\/practice\/?$/)
    await expect(homeEntry).toContainText('Rubbish 刷题')

    // 全部功能：搜索「刷题」可以直接找到。
    await page.goto('/more')
    await page.getByLabel('筛选功能').fill('刷题')
    const moreEntry = page.locator('.more-layers').getByRole('link', { name: '刷题', exact: true })
    await expect(moreEntry).toHaveAttribute('href', /\/practice\/?$/)
    await expect(page.getByText('Rubbish 刷题 · 离线题库', { exact: true })).toBeVisible()

    // 手机端：打开导航抽屉，主导航里直接有刷题。
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await page.getByRole('button', { name: '打开导航' }).click()
    const mobileEntry = page
      .locator('#mobile-navigation-drawer')
      .getByRole('link', { name: '刷题', exact: true })
    await expect(mobileEntry).toBeVisible()
    await expect(mobileEntry).toHaveAttribute('href', /\/practice\/?$/)
    await mobileEntry.click()
    await expect(page).toHaveURL(/\/practice\/?$/)
    await expect(page.locator('.home-title')).toContainText('找题的路')
  })

  test('Rubbish 刷题详情页的站内按钮直接开始刷题', async ({ page }) => {
    await primeCookieConsent(page)
    const tixing = {
      id: 99,
      slug: 'tixing',
      name: 'Rubbish 刷题 · 离线题库',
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
    await expect(start).toHaveAttribute('href', /\/practice\/?$/)
    await expect(start).not.toHaveAttribute('target', /_blank/)
    await start.click()
    await expect(page).toHaveURL(/\/practice\/?$/)
    await expect(page.locator('.tx-root .tx-tabs')).toBeVisible()
  })
})