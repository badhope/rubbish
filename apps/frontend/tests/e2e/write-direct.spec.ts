import { expect, test } from '@playwright/test'

import { ADMIN, loginViaUi, openSubmissionForm } from './helpers'

test.describe('统一创作台', () => {
  test('自由创作默认直发，发布后直接打开公开作品', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    await openSubmissionForm(page)

    const main = page.getByRole('main')
    const title = `E2E 自由创作直发 ${Date.now()}`
    const body = `这是一篇直接发布的自由创作。\n\n没有编辑部排队，写完就与读者见面。${Date.now()}`

    await expect(main.getByRole('button', { name: /自由创作/ })).toHaveAttribute('aria-pressed', 'true')
    await main.getByLabel('标题', { exact: true }).fill(title)
    await main.getByTestId('markdown-editor').locator('textarea').fill(body)
    await main.getByRole('combobox', { name: /^主话题/ }).selectOption({ label: '计算机科学与技术' })
    await main.getByLabel(/^署名/).fill('E2E 作者')
    await main.getByRole('checkbox', { name: /内容由我独立完成.*我已阅读并同意/ }).check()

    await main.getByRole('button', { name: '预览效果', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: '发布前预览' })).toBeVisible()
    await expect(dialog.getByRole('heading', { name: title })).toBeVisible()

    const created = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/submissions',
    )
    await dialog.getByRole('button', { name: '确认发布', exact: true }).click()
    const response = await created
    expect(response.status()).toBe(201)
    const payload = await response.json()
    expect(payload.status).toBe('accepted')
    expect(payload.resource_id).toBeGreaterThan(0)

    await page.waitForURL(new RegExp(`/catalog/${payload.resource_id}(?:[?#]|$)`), {
      timeout: 20_000,
    })
    await expect(page.getByRole('heading', { name: title }).first()).toBeVisible()
    await expect(page.getByText('没有编辑部排队，写完就与读者见面。')).toBeVisible()
  })

  test('云端草稿的空响应晚到时保留已经输入的标题和正文', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    let release!: () => void
    const waitForTyping = new Promise<void>((resolve) => { release = resolve })
    await page.route('**/api/submissions/draft', async (route) => {
      const request = route.request()
      if (request.method() === 'GET') {
        await waitForTyping
        await route.fulfill({ json: { draft: null } })
      } else if (request.method() === 'PUT') {
        await route.fulfill({ json: { draft: request.postDataJSON() } })
      } else {
        await route.continue()
      }
    })
    await page.goto('/write')
    const title = page.getByLabel('标题', { exact: true })
    const body = page.getByTestId('markdown-editor').locator('textarea')
    const saved = page.waitForRequest((r) =>
      r.method() === 'PUT' && new URL(r.url()).pathname === '/api/submissions/draft',
    )
    try {
      await title.fill('网络回来之前写下的标题')
      await body.fill('网络回来之前写下的正文')
    } finally {
      release()
    }
    expect((await saved).postDataJSON()).toMatchObject({
      payload: { title: '网络回来之前写下的标题' },
      body: '网络回来之前写下的正文',
    })
    await expect(title).toHaveValue('网络回来之前写下的标题')
    await expect(body).toHaveValue('网络回来之前写下的正文')
  })

  test('老稿件台入口已收敛到创作工作台，再进单一创作页', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    await page.goto('/studio')
    // Strata (round 11 review): the board names the page; writing has one entry on the overview.
    await expect(page.getByRole('heading', { name: '工作台概览' })).toBeVisible()
    await expect(page.getByRole('link', { name: '写一篇', exact: true }).first()).toHaveAttribute('href', '/write')
    await page.goto('/studio/works')
    await expect(page.getByRole('heading', { name: '我的创作' })).toBeVisible()
  })
})
