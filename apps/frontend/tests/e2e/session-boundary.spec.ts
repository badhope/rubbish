import { expect, test } from '@playwright/test'
import { ADMIN, loginViaUi } from './helpers'

test('a logout from another tab removes the private screen without reviving a cookie session', async ({ page }) => {
  await loginViaUi(page, ADMIN)
  await page.goto('/me')
  const profile = page.getByRole('button', { name: '查看个人资料卡' })
  await expect(profile).toBeVisible()
  let renewals = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/auth/refresh') renewals++
  })
  const peer = await page.context().newPage()
  await peer.goto('/?lang=zh')
  await peer.evaluate(() => {
    const channel = new BroadcastChannel('rubbish-auth')
    channel.postMessage({ type: 'logout' })
    channel.close()
  })
  await expect(page).toHaveURL((url) => url.pathname === '/login' && url.searchParams.get('redirect') === '/me')
  await expect(profile).toHaveCount(0)
  await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
  expect(renewals).toBe(0)
  await peer.close()
})
