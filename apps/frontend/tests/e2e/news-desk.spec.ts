import { expect, test, type Locator, type Page } from '@playwright/test'
import { ADMIN, loginViaUi, nextTestUser, primeCookieConsent, registerAndVerifyViaUi, setUserRole } from './helpers'

async function expectCrop(image: Locator) {
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])).toEqual([1600, 900])
}

async function visibility(page: Page, title: string, publish: boolean) {
  const item = page.locator('.desk-list > li').filter({ hasText: title })
  const action = publish ? '发布' : '撤下'
  await item.getByRole('button', { name: action, exact: true }).click()
  await item.getByRole('button', { name: `确认${action}` }).click()
  await expect(item.getByRole('button', { name: publish ? '撤下' : '发布', exact: true })).toBeEnabled()
}

test.beforeEach(async ({ baseURL }) => {
  // These tests change data in the isolated browser-test database.
  if (!baseURL || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname)) {
    throw new Error('News publishing tests require a local E2E server')
  }
})

test('news desk · two independent sessions see publication, order and withdrawal', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  const reader = await readerContext.newPage()
  const title = `编辑部消息 ${Date.now()}`
  try {
    await primeCookieConsent(reader)
    await loginViaUi(page, ADMIN)
    await page.goto('/studio/news?lang=zh&edit=new')
    await page.locator('#news-headline').fill(title)
    await page.locator('#news-dek').fill('导语')
    await page.locator('#news-body').fill('只给编辑看的第一稿')
    await page.locator('#news-destination').selectOption('inquiry')
    await page.locator('.cover-editor input[type=file]').setInputFiles('public/sec6/news-books.webp')
    await expectCrop(page.locator('.preview-pair img').first())
    await page.locator('#news-alt').fill('书库封面')
    await page.locator('.news-english summary').click()
    await page.locator('#news-headline-en').fill('Newsroom dispatch')
    const response = page.waitForResponse((r) => r.url().endsWith('/api/studio/news') && r.request().method() === 'POST')
    await page.getByRole('button', { name: '存草稿', exact: true }).click()
    const created = await response
    expect(created.status()).toBe(201)
    const draft = await created.json() as { id: string; cover: string }
    const path = `/news/${draft.id}`
    const item = page.locator('.desk-list > li').filter({ hasText: title })
    await expect(item).toContainText('草稿')
    await page.reload()
    await expectCrop(item.locator('img'))
    await reader.goto(`${path}?lang=zh`)
    await expect(reader.getByRole('heading', { name: '这条新闻没有公开' })).toBeVisible()
    await expect(reader.getByRole('dialog')).toHaveCount(0)
    expect((await reader.request.get(`/api${path}/cover`)).status()).toBe(404)
    expect([401, 403]).toContain((await reader.request.get(draft.cover)).status())
    await reader.goto('/?lang=zh')
    await expect(reader.locator('.news-slide').first()).toBeVisible()
    await expect(reader.locator('.home-news')).not.toContainText(title)

    // Two tabs start on the same revision. The later save must not silently replace the earlier one.
    await item.getByRole('link', { name: title, exact: true }).click()
    await expect(page.locator('#news-body')).toHaveValue('只给编辑看的第一稿')
    await expect(page.locator('#news-destination')).toHaveValue('inquiry')
    await expectCrop(page.locator('.preview-pair img').first())
    const stale = await page.context().newPage()
    await stale.goto(`/studio/news?lang=zh&edit=${draft.id}`)
    await stale.locator('#news-body').fill('同时编辑的另一份内容')
    await page.locator('#news-body').fill('公开第一段。\n\n公开第二段。')
    await page.getByRole('button', { name: '存草稿', exact: true }).click()
    await expect(item).toBeVisible()
    const save = stale.getByRole('button', { name: '存草稿', exact: true })
    if (await save.isVisible()) await save.click()
    await expect(stale.getByRole('alert').filter({ hasText: '输入已保留' })).toBeVisible()
    await expect(stale.locator('#news-body')).toHaveValue('同时编辑的另一份内容')
    await stale.close()

    await visibility(page, title, true)
    await reader.reload()
    const slide = reader.locator('.news-row .news-slide').first()
    await expect(slide).toContainText(title)
    await expectCrop(slide.locator('img'))
    await slide.click()
    await expect(reader.locator('.news-text p')).toHaveText(['公开第一段。', '公开第二段。'])
    await expectCrop(reader.locator('.news-cover'))
    await reader.goto(`${path}?lang=en`)
    await expect(reader.getByRole('heading', { level: 1, name: 'Newsroom dispatch', exact: true })).toBeVisible()
    await expect(reader.locator('.news-text')).toContainText('公开第二段。')

    // Existing published copy keeps its stable link and uploaded image.
    await item.getByRole('link', { name: title, exact: true }).click()
    await page.locator('#news-body').fill('更正后的正文。')
    await page.getByRole('button', { name: '更新已发布新闻', exact: true }).click()
    await expect(item).toBeVisible()
    // Previous projects leave withdrawn drafts in the same test database.
    // Move past them and the next published item, which is what readers see.
    const rows = page.locator('.desk-list > li')
    const target = await rows.evaluateAll((elements) => elements.findIndex((row, i) => i > 0 && !!row.querySelector('.desk-read')))
    expect(target).toBeGreaterThan(0)
    for (let i = 1; i <= target; i++) {
      await item.getByRole('button', { name: `下移：${title}`, exact: true }).click()
      await expect(rows.nth(i)).toContainText(title)
    }
    await reader.goto('/?lang=zh')
    await expect(reader.locator('.news-row .news-slide').nth(1)).toContainText(title)
    await reader.goto(`${path}?lang=zh`)
    await expect(reader.locator('.news-text')).toHaveText('更正后的正文。')
    await expect(reader.getByRole('link', { name: '查看质疑交锋' })).toHaveAttribute('href', '/inquiry')
    await expectCrop(reader.locator('.news-cover'))
    await visibility(page, title, false)
    await reader.reload()
    await expect(reader.getByRole('heading', { name: '这条新闻没有公开' })).toBeVisible()
    expect((await reader.request.get(`/api${path}/cover`)).status()).toBe(404)
    await reader.goto('/?lang=zh')
    await expect(reader.locator('.news-slide').first()).toBeVisible()
    await expect(reader.locator('.home-news')).not.toContainText(title)
  } finally {
    await readerContext.close()
  }
})

