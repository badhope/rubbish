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

    await page.getByRole('main').getByRole('button', { name: '预览效果', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: '提交前预览' })).toBeVisible()
    await expect(dialog.getByText(title).first()).toBeVisible()

    const created = page.waitForResponse(response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/submissions',
    )
    await dialog.getByRole('button', { name: '确认提交评审', exact: true }).click()
    const submitted = await created
    expect(submitted.ok()).toBeTruthy()
    expect(submitted.request().postDataJSON()).toMatchObject({ type: 'paper', track: 'serious' })
    await expect(page.getByText('已提交评审，可在「我的创作」查看进度')).toBeVisible({ timeout: 20_000 })
    await page.waitForURL(/\/studio\/works(?:[?#]|$)/, { timeout: 20_000 })
    await expect(page.getByText(title, { exact: false })).toBeVisible({ timeout: 20_000 })
  })

  test('荒诞写作可选、预览确认后按 absurd 赛道提交', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    await openSubmissionForm(page)
    const main = page.getByRole('main')
    const absurd = main.getByRole('button', { name: /荒诞写作/ })
    await expect(absurd).toBeVisible()
    await absurd.click()
    await expect(absurd).toHaveAttribute('aria-pressed', 'true')

    const title = `E2E 荒诞写作验收 ${Date.now()}`
    await fillSubmissionWizard(page, {
      title,
      discipline: '计算机科学与技术',
      abstract: '用正经格式论证一个荒诞命题的端到端验收稿。',
      authors: 'E2E 验收员',
      kind: 'absurd',
    })
    await expect(absurd).toHaveAttribute('aria-pressed', 'true')
    await main.getByRole('button', { name: '预览效果', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: '提交前预览' })).toBeVisible()
    await expect(dialog.getByRole('heading', { name: title })).toBeVisible()
    const created = page.waitForResponse(response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/submissions',
    )
    await dialog.getByRole('button', { name: '确认提交评审', exact: true }).click()
    const submitted = await created
    expect(submitted.ok()).toBeTruthy()
    expect(submitted.request().postDataJSON()).toMatchObject({ type: 'paper', track: 'absurd' })
  })
})
