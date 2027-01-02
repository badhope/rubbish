import { expect, test } from '@playwright/test'
import { ADMIN, loginViaUi } from './helpers'

test.beforeEach(async ({ page }) => {
  await loginViaUi(page, ADMIN)
})

test('个人资料超时后自动恢复，等待时可以进入设置', async ({ page }) => {
  let attempts = 0
  let timeOut!: () => void
  const firstRequest = new Promise<void>((resolve) => { timeOut = resolve })
  await page.route('**/api/me/profile', async (route) => {
    if (++attempts === 1) {
      await firstRequest
      return route.abort('timedout')
    }
    return route.continue()
  })
  await page.goto('/me')
  await expect(page.getByText('正在加载个人资料…')).toBeVisible()
  await page.getByRole('navigation', { name: '我的功能' }).getByRole('button', { name: '设置' }).click()
  await expect(page.getByRole('heading', { name: '账号设置' })).toBeVisible()
  timeOut()
  await expect(page.getByRole('button', { name: '查看个人资料卡' })).toBeVisible({ timeout: 25_000 })
  expect(attempts).toBe(2)
  await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
})

test('个人资料返回后，桌面和手机上的设置按钮仍在原处', async ({ page }) => {
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    let release!: () => void
    const pending = new Promise<void>((resolve) => { release = resolve })
    await page.route('**/api/me/profile', async (route) => {
      await pending
      await route.continue()
    }, { times: 1 })
    await page.goto('/me')
    await expect(page.getByText('正在加载个人资料…')).toBeVisible()
    const settings = page.getByRole('navigation', { name: '我的功能' }).getByRole('button', { name: '设置' })
    const before = await settings.boundingBox()
    if (!before) throw new Error('加载中未找到设置按钮')
    release()
    await expect(page.getByRole('button', { name: '查看个人资料卡' })).toBeVisible()
    await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2)
    await expect(page).toHaveURL(/tab=settings/)
  }
})

test('连续失败时通知深链可用，个人资料可在原页手动重试', async ({ page }) => {
  let attempts = 0
  let analyticsRequests = 0
  await page.route('**/api/me/creator', (route) => {
    analyticsRequests++
    return route.continue()
  })
  await page.route('**/api/me/profile', (route) =>
    ++attempts <= 3
      ? route.fulfill({ status: 503, json: { detail: 'service unavailable' } })
      : route.continue(),
  )
  await page.goto('/me?notifications=1')
  await expect(page).toHaveURL(url => url.pathname === '/messages')
  await expect(page.getByRole('tablist', { name: '消息类型' }).getByRole('tab', { name: /^通知/ })).toHaveAttribute('aria-selected', 'true')
  expect(attempts).toBe(0)
  expect(analyticsRequests).toBe(0)
  await page.goto('/me')
  await expect(page.getByText('个人资料暂时无法加载。')).toBeVisible()
  expect(attempts).toBe(3)
  await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
  await expect(page.getByText('还没有开始写', { exact: true })).toHaveCount(0)
  // 创作数据默认展开。个人资料的三次尝试不应重复请求这份独立的数据。
  const analytics = page.getByRole('region', { name: '创作数据' })
  const toggle = analytics.getByRole('button', { name: /^创作数据/ })
  const report = analytics.getByRole('heading', { name: '从第一篇开始' })
    .or(analytics.getByText(/篇已公开 · 近 30 天/))
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(report).toBeVisible()
  expect(analyticsRequests).toBe(1)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(report).toBeHidden()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(report).toBeVisible()
  await page.getByRole('button', { name: '重试加载资料' }).click()
  await expect(page.getByRole('button', { name: '查看个人资料卡' })).toBeVisible()
  expect(attempts).toBe(4)
  expect(analyticsRequests).toBe(1)
})

test('资料后台刷新失败后保留当前账号的资料卡', async ({ page }) => {
  const card = page.getByRole('button', { name: '查看个人资料卡' })
  await expect(card).toBeVisible()
  await page.route('**/api/me/profile', (route) => route.fulfill({ status: 503, json: {} }))
  await page.clock.setFixedTime(new Date(Date.now() + 120_000))
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('个人资料暂未更新，正在显示上次加载的资料。')).toBeVisible()
  await expect(card).toBeVisible()
  await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
})

test('服务器拒绝访问时收起已经加载的资料', async ({ page }) => {
  const card = page.getByRole('button', { name: '查看个人资料卡' })
  await expect(card).toBeVisible()
  await page.route('**/api/me/profile', (route) => route.fulfill({ status: 403, json: {} }))
  await page.clock.setFixedTime(new Date(Date.now() + 120_000))
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByTestId('problem-dialog')).toBeVisible()
  await expect(card).toHaveCount(0)
})
