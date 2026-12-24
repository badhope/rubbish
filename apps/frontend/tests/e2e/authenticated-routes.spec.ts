import { expect, test } from '@playwright/test'

import { ADMIN, loginViaUi } from './helpers'

// 静态主路由冒烟：只证明页面能进、主内容区渲染、没有落到 404/错误页。
// 业务细节由 admin-pages、core-submission、role-matrix 等用例负责。
const ROUTES: { path: string; label: string }[] = [
  { path: '/', label: '首页' },
  { path: '/forum', label: '讨论问答' },
  { path: '/catalog', label: '内容库' },
  { path: '/issues', label: '卷期' },
  { path: '/tags', label: '标签' },
  { path: '/guide', label: '指南' },
  { path: '/about', label: '关于' },
  { path: '/privacy', label: '隐私' },
  { path: '/accessibility', label: '无障碍' },
  { path: '/status', label: '状态' },
  { path: '/search?q=E2E', label: '搜索' },
  { path: '/me', label: '我的空间' },
  { path: '/me?tab=library', label: '我的收藏' },
  { path: '/me?tab=notifications', label: '通知' },
  { path: '/me?tab=settings&section=ai', label: 'AI 接入设置' },
  { path: '/studio/works', label: '我的创作' },
  { path: '/studio/editorial', label: '编辑工作台' },
  { path: '/studio/editorial?tab=plan', label: '合集编排' },
  { path: '/studio/editorial?tab=calibration', label: '互评校准' },
  { path: '/studio/editorial?tab=moderation', label: '社区治理' },
  { path: '/studio/editorial?tab=ops', label: '社区运营' },
  { path: '/studio/review', label: '互评与审阅' },
  { path: '/403', label: '403' },
  { path: '/admin', label: '后台总览' },
  { path: '/admin/people', label: '成员管理' },
  { path: '/admin/content', label: '内容管理' },
  { path: '/admin/economy', label: '经验管理' },
  { path: '/admin/system', label: '系统管理' },
]
test.describe('登录后静态主路由', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', '路由冒烟跑一次即可')

  test('全部静态主路由可渲染，不落 404/错误页', async ({ page }) => {
    test.setTimeout(180_000)
    await loginViaUi(page, ADMIN)
    const authRaw = await page.evaluate(() => sessionStorage.getItem('rubbish-auth'))
    const context = page.context()
    await page.close()
    // 27 个整页导航连续跑在同一个 renderer 里会把 Chromium 堆打爆，
    // 每 6 个路由换一张新页，保持每条路由独立，不掩盖真实错误。
    for (let offset = 0; offset < ROUTES.length; offset += 6) {
      const chunk = ROUTES.slice(offset, offset + 6)
      const routePage = await context.newPage()
      if (authRaw) {
        await routePage.addInitScript((raw) => {
          sessionStorage.setItem('rubbish-auth', raw)
          localStorage.setItem('rubbish.lang', 'zh')
        }, authRaw)
      }
      for (const route of chunk) {
        const response = await routePage.goto(route.path, { waitUntil: 'domcontentloaded' })
        expect(response?.status(), `${route.label} ${route.path} HTTP`).toBeLessThan(400)
        await expect(routePage.locator('main'), `${route.label} ${route.path} main`).toBeVisible({
          timeout: 15_000,
        })
        await expect(
          routePage.getByText(/页面不存在|找不到这个页面|404 Not Found/),
          `${route.label} ${route.path} 不应落 404`,
        ).toHaveCount(0)
        // 等 React Query 的首屏请求落地，避免把未完成的骨架当成成功。
        await routePage.waitForTimeout(400)
      }
      await routePage.close()
    }
  })
})
