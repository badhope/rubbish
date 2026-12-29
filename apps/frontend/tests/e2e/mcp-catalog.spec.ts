import { expect, test } from '@playwright/test'

import { primeCookieConsent } from './helpers'

const catalog = {
  server_version: '1.30.0',
  protocol_version: '2024-11-05',
  counts: { tools: 2, prompts: 1, resources: 1 },
  groups: [
    { key: 'start', label: '开始之前', count: 1 },
    { key: 'research', label: '检索与阅读', count: 1 },
  ],
  tools: [
    {
      name: 'get_context',
      group: 'start',
      description: '读取当前 Token 的身份、角色、作用域、规则确认状态。',
      role: 'user',
      role_label: '作者 / 成员',
      scopes: ['profile:read'],
      parameters: [],
      read_only: true,
      tryable: true,
      example: {
        arguments: {},
        result: {
          user: { id: 42, username: 'casy', display_name: 'Casy', is_admin: false },
          permission_role: 'author',
          rules: { current_version: '2.2', acknowledged_version: '2.2', acknowledged: true },
        },
      },
    },
    {
      name: 'search_papers',
      group: 'research',
      description: '检索站内公开论文：关键词、学科、年份、作者、DOI、标签。',
      role: 'user',
      role_label: '作者 / 成员',
      scopes: [],
      parameters: [
        { name: 'q', type: 'string', required: false, description: '关键词', enum: [] },
        { name: 'track', type: 'string', required: false, description: '赛道', enum: ['paper', 'essay'] },
      ],
      read_only: true,
      tryable: true,
      example: {
        arguments: { q: '电子游戏', page: 1 },
        result: {
          data: [{ id: 343, title: '从祈祷到飞翔' }],
          meta: { total: 1, page: 1, page_size: 10, total_pages: 1 },
        },
        note: '长字段已节选。',
      },
    },
  ],
  prompts: [
    {
      name: 'literature_map',
      title: '站内文献地图',
      description: '围绕一个主题检索站内论文与讨论，整理已有研究、争议和空白。',
      arguments: [{ name: 'topic', description: '研究主题', required: true }],
    },
  ],
  resources: [
    { uriTemplate: 'rubbish://paper/{paper_id}', name: '论文题录与摘要', description: '公开论文题录', mimeType: 'application/json' },
  ],
}

test('MCP 工具目录可以搜索、按组筛选并展开参数', async ({ page }) => {
  await primeCookieConsent(page)
  await page.route(url => url.pathname === '/api/mcp/catalog', route => route.fulfill({ json: catalog }))
  await page.goto('/mcp')

  await expect(page).toHaveURL(/\/clients\?tab=mcp$/)
  await expect(page.getByRole('heading', { name: '下载与接入', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'MCP 工具目录', selected: true })).toBeVisible()
  await expect(page.locator('#tools').getByText('search_papers', { exact: true })).toBeVisible()
  await expect(page.getByText('站内文献地图', { exact: true })).toBeVisible()
  await expect(page.getByText('POST /api/mcp', { exact: true }).first()).toBeVisible()

  await page.getByRole('searchbox', { name: '搜索 MCP 工具' }).fill('citation')
  await expect(page.locator('#tools').getByText('search_papers', { exact: true })).toHaveCount(0)
  await expect(page.getByText('没有匹配这个筛选的工具。')).toBeVisible()

  await page.getByRole('searchbox', { name: '搜索 MCP 工具' }).fill('')
  await page.getByRole('button', { name: /开始之前/ }).click()
  await expect(page.locator('#tools').getByText('get_context', { exact: true })).toBeVisible()
  await expect(page.locator('#tools').getByText('search_papers', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: /全部/ }).click()
  await page.getByText('参数说明').click()
  await expect(page.getByText('track', { exact: true })).toBeVisible()
  await expect(page.getByText('paper / essay')).toBeVisible()

  await page.locator('summary').filter({ hasText: '调用示例' }).first().click()
  await expect(page.locator('pre').first()).toContainText('"method": "tools/call"')
  await expect(page.locator('pre').first()).toContainText('"name": "get_context"')
  await expect(page.locator('pre').nth(1)).toContainText('"username": "casy"')
})

test('目录加载时先给骨架，不闪空白', async ({ page }) => {
  await primeCookieConsent(page)
  await page.route(url => url.pathname === '/api/mcp/catalog', async route => {
    await new Promise(resolve => setTimeout(resolve, 700))
    await route.fulfill({ json: catalog })
  })
  await page.goto('/mcp')

  await expect(page.getByText('正在读工具目录…')).toBeVisible()
  await expect(page.locator('#tools').getByText('search_papers', { exact: true })).toBeVisible()
  await expect(page.getByText('正在读工具目录…')).toHaveCount(0)
})

test('公开只读工具可以用 Token 在页面真实试跑', async ({ page }) => {
  await primeCookieConsent(page)
  await page.route(url => url.pathname === '/api/mcp/catalog', route => route.fulfill({ json: catalog }))
  let authorization = ''
  let requestBody: Record<string, unknown> | null = null
  await page.route(url => url.pathname === '/api/mcp', async route => {
    authorization = route.request().headers()['authorization'] || ''
    requestBody = route.request().postDataJSON() as Record<string, unknown>
    await route.fulfill({
      json: {
        jsonrpc: '2.0',
        id: 1,
        result: {
          isError: false,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                user: { id: 7, username: 'e2e_runner', is_admin: false },
                rules: { current_version: '2.2', acknowledged: true },
              }),
            },
          ],
        },
      },
    })
  })
  await page.goto('/mcp')

  await page.locator('#mcp-run-token').fill('rbk_e2e_token')
  await page.locator('summary').filter({ hasText: '调用示例' }).first().click()
  await page.getByRole('button', { name: '试跑这个示例' }).first().click()

  await expect(page.getByText('真实返回', { exact: false })).toBeVisible()
  await expect(page.locator('pre').filter({ hasText: 'e2e_runner' }).last()).toBeVisible()
  expect(authorization).toBe('Bearer rbk_e2e_token')
  expect((requestBody as { params?: { name?: string } } | null)?.params?.name).toBe('get_context')
})

test('试跑时 401 会给出可读错误', async ({ page }) => {
  await primeCookieConsent(page)
  await page.route(url => url.pathname === '/api/mcp/catalog', route => route.fulfill({ json: catalog }))
  await page.route(url => url.pathname === '/api/mcp', route =>
    route.fulfill({ status: 401, json: { detail: { code: 'api_token_required' } } }),
  )
  await page.goto('/mcp')

  await page.locator('#mcp-run-token').fill('rbk_bad_token')
  await page.locator('summary').filter({ hasText: '调用示例' }).first().click()
  await page.getByRole('button', { name: '试跑这个示例' }).first().click()

  await expect(page.getByRole('alert').filter({ hasText: 'Token 被拒绝' })).toBeVisible()
})