test('news desk · browser previews require an explicit import and stay drafts', async ({ page }) => {
  const title = `本机预览 ${Date.now()}`
  await loginViaUi(page, ADMIN)
  await page.evaluate((headline) => {
    localStorage.setItem('sec6.example.news.v1', JSON.stringify([{
      id: 'old-local', updatedAt: '2026-01-01', by: '旧稿', headline, body: '旧正文', dek: '',
      cover: '/sec6/news-name.webp', coverAlt: '', status: 'published', publishedAt: '2026-01-01',
    }]))
  }, title)
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/studio/news')) sent.push(request.postData() ?? '')
  })
  let release!: () => void
  const waiting = new Promise<void>((resolve) => { release = resolve })
  await page.route((url) => url.pathname === '/api/studio/news', async (route) => {
    if (route.request().method() === 'GET') await waiting
    await route.continue()
  })
  await page.goto('/studio/news?lang=zh')
  const summary = page.locator('.legacy-news summary')
  const loading = page.locator('.news-desk').getByRole('status', { name: '加载中', exact: true })
  try {
    await expect(loading).toBeVisible()
    await expect(loading).toHaveAttribute('aria-busy', 'true')
    await expect(page.locator('.desk-list')).toHaveCount(0)
    await expect(summary).toBeVisible()
    const point = await summary.boundingBox()
    if (!point) throw new Error('Missing local preview control')
    release()
    await expect(page.locator('.desk-list')).toBeAttached()
    await expect(loading).toHaveCount(0)
    await page.mouse.click(point.x + point.width / 2, point.y + point.height / 2)
  } finally {
    release()
  }
  await page.getByRole('button', { name: '核对本机内容' }).click()
  await expect(page.locator('#news-body')).toHaveValue('旧正文')
  await expect(page.getByRole('button', { name: '发布新闻' })).toHaveCount(0)
  expect(sent).toHaveLength(0)
  await page.getByRole('button', { name: '导入为草稿' }).click()
  await expect(page.locator('.desk-list > li').filter({ hasText: title })).toContainText('草稿')
  expect(sent).toHaveLength(1)
  expect(JSON.parse(sent[0]).status).toBe('draft')
  expect(await page.evaluate(() => localStorage.getItem('sec6.example.news.v1'))).toContain(title)
})

