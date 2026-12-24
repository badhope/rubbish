import { expect, test, type Page } from '@playwright/test'

import { primeCookieConsent } from './helpers'

const book = {
  id: 1,
  slug: 'yongle-dadian',
  title: '永乐大典',
  subtitle: '数字重刊',
  author: '佚名 · Rubbish 书库重刊',
  category: '古籍与文学',
  summary: '以《永乐大典》的编次体例重排的一部文学性仿古在线书：九类六百条「西器东源」条目。',
  description: '第一段介绍成书与体例。\n\n第二段说明怎么读。',
  meta: '600 条 · 九类 · 60 事年表',
  highlights: '总目星图\n六百条影印叶\n六十年表\n流散十二记',
  accent: 'indigo',
  reader_url: '/book-reader/yongle-dadian/',
  source_url: 'https://github.com/badhope/yongle-dadian',
  is_featured: true,
  sort_order: 1,
  is_active: true,
}

async function mockBooks(page: Page) {
  await page.route('**/api/books', (route) =>
    route.fulfill({
      status: 200,
      json: {
        items: [book],
        categories: [{ key: '古籍与文学', label: '古籍与文学', count: 1 }],
        total: 1,
      },
    }),
  )
  await page.route('**/api/books/yongle-dadian', (route) =>
    route.fulfill({ status: 200, json: { item: book, related: [] } }),
  )
}

test.describe('在线书库', () => {
  test.beforeEach(async ({ page }) => {
    await primeCookieConsent(page)
    await mockBooks(page)
  })

  test('顶栏书库入口可达，首页展示首册与自托管阅读地址', async ({ page }) => {
    await page.goto('/')
    await page.locator('header').getByRole('link', { name: '书库', exact: true }).click()
    await expect(page).toHaveURL(/\/books$/)
    await expect(page.getByRole('heading', { name: '书库', exact: true }).first()).toBeVisible()
    await expect(page.getByText('一册一席，坐下便读')).toBeVisible()
    const readLink = page.getByRole('link', { name: /翻开全书/ })
    await expect(readLink).toHaveAttribute('href', '/book-reader/yongle-dadian/')
  })

  test('书目详情独立成页并展示简介与全书入口', async ({ page }) => {
    await page.goto('/books/yongle-dadian')
    await expect(page.getByRole('heading', { name: /永乐大典/ }).first()).toBeVisible()
    await expect(page.getByText('数字重刊').first()).toBeVisible()
    await expect(page.getByRole('link', { name: /翻开全书/ }).first()).toHaveAttribute(
      'href',
      '/book-reader/yongle-dadian/',
    )
  })

  test('手机端在页脚能找到书库入口', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const entry = page
      .locator('.site-footer')
      .getByRole('link', { name: '书库', exact: true })
      .first()
    await entry.scrollIntoViewIfNeeded()
    await expect(entry).toBeVisible()
    await expect(entry).toHaveAttribute('href', '/books')
  })
})
