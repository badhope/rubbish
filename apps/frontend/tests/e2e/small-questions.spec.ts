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

test('small questions · English copy keeps the same entry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/small-questions?lang=en')
  await expect(page.getByRole('heading', { level: 1, name: 'Small questions', exact: true })).toBeVisible()
  await expect(page.getByLabel('Ask a question')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Question stall' })).toBeVisible()
  await expect(page.getByText('Why does the same paper read differently at noon and at midnight?')).toBeVisible()
})
