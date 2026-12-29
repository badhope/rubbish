import { expect, test, type Page } from '@playwright/test'

import { ADMIN, loginViaUi, nextTestUser } from './helpers'

async function createMember(page: Page) {
  const user = nextTestUser('confirm')
  await loginViaUi(page, ADMIN)
  // Firefox 在 dev server 下等 load 会被中断的模块请求带成 NS_ERROR_FAILURE；
  // 这里只关心页面可用，等到 DOM 就绪后直接等下一条断言。
  await page.goto('/admin/people?section=users', { waitUntil: 'domcontentloaded' })

  await expect(page.getByRole('button', { name: '新增成员' })).toBeVisible()
  await page.getByRole('button', { name: '新增成员' }).click()
  const createDialog = page.getByRole('dialog')
  await createDialog.getByLabel('邮箱').fill(user.email)
  await createDialog.getByLabel('用户名').fill(user.username)
  await createDialog.getByRole('button', { name: '创建并邀请' }).click()
  await expect(page.getByText(/账号已创建/)).toBeVisible({ timeout: 15_000 })

  const row = () => page.getByRole('row', { name: new RegExp(user.username) })
  // The new member can be visible in the unfiltered list while the debounced
  // search is still about to replace the row and its menu.
  const search = page.waitForResponse((res) => {
    const url = new URL(res.url())
    return url.pathname === '/api/admin/users' && url.searchParams.get('q') === user.username
  })
  await page.getByPlaceholder('搜索用户名或邮箱').fill(user.username)
  expect((await search).ok()).toBe(true)
  await expect(row()).toBeVisible()
  await expect(row().getByText('互评成员', { exact: true })).toBeVisible()
  return { row, user }
}

test.describe('后台高风险动作确认链路', () => {
  test('成员角色撤销/分配、账号禁用/启用都要确认后才落库', async ({ page }) => {
    const { row } = await createMember(page)

    // 1) 撤销角色：先确认，再校验列表已刷新
    await row().getByRole('button', { name: '用户操作' }).click()
    await page.getByRole('menuitemcheckbox', { name: '互评成员', exact: true }).click()
    await expect(page.getByRole('alertdialog')).toContainText('撤销「互评成员」角色')
    await page.getByRole('button', { name: '撤销角色' }).click()
    await expect(page.getByText('已撤销 互评成员 角色')).toBeVisible({ timeout: 15_000 })
    await expect(row().getByText('互评成员', { exact: true })).toHaveCount(0)

    // 2) 再分配：同样先确认，确认后才出现角色
    await row().getByRole('button', { name: '用户操作' }).click()
    await page.getByRole('menuitemcheckbox', { name: '互评成员', exact: true }).click()
    await expect(page.getByRole('alertdialog')).toContainText('分配「互评成员」角色')
    await page.getByRole('button', { name: '分配角色' }).click()
    await expect(page.getByText('已分配 互评成员 角色')).toBeVisible({ timeout: 15_000 })
    await expect(row().getByText('互评成员', { exact: true })).toBeVisible()

    // 3) 禁用账号：确认后状态变“禁用”
    await row().getByRole('button', { name: '用户操作' }).click()
    await page.getByRole('menuitem', { name: '禁用账号' }).click()
    await expect(page.getByRole('alertdialog')).toContainText('禁用这个账号')
    await page.getByRole('button', { name: '禁用账号' }).click()
    await expect(page.getByText('已禁用')).toBeVisible({ timeout: 15_000 })
    await expect(row().getByText('禁用', { exact: true })).toBeVisible()

    // 4) 再启用：确认后状态回到“启用”
    await row().getByRole('button', { name: '用户操作' }).click()
    await page.getByRole('menuitem', { name: '启用账号' }).click()
    await expect(page.getByRole('alertdialog')).toContainText('启用这个账号')
    await page.getByRole('button', { name: '启用账号' }).click()
    await expect(page.getByText('已启用')).toBeVisible({ timeout: 15_000 })
    await expect(row().getByText('启用', { exact: true })).toBeVisible()
  })

  test('取消归还焦点，预检查期间防重，名单刷新前使用服务端确认的新状态', async ({ page }) => {
    const { row, user } = await createMember(page)
    const menu = row().getByRole('button', { name: '用户操作' })
    const disable = page.getByRole('menuitem', { name: '禁用账号', exact: true })
    const dialog = page.getByRole('alertdialog')
    let checks = 0
    let writes = 0
    let releaseCheck!: () => void
    let releaseList!: () => void
    const checkPending = new Promise<void>((resolve) => { releaseCheck = resolve })
    const listPending = new Promise<void>((resolve) => { releaseList = resolve })
    await page.route('**/api/admin/actions/preflight', async (route) => {
      checks++
      await checkPending
      await route.continue()
    })
    page.on('request', (request) => {
      if (request.method() === 'PATCH' && new URL(request.url()).pathname.endsWith('/active')) writes++
    })
    let refreshing = false
    await page.route('**/api/admin/users?*', async (route) => {
      if (writes) {
        refreshing = true
        await listPending
      }
      await route.continue()
    })
    try {
      await menu.click()
      await disable.click()
      await expect(dialog).toContainText(user.username)
      await dialog.getByRole('button', { name: '取消', exact: true }).click()
      await expect(menu).toBeFocused()
      expect([checks, writes]).toEqual([0, 0])

      await menu.press('Enter')
      await disable.click()
      await dialog.getByRole('button', { name: '禁用账号' }).click()
      await expect.poll(() => checks).toBe(1)
      await expect(menu).toBeDisabled()
      expect(writes).toBe(0)
      releaseCheck()
      await expect.poll(() => refreshing).toBe(true)
      await expect(row().getByText('禁用', { exact: true })).toBeVisible()
      await menu.click()
      await expect(page.getByRole('menuitem', { name: '启用账号' })).toBeEnabled()
      await expect(disable).toHaveCount(0)
      await page.keyboard.press('Escape')
      expect([checks, writes]).toEqual([1, 1])
    } finally {
      releaseCheck()
      releaseList()
    }
  })
})
