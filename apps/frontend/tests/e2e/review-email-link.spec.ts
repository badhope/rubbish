import { expect, test } from '@playwright/test'
import { ADMIN, dismissOnboarding, primeCookieConsent } from './helpers'

test('从提醒邮件进入互评台并在登录后保留原链接', async ({ page }) => {
  await primeCookieConsent(page)
  await page.goto('/studio/review?tab=assignments')
  const toLogin = page.getByRole('link', { name: '去登录', exact: true })
  const username = page.getByLabel('用户名或邮箱')
  await expect(toLogin.or(username)).toBeVisible()
  if (await toLogin.isVisible()) await toLogin.click()
  await username.fill(ADMIN.username)
  await page.getByLabel('密码', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname.replace(/\/$/, '') === '/studio/review'
    && url.searchParams.get('tab') === 'assignments')
  await dismissOnboarding(page)
  await expect(page.getByRole('heading', { name: /互评台|互评广场|互评工作台/ }).first()).toBeVisible()
  // The original digest has no query parameters. Already signed-in recipients go to the default review board.
  await page.goto('/studio/review')
  await expect(page.getByRole('heading', { name: /互评台|互评广场|互评工作台/ }).first()).toBeVisible()
})
