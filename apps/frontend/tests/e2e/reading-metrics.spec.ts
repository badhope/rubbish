import { expect, test } from '@playwright/test'
import { ADMIN, loginViaUi } from './helpers'

test('system health · reading metrics are grouped, usable on a narrow screen, and private', async ({ page }) => {
  await loginViaUi(page, ADMIN)
  await page.setViewportSize({ width: 390, height: 844 })
  const fixture = await page.evaluate(async () => {
    const token = JSON.parse(sessionStorage.getItem('rubbish-auth') ?? '{}').state?.token
    const headers = { Authorization: 'Bearer ' + token }
    return (await fetch('/api/inquiries?q=private-local-search', { headers })).status
  })
  expect(fixture).toBe(200)
  await page.goto('/admin/system?section=health&lang=zh')
  const breakdown = page.locator('details').filter({ hasText: '按功能查看接口耗时' })
  await breakdown.locator('summary').click()
  await expect(breakdown.getByRole('rowheader', { name: '质疑' })).toBeVisible()
  await expect(breakdown).not.toContainText('private-local-search')
  await expect(breakdown).not.toContainText('/api/')
  expect(await breakdown.evaluate((el) => el.getBoundingClientRect().right <= innerWidth + 1)).toBe(true)
})
