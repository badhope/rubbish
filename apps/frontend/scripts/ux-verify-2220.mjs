import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const BASE = 'https://rubbish.argjiemi.cn'
const OUT = '/home/user/Doubao/chats/38460749624144642/ux-2220'
const PW_FILE = '/home/user/.doubao/agent_mode/workspace/memory-hub/personal/accounts.md'
const EXEC = '/home/user/.doubao/agent_mode/workspace/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'
const accounts = fs.readFileSync(PW_FILE, 'utf8')
const pm = accounts.match(/\*\*`([^`]+)`\*\* 是用户多个账号的通用密码/)
if (!pm) throw new Error('password not found')
const PASSWORD = pm[1]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function dismissCookies(page) {
  try {
    const btn = page.getByRole('button', { name: /全部接受|Accept all/i }).first()
    if (await btn.isVisible({ timeout: 1200 })) await btn.click()
  } catch {
    /* no banner */
  }
}

async function measure(page) {
  return await page.evaluate(() => {
    const textEls = [...document.querySelectorAll('body *')].filter((el) =>
      [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim()),
    )
    const visible = (el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return (
        r.width > 0 &&
        r.height > 0 &&
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        Number(cs.opacity || 1) > 0.05
      )
    }
    const rows = textEls
      .filter(visible)
      .map((el) => {
        const cs = getComputedStyle(el)
        return {
          tag: el.tagName.toLowerCase(),
          cls: (el.className && typeof el.className === 'string' ? el.className : '').slice(0, 80),
          text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 36),
          size: parseFloat(cs.fontSize),
        }
      })
    const tiny = rows.filter((row) => row.size < 12)
    const small = rows.filter((row) => row.size < 13)
    const sizes = rows.reduce((acc, row) => {
      const key = String(Math.round(row.size * 10) / 10)
      acc[key] = (acc[key] || 0) + 1
      return acc
    }, {})
    return {
      url: location.pathname + location.search,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      bodyWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      textNodes: rows.length,
      minFont: rows.length ? Math.min(...rows.map((row) => row.size)) : null,
      tinyCount: tiny.length,
      tinySamples: tiny.slice(0, 8),
      under13Count: small.length,
      sizes,
    }
  })
}

async function login(context) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text().slice(0, 180)}`)
  })
  let loginStatus = null
  page.on('response', (res) => {
    if (res.url().includes('/api/auth/login')) loginStatus = res.status()
  })
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  if (!(await page.locator('#password').isVisible().catch(() => false))) {
    const toggle = page.getByRole('button', { name: /密码/ }).first()
    if (await toggle.isVisible().catch(() => false)) await toggle.click()
  }
  await page.locator('#username').fill('bigbad')
  await page.locator('#password').fill(PASSWORD)
  await page.locator('button[type="submit"]').first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => {})
  await sleep(1200)
  await dismissCookies(page)
  return { page, errors, loginStatus }
}

async function snap(page, name, opts = {}) {
  await dismissCookies(page)
  await sleep(opts.settle ?? 2200)
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false })
}

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] })
const report = { desktop: {}, mobile: {}, errors: [] }

