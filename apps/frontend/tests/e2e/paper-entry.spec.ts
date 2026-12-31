import { expect, test } from '@playwright/test'
import { ADMIN, loginViaUi, primeCookieConsent } from './helpers'

test('paper entry · a gated visitor does not prefetch the private route', async ({ page }) => {
  await primeCookieConsent(page)
  await page.addInitScript(() => { document.cookie = 'rubbish_region=restricted; path=/' })
  const requests: string[] = []
  page.on('request', (req) => {
    if (/\/api\/catalog\/1234567(\b|\/)/.test(req.url())) requests.push(req.url())
  })
  await page.route('**/api/capabilities', (route) => route.fulfill({ json: { auth_wall_enabled: true } }))
  await page.goto('/catalog/1234567?p=3')
  await expect(page).toHaveURL(/\/login\?/)
  expect(new URL(page.url()).searchParams.get('redirect')).toBe('/catalog/1234567?p=3')
  expect(requests).toEqual([])
})

test('paper entry · link to its concerns and add the abstract to a new draft only on request', async ({ page }) => {
  test.setTimeout(100_000)
  page.setDefaultTimeout(15_000)
  await loginViaUi(page, ADMIN)
  await page.setViewportSize({ width: 390, height: 844 })
  const title = '复核同一份研究 ' + Date.now()
  const abstract = '对照数据来自同一时间段的两组独立观测。'
  const id = await page.evaluate(async ({ title, abstract }) => {
    const token = JSON.parse(sessionStorage.getItem('rubbish-auth') ?? '{}').state?.token
    const res = await fetch('/api/catalog', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'paper', title, authors: ['甲'], year: 2026, venue: 'SI6',
        discipline: '计算机科学与技术', abstract, language: 'zh', publication_status: 'published',
      }),
    })
    if (res.status !== 201) throw new Error('fixture ' + res.status)
    return (await res.json()).id as number
  }, { title, abstract })

  const detail = '/catalog/' + id
  const loads: string[] = []
  let asks = 0
  await page.route('**/academic-agent/api/ask*', (route) => { asks++; return route.abort() })
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api' + detail) loads.push(req.url())
  })
  // A record with no manuscript receives a 404. Hold that response until
  // the placeholder is visible so the click cannot race the body collapsing.
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api' + detail + '/manuscript', async (route) => {
    await gate
    await route.continue()
  }, { times: 1 })
  const end = page.locator('[data-article-end]')
  try {
    await page.goto(detail + '?lang=zh', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('status', { name: '正文加载中' })).toBeVisible()
    await expect(end).toBeHidden()
  } finally {
    release()
  }
  await expect(page.locator('.paper-unavailable')).toBeVisible()
  await end.getByRole('link', { name: '查看或提出质疑' }).click()
  expect(loads).toHaveLength(1)
  await expect(page.locator('a.act-solid[href^="/inquiry/new"]')).toBeVisible()
  expect(new URL(page.url()).searchParams.get('resource')).toBe(String(id))
  await page.locator('a.act-solid[href^="/inquiry/new"]').click()
  await expect(page.getByRole('link', { name: title })).toBeVisible()
  await expect(page.locator('#concern-doi')).toHaveCount(0)
  await page.getByRole('link', { name: title }).click()
  await page.evaluate(() => localStorage.setItem('rubbish.academic.thread', 'unrelated-session'))
  await end.getByRole('link', { name: '问学术助手' }).click()
  const source = page.locator('.ac-paper-source')
  await expect(source).toContainText(title)
  expect([...new URL(page.url()).searchParams]).toEqual([['paper', String(id)]])
  const draft = page.getByRole('textbox', { name: '输入学术问题' })
  await expect(draft).toHaveValue('')
  await draft.fill('怎样复核方法？')
  await source.getByRole('button', { name: '加入摘要' }).click()
  await expect(draft).toHaveValue('怎样复核方法？\n\n《' + title + '》\n摘要：' + abstract)
  await expect(source).toHaveCount(0)
  await expect(page).not.toHaveURL(/paper=/)
  expect(asks).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})
