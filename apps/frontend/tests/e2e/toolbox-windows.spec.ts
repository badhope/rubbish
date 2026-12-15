import { expect, test } from '@playwright/test'
import { primeCookieConsent } from './helpers'

test('桌面双列时客户端卡片的正文不被按钮挤成竖排', async ({ page }) => {
  await primeCookieConsent(page)
  await page.setViewportSize({ width: 1024, height: 900 })
  const windows = {
    id: 2, slug: 'rubbish-windows', name: 'Rubbish Windows 版', category: 'client',
    summary: '用网站账号在电脑上检索论文、管理书架、写入稿件，并接续块编辑器与写作审稿意见。', caveat: 'Windows x64',
    tags: 'Windows,EXE', sort_order: 1, used_count: 0, used_by_me: false, discussion: null,
    url: 'https://rubbish.argjiemi.cn/assets/windows/0.1.1/set.exe',
    github_download_url: 'https://github.com/badhope/rubbish/releases/download/windows-v0.1.1/set.exe',
  }
  const android = {
    ...windows, id: 1, slug: 'rubbish-android', name: 'Rubbish 安卓版',
    summary: '用网站账号在手机上读论文、看论坛、投审稿单，在「我的」里管理书架。',
    url: 'https://rubbish.argjiemi.cn/assets/android/Rubbish-Android-0.3.3.apk',
    github_download_url: 'https://github.com/badhope/rubbish/releases/download/android-v0.3.3/Rubbish-Android-0.3.3.apk',
  }
  await page.route(url => url.pathname === '/api/toolbox', route => route.fulfill({
    json: { items: [android, windows], categories: [{ key: 'client', label: '客户端', count: 2 }], discussions: [] },
  }))
  await page.goto('/toolbox')
  const banner = page.getByRole('region', { name: windows.name, exact: true })
  const summary = banner.getByText(windows.summary, { exact: true })
  await expect(summary).toBeVisible()
  // 双列每张卡约 442px；按钮组在 lg 断点换到正文下方，正文应拿到整行宽度。
  // 回归时按钮与正文并排，正文只剩十几像素，这里会先失败。
  const summaryBox = await summary.boundingBox()
  const bannerBox = await banner.boundingBox()
  expect(summaryBox?.width ?? 0).toBeGreaterThan(300)
  expect(bannerBox?.height ?? 0).toBeLessThan(420)
})

test('Windows 与 Android 各有对应的安装包和 GitHub 备用地址', async ({ page }) => {
  await primeCookieConsent(page)
  const file = 'set.exe'
  const windows = {
    id: 2, slug: 'rubbish-windows', name: 'Rubbish Windows 版', category: 'client',
    summary: '并排阅读与审稿', caveat: 'Windows x64', tags: 'Windows,EXE',
    sort_order: 1, used_count: 0, used_by_me: false, discussion: null,
    url: 'https://rubbish.argjiemi.cn/assets/windows/0.1.1/' + file,
    github_download_url: 'https://github.com/badhope/rubbish/releases/download/windows-v0.1.1/' + file,
  }
  const android = {
    ...windows, id: 1, slug: 'rubbish-android', name: 'Rubbish 安卓版',
    url: 'https://rubbish.argjiemi.cn/assets/android/Rubbish-Android-0.3.3.apk',
    github_download_url: 'https://github.com/badhope/rubbish/releases/download/android-v0.3.3/Rubbish-Android-0.3.3.apk',
  }
  const cli = {
    ...windows, id: 3, slug: 'rubbish-cli', name: 'Rubbish CLI 作者命令行',
    url: 'https://rubbish.argjiemi.cn/assets/cli/Rubbish-CLI-0.1.0.pyz',
    github_download_url: 'https://github.com/badhope/rubbish/releases/download/cli-v0.1.0/Rubbish-CLI-0.1.0.pyz',
  }
  await page.route(url => url.pathname === '/api/toolbox', route => route.fulfill({
    json: { items: [android, windows, cli], categories: [{ key: 'client', label: '客户端', count: 3 }], discussions: [] },
  }))
  await page.route('**/api/toolbox/rubbish-windows', route => route.fulfill({
    json: { item: windows, discussions: [], users: [], related: [] },
  }))
  await page.route('**/api/toolbox/rubbish-cli', route => route.fulfill({
    json: { item: cli, discussions: [], users: [], related: [] },
  }))
  await page.goto('/toolbox')
  const banner = page.getByRole('region', { name: windows.name, exact: true })
  await expect(banner.getByRole('link', { name: '官网下载 set.exe' })).toHaveAttribute('href', windows.url)
  await expect(banner.getByRole('link', { name: 'GitHub 备用下载' })).toHaveAttribute('href', windows.github_download_url)
  await expect(page.getByRole('region', { name: android.name }).getByRole('link', { name: '官网下载 APK' })).toHaveAttribute('href', android.url)
  await expect(page.getByRole('region', { name: cli.name }).getByRole('link', { name: '官网下载 PYZ' })).toHaveAttribute('href', cli.url)
  await banner.getByRole('link', { name: windows.name, exact: true }).click()
  await expect(page.getByRole('heading', { name: windows.name, exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '官网下载 set.exe' })).toHaveAttribute('download', '')
  await expect(page.getByText(/已经装过 0\.1\.0 的用户可以直接升级/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'GitHub 备用下载' })).toHaveAttribute('href', windows.github_download_url)
  await expect(page.getByText('下载 APK', { exact: true })).toHaveCount(0)
  await page.goto('/toolbox/rubbish-cli')
  await expect(page.getByRole('link', { name: '官网下载 PYZ' })).toHaveAttribute('download', '')
  await expect(page.getByRole('link', { name: 'GitHub 备用下载' })).toHaveAttribute('href', cli.github_download_url)
  await expect(page.getByRole('link', { name: '创建个人 Token' })).toBeVisible()
})
