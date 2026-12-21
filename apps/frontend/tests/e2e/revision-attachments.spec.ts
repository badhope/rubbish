import { expect, test } from '@playwright/test'

import { ADMIN, acceptRegistrationAgreement, fillCaptcha, forceVerifyEmail, loginViaUi, nextTestUser, primeCookieConsent } from './helpers'

test('返修附件失败后可原地重试，已送审的缺件版本可补传', async ({ page }) => {
  test.slow()
  const author = nextTestUser('revision')
  await primeCookieConsent(page)
  await page.goto('/register')
  await page.getByLabel('邮箱').fill(author.email)
  await page.getByLabel('用户名').fill(author.username)
  await page.getByLabel('密码', { exact: true }).fill(author.password)
  await page.getByLabel('确认密码').fill(author.password)
  const capabilities = await (await page.request.get('/api/capabilities')).json()
  if (capabilities.captcha_required_for_registration) await fillCaptcha(page)
  const registration = page.waitForResponse(response =>
    response.url().endsWith('/api/auth/register') && response.request().method() === 'POST')
  await acceptRegistrationAgreement(page)
  await page.getByRole('button', { name: '注册' }).click()
  expect((await registration).ok()).toBeTruthy()
  await page.waitForURL(/\/verify-email/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await forceVerifyEmail(author.email)
  await loginViaUi(page, author)
  const authorToken = await page.evaluate(() => JSON.parse(sessionStorage.getItem('rubbish-auth')!).state.token)
  const authorHeaders = { Authorization: 'Bearer ' + authorToken }
  const ack = await page.request.post('/api/gamification/rules/ack', { headers: authorHeaders })
  expect(ack.ok()).toBeTruthy()
  const adminLogin = await page.request.post('/api/auth/login', { data: { username: ADMIN.username, password: ADMIN.password } })
  expect(adminLogin.ok()).toBeTruthy()
  const editorHeaders = { Authorization: 'Bearer ' + (await adminLogin.json()).access_token }

  async function openRevision(title: string) {
    const created = await page.request.post('/api/submissions', {
      headers: authorHeaders,
      data: { title, type: 'paper', authors: ['Test Author'], year: 2026, discipline: '计算机科学', abstract: '用于测试返修附件的文章。' },
    })
    expect(created.ok()).toBeTruthy()
    const id: number = (await created.json()).id
    const returned = await page.request.post('/api/submissions/' + id + '/rework', {
      headers: editorHeaders, data: { requirements: ['补充来源', '更新摘要', '补充说明'] },
    })
    expect(returned.ok()).toBeTruthy()
    await page.goto('/studio/works?submission=' + id)
    await expect(page.getByRole('dialog').filter({ hasText: title })).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: '重新提交修改稿', exact: true }).first().click()
    await expect(page.getByTestId('confirm-resubmit')).toBeDisabled()
    return '/api/submissions/' + id
  }

  const path = await openRevision('附件重试 ' + author.username)
  const confirm = page.getByTestId('confirm-resubmit')
  const file = { name: 'revision.md', mimeType: 'text/markdown', buffer: Buffer.from('# The revised manuscript\n\nNew text.') }
  await page.getByLabel('修改后的稿件').setInputFiles(file)
  await page.locator('#resubmit-note').fill('已补充来源')
  await page.route('**' + path + '/resubmit-with-file', route => route.abort('failed'), { times: 1 })
  await confirm.click()
  await expect(page.getByRole('dialog').last().getByRole('alert')).toBeVisible()
  await expect(page.locator('#revision-file')).toHaveValue(/revision\.md$/)
  await expect(page.locator('#resubmit-note')).toHaveValue('已补充来源')
  await confirm.click()
  await expect(page.getByRole('button', { name: '下载该版本原件' })).toBeVisible()
  expect(await (await page.request.get(path + '/versions/2/file', { headers: authorHeaders })).body()).toEqual(file.buffer)

  const legacy = await openRevision('在线稿件补原件 ' + author.username)
  await page.getByRole('checkbox', { name: '提交已保存的稿件，本版不含原件' }).check()
  await confirm.click()
  const missing = page.getByLabel('补传本版原件')
  await expect(missing).toBeAttached()
  await missing.setInputFiles(file)
  await expect(page.getByRole('button', { name: '下载该版本原件' })).toBeVisible()
  await expect(missing).toHaveCount(0)
  const versions = await (await page.request.get(legacy + '/versions', { headers: authorHeaders })).json()
  expect(versions.data.map((version: { version: number }) => version.version)).toEqual([2, 1])
})
