import { expect, test } from '@playwright/test'
import { ADMIN, loginViaUi, primeCookieConsent } from './helpers'

test.beforeEach(async ({ page }) => {
  await primeCookieConsent(page)
})

for (const [name, width] of [['desktop', 1280], ['phone', 390]] as const) {
  test(`small questions · entry and template stay usable on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/small-questions?lang=zh')

    await expect(page.getByRole('heading', { level: 1, name: '小问题', exact: true })).toBeVisible()
    await expect(page.getByLabel('问一个问题')).toBeVisible()
    await expect(page.getByRole('heading', { name: '一篇小问题怎么写' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '还没人回答' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '问题摊' })).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
  })
}

test('small questions · one-line question opens a prefilled question editor', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/small-questions?lang=zh')

  await page.getByLabel('问一个问题').fill('为什么夜里的实验更容易失败？')
  await page.getByRole('button', { name: '去问' }).click()

  await expect(page).toHaveURL((url) => {
    return (
      url.pathname === '/forum' &&
      url.searchParams.get('compose') === '1' &&
      url.searchParams.get('kind') === 'question' &&
      url.searchParams.get('ask') === '为什么夜里的实验更容易失败？'
    )
  })
  await expect(page.getByText('新问题', { exact: true })).toBeVisible()
  await expect(page.getByLabel('主题帖标题')).toHaveValue('为什么夜里的实验更容易失败？')
  await expect(page.getByRole('button', { name: '发布问题' })).toBeVisible()
})

test('small questions · one-click want marks the question without opening it', async ({ page }) => {
  await loginViaUi(page, ADMIN)
  const title = `E2E 同问检查 ${Date.now()}`
  const status = await page.evaluate(async (questionTitle) => {
    const raw = window.sessionStorage.getItem('rubbish-auth')
    const token = raw ? JSON.parse(raw)?.state?.token : null
    const res = await fetch('/api/forum/topics', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        kind: 'question',
        title: questionTitle,
        body: '这是一个用于验证列表同问按钮的测试问题。',
      }),
    })
    return res.status
  }, title)
  expect(status).toBeLessThan(300)

  await page.goto('/small-questions?lang=zh')
  const row = page.locator('[data-testid="small-question-open-list"] > div').filter({ hasText: title })
  await expect(row).toBeVisible()
  const want = row.getByRole('button', { name: '同问这个问题' })
  await expect(want).toHaveAttribute('aria-pressed', 'false')
  await want.click()
  await expect(row.getByRole('button', { name: '取消同问' })).toHaveAttribute('aria-pressed', 'true')
  await expect(row.getByText('1', { exact: true })).toBeVisible()

  const claim = row.getByRole('button', { name: '认领这个问题，试着写一篇' })
  await expect(claim).toHaveAttribute('aria-pressed', 'false')
  await claim.click()
  await expect(row.getByRole('button', { name: '取消认领' })).toHaveAttribute('aria-pressed', 'true')

  await page.setViewportSize({ width: 390, height: 900 })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})

test('small questions · question stall can shuffle its six seeds', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/small-questions?lang=zh')

  const first = page.locator('.seed-batch a').first()
  const before = await first.innerText()
  await page.getByRole('button', { name: '换一批' }).click()
  await expect(page.locator('.seed-batch a').first()).not.toHaveText(before)
})

test('small questions · evidence action opens the answer editor with a prefix', async ({ page }) => {
  await loginViaUi(page, ADMIN)
  const title = `E2E 补证据检查 ${Date.now()}`
  const id = await page.evaluate(async (questionTitle) => {
    const raw = window.sessionStorage.getItem('rubbish-auth')
    const token = raw ? JSON.parse(raw)?.state?.token : null
    const res = await fetch('/api/forum/topics', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        kind: 'question',
        title: questionTitle,
        body: '这是一个用于验证补证据入口的测试问题。',
      }),
    })
    return res.ok ? (await res.json()).id : 0
  }, title)
  expect(id).toBeGreaterThan(0)

  await page.goto(`/forum/${id}?lang=zh`)
  await page.getByRole('button', { name: '补一条证据' }).click()
  await expect(page.locator('#topic-reply-composer')).toBeVisible()
  await expect(page.getByLabel('回复这个主题帖')).toContainText('补一条证据：')
})

test('small questions · a question can become a prefilled article draft', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await loginViaUi(page, ADMIN)
  const title = `E2E 写成一篇检查 ${Date.now()}`
  const id = await page.evaluate(async (questionTitle) => {
    const raw = window.sessionStorage.getItem('rubbish-auth')
    const token = raw ? JSON.parse(raw)?.state?.token : null
    const res = await fetch('/api/forum/topics', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        kind: 'question',
        title: questionTitle,
        body: '这是一个用于验证问题长成文章的测试问题。',
      }),
    })
    return res.ok ? (await res.json()).id : 0
  }, title)
  expect(id).toBeGreaterThan(0)

  await page.goto(`/forum/${id}?lang=zh`)
  await page.getByTestId('question-write-article').click()

  await expect(page).toHaveURL((url) => {
    return (
      url.pathname === '/submissions/new' &&
      url.searchParams.get('from_question') === String(id)
    )
  })
  await expect(page.getByRole('heading', { name: '写一篇' })).toBeVisible()
  await expect(page.getByText('标题、正文骨架和「小问题」标签已带入；下面可以直接接着写。')).toBeVisible()
  const bodyEditor = page.getByTestId('wizard-body-editor').locator('textarea')
  await expect(bodyEditor).toHaveValue(/## 一句话回答/)
  expect(await bodyEditor.inputValue()).toContain(`[${title}](/forum/${id})`)

  await page.getByRole('button', { name: '下一步', exact: true }).click()
  await expect(page.getByLabel(/^标题/)).toHaveValue(title)
  await expect(page.getByLabel('目录标签（选填，逗号分隔）')).toHaveValue(/小问题/)
})

test('small questions · question prefill never overwrites an existing cloud draft', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await loginViaUi(page, ADMIN)
  const questionTitle = `E2E 草稿保护检查 ${Date.now()}`
  const id = await page.evaluate(async (title) => {
    const raw = window.sessionStorage.getItem('rubbish-auth')
    const token = raw ? JSON.parse(raw)?.state?.token : null
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }
    await fetch('/api/submissions/draft', { method: 'DELETE', headers })
    await fetch('/api/submissions/draft', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        payload: { title: '旧草稿标题', abstract: '旧草稿开头', keywords: '', tags: '' },
        body: '旧草稿正文，不能被问题骨架悄悄盖掉。',
      }),
    })
    const res = await fetch('/api/forum/topics', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        kind: 'question',
        title,
        body: '这是一个用于验证云端草稿保护的测试问题。',
      }),
    })
    return res.ok ? (await res.json()).id : 0
  }, questionTitle)
  expect(id).toBeGreaterThan(0)

  await page.goto(`/submissions/new?from_question=${id}&lang=zh`)
  await expect(page.getByText(/你有一份未完成草稿，已先保留/)).toBeVisible()
  await page.getByRole('button', { name: '下一步', exact: true }).click()
  await expect(page.getByLabel(/^标题/)).toHaveValue('旧草稿标题')

  await page.getByRole('button', { name: '用问题骨架替换标题与正文' }).click()
  await expect(page.getByLabel(/^标题/)).toHaveValue(questionTitle)
  await expect(page.getByLabel('目录标签（选填，逗号分隔）')).toHaveValue(/小问题/)

  await page.evaluate(async () => {
    const raw = window.sessionStorage.getItem('rubbish-auth')
    const token = raw ? JSON.parse(raw)?.state?.token : null
    await fetch('/api/submissions/draft', {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  })
})

test('small questions · English copy keeps the same entry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/small-questions?lang=en')
  await expect(page.getByRole('heading', { level: 1, name: 'Small questions', exact: true })).toBeVisible()
  await expect(page.getByLabel('Ask a question')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Question stall' })).toBeVisible()
  // 种子问题按 ISO 周轮换，断言“这一周的六条英文题都在”，不要绑死某一条。
  const seeds = page.locator('.seed-batch')
  await expect(seeds.locator('a')).toHaveCount(6)
  await expect(seeds.locator('a').first()).toContainText('Why')
})
