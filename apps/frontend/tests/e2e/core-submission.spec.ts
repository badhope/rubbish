import { expect, test } from '@playwright/test'

import {
  ADMIN,
  fillSubmissionWizard,
  loginViaUi,
  openSubmissionForm,
} from './helpers'

test.describe('作者投稿主链路', () => {
  test('新建研究长文提交评审后落库并回到我的创作可见', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    await page.goto('/studio/works')
    await expect(page.getByRole('heading', { name: '我的创作', exact: true })).toBeVisible()

    const title = `E2E 链路验收 ${Date.now()}`
    await openSubmissionForm(page)
    await fillSubmissionWizard(page, {
      title,
      discipline: '计算机科学与技术',
      abstract: '这是一条端到端验收投稿，用于验证提交、落库与列表刷新。',
      authors: 'E2E 验收员',
    })

    const created = page.waitForResponse(response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/submissions',
    )
    await page.getByRole('main').getByRole('button', { name: '提交评审', exact: true }).click()
    expect((await created).ok()).toBeTruthy()
    await expect(page.getByText('已提交评审，可在创作工作台查看进度')).toBeVisible({ timeout: 20_000 })
    await page.waitForURL(/\/studio\/works(?:[?#]|$)/, { timeout: 20_000 })
    await expect(page.getByText(title, { exact: false })).toBeVisible({ timeout: 20_000 })
  })
})
