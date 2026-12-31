/**
 * 生产只读 UI 巡检与截图基线脚本（Q2/Q4）。
 *
 * 在 apps/frontend 下运行：
 *   AUDIT_BASE=https://rubbish.argjiemi.cn AUDIT_OUT=/tmp/rubbish-ui-audit node scripts/audit-ui.mjs
 *
 * 默认只访问公开只读页面，不登录、不提交表单、不制造业务数据。
 * 输出：桌面 + 手机截图、内部链接坏链清单、基础无障碍缺失项统计 JSON。
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const BASE = (process.env.AUDIT_BASE ?? 'https://rubbish.argjiemi.cn').replace(/\/$/, '')
const OUT = resolve(process.env.AUDIT_OUT ?? '/tmp/rubbish-ui-audit')
mkdirSync(OUT, { recursive: true })
const ROUTES = (process.env.AUDIT_ROUTES ?? '/,/catalog,/forum,/toolbox/academic').split(',').map((s) => s.trim()).filter(Boolean)
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
})
const links = new Set()
const a11y = {}
const shots = []
for (const vp of VIEWPORTS) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: vp.width, height: vp.height }, locale: 'zh-CN' })
  const page = await context.newPage()
  for (const route of ROUTES) {
    const response = await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => null)
    await page.waitForTimeout(2200)
    const data = await page.evaluate(() => {
      const visibleName = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim()
      return {
        title: document.title,
        status: 0,
        unlabeledControls: [...document.querySelectorAll('button,a')].filter((el) => !visibleName(el) && el.getAttribute('aria-hidden') !== 'true').length,
        imagesWithoutAlt: [...document.querySelectorAll('img')].filter((img) => !img.hasAttribute('alt')).length,
        inputsWithoutLabel: [...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter((el) => !el.labels?.length && !el.getAttribute('aria-label') && !el.getAttribute('placeholder')).length,
        internalLinks: [...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href')),
      }
    })
    data.status = response?.status() ?? 0
    data.internalLinks.forEach((href) => links.add(href.split('#')[0]))
    if (!a11y[route]) a11y[route] = { ...data, internalLinks: undefined }
    const file = resolve(OUT, `${vp.name}${route.replace(/\//g, '_') || '_root'}.png`)
    await page.screenshot({ path: file, fullPage: false })
    shots.push(file)
  }
  await context.close()
}
const broken = []
for (const href of [...links].slice(0, 80)) {
  if (!href || href.startsWith('/api')) continue
  const res = await fetch(BASE + href, { redirect: 'follow' }).catch(() => null)
  if (!res || res.status >= 400) broken.push({ href, status: res?.status ?? 0 })
}
const report = { base: BASE, routes: ROUTES.length, linksChecked: links.size, broken, a11y, screenshots: shots }
writeFileSync(resolve(OUT, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify({ routes: ROUTES.length, linksChecked: links.size, broken: broken.length, screenshots: shots.length, report: resolve(OUT, 'report.json') }, null, 2))
await browser.close()
