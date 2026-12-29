import { expect, test } from '@playwright/test'

import { ADMIN, loginViaUi } from './helpers'

const adminPages = [
  ['/admin', '站点总览'],
  ['/admin/people?section=users', '成员管理'],
  ['/admin/people?section=claims', '认领'],
  ['/admin/people?section=roles', '角色申请'],
  ['/admin/content?section=moderation', '内容核验队列'],
  ['/admin/content?section=forum', '主题巡检'],
  ['/admin/content?section=announcements', '公告管理'],
  ['/admin/content?section=boards', '讨论分区'],
  ['/admin/content?section=reports', '举报处置'],
  ['/admin/content?section=comments', '评论审核'],
  ['/admin/content?section=appeals', '作者申诉'],
  ['/admin/economy', '经验与货品'],
  ['/admin/system?section=health', '运行与数据'],
  ['/admin/system?section=audit', '审计日志'],
  ['/admin/system?section=ops', '周期报告'],
] as const

test.describe('后台十五个业务页', () => {
  test('逐页可打开且标题正确，不落 404/错误页', async ({ page }) => {
    await loginViaUi(page, ADMIN)

    for (const [path, title] of adminPages) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible({
        timeout: 15_000,
      })
      await expect(page.getByText('404', { exact: true })).toHaveCount(0)
      await expect(page.getByText('页面不存在', { exact: true })).toHaveCount(0)
    }
  })
})

test.describe('成员管理宽表', () => {
  test('宽表可键盘横向滚动，全选后可以导出选中成员 CSV', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 900 })
    await loginViaUi(page, ADMIN)
    await page.goto('/admin/people?section=users')

    const table = page.locator('table.admin-table')
    await expect(table).toBeVisible({ timeout: 15_000 })
    const scroller = page.locator('[data-slot="table-container"] div[role="region"]')
    await expect(scroller).toBeVisible()
    await scroller.focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    await expect(table.getByRole('columnheader', { name: '用户名' })).toHaveCSS('position', 'sticky')
    await table.getByRole('checkbox', { name: '全选本页成员' }).check()
    await expect(page.getByText(/已选 \d+ 人/)).toBeVisible()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出选中' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/^rubbish-members-.+\.csv$/)
  })
})


test.describe('周期报告', () => {
  test('周报 / 月报 / 年报可切换，CSV 可下载', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    await page.goto('/admin/system?section=ops')
    await expect(page.getByRole('heading', { name: '周期报告' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('本期摘要')).toBeVisible()

    await page.getByRole('tab', { name: '周报', exact: true }).click()
    await expect(page.getByText(/看这一周的节奏/)).toBeVisible()
    // A complete Monday–Sunday reporting week can span two calendar years.
    await page.getByLabel('选择周内任意一天').fill('2024-12-31')
    await expect(page.getByText(/2024-12-30 至 2025-01-05/).first()).toBeVisible()

    await page.getByRole('tab', { name: '年报', exact: true }).click()
    const year = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', year: 'numeric' }).format(new Date())
    await expect(page.getByLabel('选择年份')).toHaveValue(year)
    await expect(page.getByText(/看这一年的趋势/)).toBeVisible()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出 CSV' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/^rubbish-ops-year-\d{4}\.csv$/)

    await page.goto('/ops-print?kind=month&anchor=2026-12&auto=0')
    await expect(page.getByRole('heading', { name: /月报 · 2026-12/ })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText('核心指标')).toBeVisible()
    await expect(page.getByText('读者漏斗')).toBeVisible()
  })
})
