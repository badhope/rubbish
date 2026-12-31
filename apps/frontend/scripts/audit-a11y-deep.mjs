/**
 * Q1 深度无障碍回归：完整 axe（wcag2a/aa/21a/21aa）逐页扫描 + 弹窗焦点陷阱/归还 + skip-link。
 *
 * 用法（在 apps/frontend 下）：
 *   AUDIT_BASE=https://rubbish.argjiemi.cn AUDIT_OUT=/tmp/si6-a11y-deep \
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=... node scripts/audit-a11y-deep.mjs
 */
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const BASE = (process.env.AUDIT_BASE ?? 'https://rubbish.argjiemi.cn').replace(/\/$/, '')
const OUT = resolve(process.env.AUDIT_OUT ?? '/tmp/si6-a11y-deep')
mkdirSync(OUT, { recursive: true })
const ROUTES = ['/', '/catalog', '/forum', '/toolbox/academic', '/reading-groups']
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
})
const results = []
const violationsById = {}

for (const vp of VIEWPORTS) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: vp.width, height: vp.height },
    locale: 'zh-CN',
  })
  const page = await context.newPage()
  for (const route of ROUTES) {
    const response = await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => null)
    await page.waitForTimeout(2200)
    const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze()
    const violations = axe.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 4).map((n) => n.target.join(' ')),
    }))
    for (const v of violations) {
      const bucket = (violationsById[v.id] ??= { impact: v.impact, help: v.help, pages: [], nodes: 0 })
      bucket.pages.push(`${vp.name}${route}`)
      bucket.nodes += v.nodes
    }
    results.push({ viewport: vp.name, route, status: response?.status() ?? 0, violations })
    await page.screenshot({ path: resolve(OUT, `${vp.name}${route.replace(/\//g, '_') || '_root'}.png`) })
  }
  await context.close()
}

// 键盘：skip-link + 弹窗焦点陷阱/归还（桌面 /forum 的「检索」弹窗）
const context = await browser.newContext({
  ignoreHTTPSErrors: true,
  viewport: { width: 1440, height: 1000 },
  locale: 'zh-CN',
})
const page = await context.newPage()
const keyboard = {}
try {
  await page.goto(BASE + '/forum', { waitUntil: 'domcontentloaded', timeout: 45_000 })
  await page.waitForTimeout(2200)
  await page.keyboard.press('Tab')
  keyboard.firstTab = await page.evaluate(() => {
    const el = document.activeElement
    return { tag: el?.tagName, text: (el?.textContent || '').trim().slice(0, 30), href: el?.getAttribute('href') }
  })
  const trigger = page.getByRole('button', { name: '检索' }).first()
  await trigger.click()
  await page.waitForTimeout(500)
  keyboard.dialogOpen = (await page.locator('[role="dialog"]').count()) > 0
  keyboard.initialFocus = await page.evaluate(() => {
    const el = document.activeElement
    return { tag: el?.tagName, aria: el?.getAttribute('aria-label'), insideDialog: Boolean(el?.closest('[role="dialog"]')) }
  })
  let escapes = 0
  const seen = new Set()
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab')
    const info = await page.evaluate(() => {
      const el = document.activeElement
      return {
        inside: Boolean(el?.closest('[role="dialog"]')),
        key: `${el?.tagName}|${el?.getAttribute('aria-label') || el?.textContent?.trim().slice(0, 20) || ''}`,
      }
    })
    seen.add(info.key)
    if (!info.inside) escapes += 1
  }
  keyboard.tabCycles = 30
  keyboard.focusEscapes = escapes
  keyboard.uniqueStops = seen.size
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  keyboard.dialogClosedByEscape = (await page.locator('[role="dialog"]').count()) === 0
  keyboard.focusReturnedToTrigger = await page.evaluate(() => {
    const el = document.activeElement
    return el?.closest('button')?.getAttribute('aria-label') === '检索' || el?.getAttribute('aria-label') === '检索'
  })
} catch (err) {
  keyboard.error = String(err)
}
await context.close()

const report = {
  base: BASE,
  generatedAt: new Date().toISOString(),
  axeRuns: results.length,
  routes: ROUTES,
  totalViolations: results.reduce((sum, item) => sum + item.violations.length, 0),
  violationsById,
  keyboard,
  results,
}
writeFileSync(resolve(OUT, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify({ axeRuns: report.axeRuns, totalViolations: report.totalViolations, violationsById, keyboard }, null, 2))
await browser.close()
