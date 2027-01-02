import { expect, test, type Page } from '@playwright/test'

import { ADMIN, fillSubmissionWizard, loginViaUi, openSubmissionForm } from './helpers'

test.describe('统一创作台', () => {
  async function prepareDirectDraft(page: Page) {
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
    return { title, dialog }
  }

  for (const interrupted of [false, true]) {
    test(`研究长文的原文件${interrupted ? '中断后从我的创作补传' : '随定稿提交'}，不覆盖正文或重复投稿`, async ({ page }) => {
      await loginViaUi(page, ADMIN)
      await openSubmissionForm(page)
      const main = page.getByRole('main')
      const title = `原件补传回归 ${Date.now()}`
      const file = {
        name: 'source.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from('# 原文件\n\n这是尚未修改的原文件。'),
      }
      const editor = main.getByTestId('markdown-editor').locator('textarea')
      await main.locator('input[type=file]').first().setInputFiles(file)
      await expect(editor).toHaveValue(/尚未修改的原文件/)
      await fillSubmissionWizard(page, {
        title, discipline: '计算机科学与技术', abstract: '初稿原件与正式定稿的对照。', authors: 'E2E 作者',
      })
      const finalText = await editor.inputValue()
      const writes: string[] = []
      page.on('request', request => {
        const path = new URL(request.url()).pathname
        if (request.method() !== 'GET' && /^\/api\/submissions(?:$|\/\d+\/)/.test(path)) {
          writes.push(`${request.method()} ${path}`)
        }
      })
      if (interrupted) {
        await page.route('**/api/submissions/*/versions/1/file', route => route.abort('failed'), { times: 1 })
      }
      await main.getByRole('button', { name: '预览效果', exact: true }).click()
      const created = page.waitForResponse(r => r.request().method() === 'POST' &&
        new URL(r.url()).pathname === '/api/submissions')
      await page.getByRole('dialog').getByRole('button', { name: '确认提交评审' }).click()
      const post = await created
      expect(post.status()).toBe(201)
      expect(post.request().postDataJSON().body_markdown).toBe(finalText.trim())
      const id = (await post.json()).id
      const target = `/api/submissions/${id}/versions/1/file`
      await page.waitForURL(/\/studio\/works/)
      if (interrupted) {
        await expect(page).toHaveURL(url => url.searchParams.get('submission') === String(id))
        await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
        await expect(page.getByRole('dialog').getByRole('heading', { name: title })).toBeVisible()
        const retry = page.getByRole('dialog').getByLabel(/补传原文件/)
        await expect(retry).toBeAttached()
        const saved = page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === target)
        await retry.setInputFiles(file)
        expect((await saved).status()).toBe(200)
      }
      expect(writes).toEqual(['POST /api/submissions', `PUT ${target}`, ...(interrupted ? [`PUT ${target}`] : [])])
      const saved = await page.evaluate(async id => {
        const token = JSON.parse(sessionStorage.getItem('rubbish-auth') ?? '{}')?.state?.token
        const headers = { Authorization: `Bearer ${token}` }
        const md = await fetch(`/api/submissions/${id}/markdown`, { headers })
        const original = await fetch(`/api/submissions/${id}/versions/1/file`, { headers })
        return { body: (await md.json()).content, source: await original.text() }
      }, id)
      // The asynchronous Word rebuild may have prepended the journal masthead.
      // In either state the complete edited text and the raw source must be intact.
      const header = `# ${title}\n\n## 摘要\n\n初稿原件与正式定稿的对照。\n\n`
      expect([finalText.trim(), header + finalText.trim()]).toContain(saved.body.trim())
      expect(saved.source).toBe(file.buffer.toString())
    })
  }

  test('自由创作默认直发，发布后直接打开公开作品', async ({ page }) => {
    const { title, dialog } = await prepareDirectDraft(page)

    // Publishing used to invalidate the draft twice, just as it was being removed.
    // A network change on either stale GET then covered the published work.
    let staleReads = 0
    await page.route('**/api/submissions/draft', async route => {
      if (route.request().method() !== 'GET') return route.continue()
      staleReads += 1
      return route.abort('internetdisconnected')
    })
    const cleaned = page.waitForResponse(r =>
      r.request().method() === 'DELETE' && new URL(r.url()).pathname === '/api/submissions/draft',
    )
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
    expect((await cleaned).ok()).toBe(true)
    expect(staleReads).toBe(0)

    await page.waitForURL(new RegExp(`/catalog/${payload.resource_id}(?:[?#]|$)`), {
      timeout: 20_000,
    })
    await expect(page.getByRole('heading', { name: title }).first()).toBeVisible()
    await expect(page.getByText('没有编辑部排队，写完就与读者见面。')).toBeVisible()
    await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
  })

  test('云端草稿读取暂时失败可原地重试，保留新输入', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    let offline = true
    await page.route('**/api/submissions/draft', async route => {
      if (route.request().method() !== 'GET') return route.continue()
      if (offline) return route.abort('internetdisconnected')
      return route.fulfill({ json: { draft: null } })
    })
    await openSubmissionForm(page)
    const retry = page.getByRole('button', { name: '重试读取云端草稿' })
    await expect(retry).toBeVisible()
    await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
    const title = page.getByRole('main').getByLabel('标题', { exact: true })
    await title.fill('断网时写的新标题')
    offline = false
    await retry.click()
    await expect(retry).toHaveCount(0)
    await expect(title).toHaveValue('断网时写的新标题')
    await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
  })

  test('发布成功后清理草稿失败只提示清理状态', async ({ page }) => {
    const { title, dialog } = await prepareDirectDraft(page)
    await page.route('**/api/submissions/draft', route =>
      route.request().method() === 'DELETE' ? route.abort('internetdisconnected') : route.continue())
    await dialog.getByRole('button', { name: '确认发布', exact: true }).click()
    await expect(page.getByText('投稿已成功，云端草稿清理未确认，无需重复提交。')).toBeVisible()
    await page.waitForURL(/\/catalog\/\d+/)
    await expect(page.getByRole('heading', { name: title }).first()).toBeVisible()
    await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
  })

  test('直发回执丢失后重试返回原作品，不重复发布', async ({ page }) => {
    const { title, dialog } = await prepareDirectDraft(page)
    const receipts: Array<{ key: string | undefined; id: number; resource: number; xp: number }> = []
    await page.route('**/api/submissions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      const response = await route.fetch()
      expect(response.status()).toBe(201)
      const data = await response.json()
      receipts.push({
        key: route.request().headers()['idempotency-key'], id: data.id,
        resource: data.resource_id, xp: data.xp_awarded,
      })
      if (receipts.length === 1) return route.abort('failed')
      await route.fulfill({ response })
    })
    await dialog.getByRole('button', { name: '确认发布', exact: true }).click()
    const notice = page.getByRole('alert').filter({ hasText: '暂未收到提交结果' })
    await expect(notice).toBeVisible({ timeout: 20_000 })
    await expect(notice.getByRole('link')).toHaveAttribute('href', '/studio/works')
    await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
    expect(receipts).toHaveLength(1)
    await page.getByRole('main').getByRole('button', { name: '预览效果', exact: true }).click()
    await dialog.getByRole('button', { name: '确认发布', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/catalog/' + receipts[0].resource)
    await expect(page.getByRole('heading', { name: title }).first()).toBeVisible()
    expect(receipts).toHaveLength(2)
    expect(receipts[0].key).toMatch(/^[a-f0-9]{32}$/)
    expect(receipts[1]).toEqual({ ...receipts[0], xp: 0 })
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