// ---------------- Desktop ----------------
{
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'zh-CN',
    ignoreHTTPSErrors: true,
  })
  await context.addInitScript(() => localStorage.setItem('rubbish.lang', 'zh'))
  const { page, errors, loginStatus } = await login(context)
  report.login = loginStatus
  report.errors.push(...errors.map((e) => `desktop login: ${e}`))
  const track = (label) => {
    page.on('pageerror', (e) => report.errors.push(`desktop ${label} pageerror: ${e.message}`))
    page.on('console', (msg) => {
      if (msg.type() === 'error') report.errors.push(`desktop ${label} console: ${msg.text().slice(0, 180)}`)
    })
  }

  // /studio
  track('studio')
  await page.goto(`${BASE}/studio`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('section[aria-label="稿件进度分布"]', { timeout: 15000 }).catch(() => {})
  await page.waitForSelector('.workflow-donut-seg', { timeout: 10000 }).catch(() => {})
  await sleep(1800)
  report.desktop.studio = await measure(page)
  report.desktop.studio.workflow = await page.evaluate(() => {
    const card = document.querySelector('section[aria-label="稿件进度分布"]')
    if (!card) return null
    return {
      segments: card.querySelectorAll('.workflow-donut-seg').length,
      text: (card.textContent || '').replace(/\s+/g, ' ').slice(0, 220),
      height: Math.round(card.getBoundingClientRect().height),
    }
  })
  await snap(page, 'desktop-studio')
  const wf = page.locator('section[aria-label="稿件进度分布"]')
  if (await wf.count()) await wf.screenshot({ path: path.join(OUT, 'desktop-studio-workflow.png') })

  // /me?tab=creator
  await sleep(2500)
  track('me')
  await page.goto(`${BASE}/me?tab=creator`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('section[aria-label="创作数据"]', { timeout: 15000 }).catch(() => {})
  await page.waitForSelector('.creator-metric-cell', { timeout: 15000 }).catch(() => {})
  await sleep(2800)
  report.desktop.me = await measure(page)
  report.desktop.me.analytics = await page.evaluate(() => {
    const section = document.querySelector('section[aria-label="创作数据"]')
    const btn = section?.querySelector('button[aria-expanded]')
    return {
      expanded: btn?.getAttribute('aria-expanded'),
      hasMetrics: !!section?.querySelector('.creator-metric-cell'),
      hasTrend: !!section?.querySelector('.trend-svg'),
      hasTraffic: !!section?.querySelector('.traffic-donut'),
      sectionHeight: section ? Math.round(section.getBoundingClientRect().height) : 0,
    }
  })
  await snap(page, 'desktop-me-creator')
  const cc = page.locator('section[aria-label="创作数据"]')
  if (await cc.count()) await cc.screenshot({ path: path.join(OUT, 'desktop-me-creator-analytics.png') })

  // /reading-groups
  await sleep(2800)
  track('reading-groups')
  await page.goto(`${BASE}/reading-groups`, { waitUntil: 'domcontentloaded' })
  await sleep(2200)
  const groupButtons = page.locator('section[aria-label="小组列表"] button.motion-card')
  const groupCount = await groupButtons.count()
  report.desktop.readingGroups = { groups: groupCount }
  if (groupCount > 0) {
    await groupButtons.first().click()
    await page.waitForSelector('[role="img"][aria-label^="平均共读进度"]', { timeout: 12000 }).catch(() => {})
    await sleep(1500)
  }
  report.desktop.readingGroups.measure = await measure(page)
  report.desktop.readingGroups.detail = await page.evaluate(() => {
    const ring = document.querySelector('[role="img"][aria-label^="平均共读进度"]')
    const section = document.querySelector('section[aria-label="小组详情"]')
    return {
      ring: ring?.getAttribute('aria-label') || null,
      text: ring ? (section?.textContent || '').replace(/\s+/g, ' ').slice(0, 220) : null,
    }
  })
  await snap(page, 'desktop-reading-groups')

  // /admin
  await sleep(2800)
  track('admin')
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' })
  await sleep(3500)
  report.desktop.admin = await measure(page)
  report.desktop.admin.charts = await page.evaluate(() => ({
    canvases: document.querySelectorAll('canvas').length,
    body: (document.body.textContent || '').includes('站点数据'),
  }))
  await snap(page, 'desktop-admin')
  // scroll to charts area if present for a clearer look
  const chart = page.locator('canvas').first()
  if (await chart.count()) {
    await chart.scrollIntoViewIfNeeded().catch(() => {})
    await sleep(1000)
    await page.screenshot({ path: path.join(OUT, 'desktop-admin-charts.png'), fullPage: false })
  }

  // home
  await sleep(2800)
  track('home')
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await sleep(2000)
  report.desktop.home = await measure(page)
  await snap(page, 'desktop-home')

  await context.close()
}

// ---------------- Mobile ----------------
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    ignoreHTTPSErrors: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  })
  await context.addInitScript(() => localStorage.setItem('rubbish.lang', 'zh'))
  const { page, errors } = await login(context)
  report.errors.push(...errors.map((e) => `mobile login: ${e}`))
  const track = (label) => {
    page.on('pageerror', (e) => report.errors.push(`mobile ${label} pageerror: ${e.message}`))
    page.on('console', (msg) => {
      if (msg.type() === 'error') report.errors.push(`mobile ${label} console: ${msg.text().slice(0, 180)}`)
    })
  }

  track('studio')
  await page.goto(`${BASE}/studio`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('section[aria-label="稿件进度分布"]', { timeout: 15000 }).catch(() => {})
  await sleep(2400)
  report.mobile.studio = await measure(page)
  await snap(page, 'mobile-studio')

  await sleep(2500)
  track('me')
  await page.goto(`${BASE}/me?tab=creator`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.creator-metric-cell', { timeout: 15000 }).catch(() => {})
  await sleep(2600)
  report.mobile.me = await measure(page)
  report.mobile.me.analytics = await page.evaluate(() => ({
    hasMetrics: !!document.querySelector('.creator-metric-cell'),
    hasTrend: !!document.querySelector('.trend-svg'),
    hasTraffic: !!document.querySelector('.traffic-donut'),
  }))
  await snap(page, 'mobile-me-creator')
  const cc = page.locator('section[aria-label="创作数据"]')
  if (await cc.count()) await cc.screenshot({ path: path.join(OUT, 'mobile-me-creator-analytics.png') })

  await sleep(2500)
  track('reading-groups')
  await page.goto(`${BASE}/reading-groups`, { waitUntil: 'domcontentloaded' })
  await sleep(2200)
  const groupButtons = page.locator('section[aria-label="小组列表"] button.motion-card')
  const groupCount = await groupButtons.count()
  report.mobile.readingGroups = { groups: groupCount }
  if (groupCount > 0) {
    await groupButtons.first().click()
    await page.waitForSelector('[role="img"][aria-label^="平均共读进度"]', { timeout: 12000 }).catch(() => {})
    await sleep(1600)
  }
  report.mobile.readingGroups.measure = await measure(page)
  report.mobile.readingGroups.ring = await page
    .locator('[role="img"][aria-label^="平均共读进度"]')
    .first()
    .getAttribute('aria-label')
    .catch(() => null)
  await snap(page, 'mobile-reading-groups')

  await sleep(2500)
  track('messages')
  await page.goto(`${BASE}/messages`, { waitUntil: 'domcontentloaded' })
  await sleep(2200)
  report.mobile.messages = await measure(page)
  await snap(page, 'mobile-messages')

  await context.close()
}

await browser.close()
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