test('news · a failed request can be retried without resurrecting samples', async ({ page }) => {
  await primeCookieConsent(page)
  let broken = true
  await page.route(/\/api\/news(\?|$)/, (route) => broken
    ? route.fulfill({ status: 500, json: { detail: 'news_error' } })
    : route.fulfill({ json: [] }))
  await page.goto('/?lang=zh')
  const retry = page.locator('.home-news').getByRole('button', { name: '重试' })
  await expect(retry).toBeVisible()
  await expect(page.locator('.news-slide')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  broken = false
  await retry.click()
  await expect(page.locator('.home-news')).toHaveCount(0)
  await expect(page.getByText('今日一句').first()).toBeAttached()
})

test('news desk · a chief editor without site administrator access cannot open the desk', async ({ page, browser, baseURL }) => {
  const chief = nextTestUser('newschief')
  await registerAndVerifyViaUi(page, chief)
  const admin = await browser.newPage({ baseURL })
  try {
    await loginViaUi(admin, ADMIN)
    await setUserRole(admin, chief.username, 'chief_editor')
  } finally {
    await admin.close()
  }
  await loginViaUi(page, chief)
  await page.goto('/?lang=zh')
  await expect(page.locator('.news-slide').first()).toBeVisible()
  await expect(page.locator('a[href^="/studio/news"]')).toHaveCount(0)
  await page.locator('.news-slide').first().click()
  await expect(page.locator('.news-story')).toBeVisible()
  await expect(page.locator('a[href^="/studio/news"]')).toHaveCount(0)
  await page.goto('/studio')
  await expect(page.locator('main a[href="/studio/editorial"]').first()).toBeVisible()
  await expect(page.locator('a[href^="/studio/news"]')).toHaveCount(0)
  await page.goto('/studio/news?edit=new')
  await expect(page).toHaveURL((url) => url.pathname === '/403')
  await expect(page.locator('.news-form')).toHaveCount(0)
  await expect(page.getByText('网站管理员', { exact: true })).toBeVisible()
})

test('news desk · administrators can see all six phone tabs without horizontal scrolling', async ({ page }) => {
  await loginViaUi(page, ADMIN)
  for (const [lang, name] of [['zh', '首页新闻'], ['en', 'Homepage news']] as const) {
    await page.goto(`/studio/news?lang=${lang}`)
    const tabs = page.locator('.studio-admin-tabs')
    const link = tabs.getByRole('link', { name, exact: true })
    await expect(link).toHaveAttribute('data-active', 'true')
    await expect(tabs.getByRole('link')).toHaveCount(6)
    const outlook = tabs.getByRole('link', { name: lang === 'zh' ? '未来展望' : 'Future Outlook', exact: true })
    await expect(outlook).toHaveAttribute('href', '/studio/perspectives')
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(link).toBeInViewport({ ratio: 1 })
      await expect(outlook).toBeInViewport({ ratio: 1 })
      await expect.poll(() => tabs.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await expect.poll(() => tabs.locator('a').evaluateAll((links) =>
        links.every((el) => el.clientWidth >= 44 && el.clientHeight >= 44 && el.scrollWidth <= el.clientWidth + 1),
      )).toBe(true)
    }
  }
})
