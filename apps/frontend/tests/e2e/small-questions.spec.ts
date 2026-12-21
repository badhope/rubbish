import { expect, test, type Page } from '@playwright/test'
import { loginViaUi, nextTestUser, primeCookieConsent, registerAndVerifyViaUi } from './helpers'

// CI shares a database across browser projects. Give each question its own
// verified author so neither the daily posting limit nor a draft leaks between cases.
async function signInAuthor(page: Page) {
  const author = nextTestUser('ask')
  await registerAndVerifyViaUi(page, author)
  await loginViaUi(page, author)
}

test.beforeEach(async ({ page }) => {
  await primeCookieConsent(page)
})

for (const [name, width] of [['desktop', 1280], ['phone', 390]] as const) {
  test(`Q&A · question entry and sorting stay usable on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/qa?lang=zh')

    await expect(page.getByRole('heading', { level: 1, name: '问答', exact: true })).toBeVisible()
    await expect(page.getByLabel('写下你的问题')).toBeEditable()
    await expect(page.getByRole('button', { name: '提问', exact: true })).toBeVisible()
    const order = page.getByRole('group', { name: '问题排序' })
    await expect(order.getByRole('button', { name: '推荐' })).toHaveAttribute('aria-pressed', 'true')
    await expect(order.getByRole('button', { name: '待回答' })).toBeVisible()
    if (name === 'desktop') await expect(page.getByText('问答怎么用', { exact: true })).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)
  })
}

test('Q&A · one-line question opens a prefilled question editor', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/qa?lang=zh')

  await page.getByLabel('写下你的问题').fill('为什么夜里的实验更容易失败？')
  await page.getByRole('button', { name: '提问', exact: true }).click()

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

test('Q&A · one-click want marks the question without opening it', async ({ page }) => {
  await signInAuthor(page)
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

  // The forum list carries the two reactions. The Q&A list links to the full answer page.
  await page.goto('/forum?kind=question&lang=zh')
  const row = page.getByRole('article').filter({ hasText: title })
  await expect(row).toBeVisible()
  const want = row.getByRole('button', { name: /^(?:\d+\s*)?(?:已)?同问$/ })
  await expect(want).toHaveAttribute('aria-pressed', 'false')
  await want.click()
  await expect(want).toHaveAttribute('aria-pressed', 'true')
  await expect(want).toContainText('已同问')
  await expect(want.getByText('1', { exact: true })).toBeVisible()

  const claim = row.getByRole('button', { name: /^(?:\d+\s*)?(?:我来写|已认领)$/ })
  await expect(claim).toHaveAttribute('aria-pressed', 'false')
  await claim.click()
  await expect(claim).toHaveAttribute('aria-pressed', 'true')
  await expect(claim).toContainText('已认领')
  await expect(claim).toBeEnabled()
  await expect(page).toHaveURL(url => url.pathname === '/forum')
  await page.reload()
  await expect(want).toHaveAttribute('aria-pressed', 'true')
  await expect(claim).toHaveAttribute('aria-pressed', 'true')

  await page.setViewportSize({ width: 390, height: 900 })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
})

test('Q&A · latest and unanswered use their own query and survive a reload', async ({ page }) => {
  await page.goto('/qa?lang=zh')
  const order = page.getByRole('group', { name: '问题排序' })
  for (const [tab, label] of [['latest', '最新'], ['unanswered', '待回答']] as const) {
    const response = page.waitForResponse(r => {
      const url = new URL(r.url())
      return url.pathname === '/api/forum/topics' && url.searchParams.get('kind') === 'question'
        && url.searchParams.get('sort') === tab
    })
    await order.getByRole('button', { name: label }).click()
    expect((await response).ok()).toBeTruthy()
    await expect(page).toHaveURL(url => url.searchParams.get('tab') === tab)
    await expect(order.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true')
    await expect(order.locator('[aria-pressed="true"]')).toHaveCount(1)
  }
  await page.reload()
  await expect(order.getByRole('button', { name: '待回答' })).toHaveAttribute('aria-pressed', 'true')
})

test('Q&A · evidence action opens the answer editor with a prefix', async ({ page }) => {
  await signInAuthor(page)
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

test('Q&A · a question can become a prefilled article draft', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await signInAuthor(page)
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
      url.pathname === '/write' &&
      url.searchParams.get('from_question') === String(id)
    )
  })
  await expect(page.getByRole('heading', { name: '写点什么' })).toBeVisible()
  const bodyEditor = page.getByTestId('markdown-editor').locator('textarea')
  await expect(bodyEditor).toHaveValue(/## 一句话回答/)
  expect(await bodyEditor.inputValue()).toContain(`[${title}](/forum/${id})`)
  await expect(page.getByLabel('标题', { exact: true })).toHaveValue(title)
  await page.getByText('更多信息与声明（选填）').click()
  await expect(page.getByLabel('标签（逗号分隔）')).toHaveValue(/小问题/)
})

test('Q&A · question prefill never overwrites an existing cloud draft', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await signInAuthor(page)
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

  await page.goto(`/write?from_question=${id}&lang=zh`)
  await expect(page.getByLabel('标题', { exact: true })).toHaveValue('旧草稿标题')
  await expect(page.getByTestId('markdown-editor').locator('textarea')).toHaveValue(/旧草稿正文/)
  await expect(page.getByTestId('markdown-editor').locator('textarea')).not.toHaveValue(/## 一句话回答/)

  await page.evaluate(async () => {
    const raw = window.sessionStorage.getItem('rubbish-auth')
    const token = raw ? JSON.parse(raw)?.state?.token : null
    await fetch('/api/submissions/draft', {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  })
})

test('Q&A · English controls preserve the original question and author', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.route(url => url.pathname === '/api/forum/topics' && url.searchParams.get('kind') === 'question',
    route => route.fulfill({ json: {
      data: [{
        id: 42, title: '30 天', body: '最近阅读', board_name: null, reply_count: 1,
        created_at: new Date().toISOString(), last_reply_at: null,
        author: { id: 1, username: 'reader', display_name: '安全' },
      }],
      meta: { total: 1 },
    } }))
  await page.goto('/qa?lang=en')
  await expect(page.getByRole('heading', { level: 1, name: 'Questions & Answers', exact: true })).toBeVisible()
  await expect(page.getByLabel('Ask a question')).toBeEditable()
  await expect(page.getByRole('group', { name: 'Sort questions' }).getByRole('button', { name: 'Unanswered' })).toBeVisible()
  await expect(page.getByText('How Q&A works', { exact: true })).toBeVisible()
  const question = page.getByRole('article').filter({ hasText: '30 天' })
  await expect(question.getByRole('link', { name: '30 天' })).toHaveAttribute('href', '/qa/42')
  await expect(question.getByText('最近阅读', { exact: true })).toBeVisible()
  await expect(question.getByText('安全', { exact: true })).toBeVisible()
  await expect(question.getByText('1 answer', { exact: true })).toBeVisible()
  await expect(question.getByRole('link', { name: 'Write an answer' })).toHaveAttribute('href', '/qa/42')
})
