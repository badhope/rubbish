import { expect, test } from '@playwright/test'

import { ADMIN, loginViaUi, logoutViaUi, nextTestUser, primeCookieConsent, registerAndVerifyViaUi } from './helpers'

const publicRoutes = [
  ['/guide', '指南'],
  ['/about', '关于'],
  ['/privacy', '隐私'],
] as const

test.describe('匿名访问与公开阅读', () => {
  test.beforeEach(async ({ page }) => {
    await primeCookieConsent(page)
    await page.addInitScript(() => {
      document.cookie = 'rubbish_region=restricted; path=/'
    })
  })

  test('首页对匿名访问直接展示公开内容', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: '科情六处', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: '科情六处最新动态' })).toBeAttached()
    await expect(
      page.getByRole('banner').getByRole('link', { name: '登录', exact: true }),
    ).toBeVisible()
    await expect(page.getByText('仅对注册用户开放')).toHaveCount(0)
  })

  test('登录失败留在表单里，不再叠一张全站诊断卡', async ({ page }) => {
    await page.goto('/login')
    await page.locator('#username').fill('not-a-real-reader')
    await page.locator('#password').fill('definitely-the-wrong-password')
    await page.getByRole('button', { name: '登录', exact: true }).click()

    await expect(page.getByTestId('login-form-error')).toBeVisible()
    await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
    await expect(page.locator('#username')).toBeEditable()
  })

  test('受限会话恢复失败后仍可公开阅读并从页头登录', async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('rubbish-auth')) {
        sessionStorage.setItem(
          'rubbish-auth',
          JSON.stringify({ state: { token: 'old-session' }, version: 0 }),
        )
      }
    })
    let probes = 0
    await page.route('**/api/auth/me', (route) => {
      probes++
      return route.fulfill({
        status: 403,
        json: { detail: 'region_restricted' },
      })
    })

    await page.goto('/?lang=en')
    await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
    await expect(page.locator('body')).toBeVisible()
    await page.getByRole('link', { name: 'Sign in', exact: true }).click()
    await expect(page.locator('#username')).toBeEditable()
    expect(probes).toBeGreaterThan(0)
  })

  for (const [path, label, field] of [
    ['/login', '登录', '#username'],
    ['/register', '注册', '#email'],
  ] as const) {
    test(`旧封面的脚本停止响应时仍能进入${label}`, async ({ page }) => {
      await page.goto('/')
      const entry = page.getByRole('link', { name: label, exact: true })
      await expect(entry).toBeVisible()

      let oldDocument = true
      await page.route('**/*', (route) => {
        const request = route.request()
        if (request.isNavigationRequest()) oldDocument = false
        // Hold lazy imports from the already-open cover. A new document can load its own assets.
        if (oldDocument && request.resourceType() === 'script') return
        return route.continue()
      })
      await entry.click()
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === path &&
          (path !== '/login' || url.searchParams.get('redirect') === '/'),
      )
      await expect(page.locator(field)).toBeEditable()
    })
  }

  for (const [path, heading] of [
    ['/forum', '社区讨论'],
    ['/catalog', '作品档案库'],
  ] as const) {
    test(`${path} 对匿名访问保持公开`, async ({ page }) => {
      await page.goto(path)
      await expect(page).toHaveURL(new RegExp(`${path}$`))
      await expect(
        page.getByRole('heading', { level: 1, name: heading, exact: true }),
      ).toBeVisible()
      await expect(page.getByText('仅对注册用户开放')).toHaveCount(0)
    })
  }

  for (const [path, label] of publicRoutes) {
    test(`${label}页可匿名访问`, async ({ page }) => {
      const response = await page.goto(path)
      expect(response?.status() ?? 0).toBeLessThan(400)
      await expect(page.locator('body')).toBeVisible()
      await expect(page.getByText('仅对注册用户开放')).toHaveCount(0)
    })
  }

  for (const path of ['/qa', '/qa/58', '/levels']) {
    test('退役入口直接显示未找到页面，不再引导匿名访客登录 ' + path, async ({ page }) => {
      const requests: string[] = []
      page.on('request', (request) => {
        if (/\/api\/(qa|forum|gamification)\b/.test(request.url())) requests.push(request.url())
      })
      const response = await page.goto(path)
      expect(new URL(page.url()).pathname).toBe(path)
      // A direct request to the deployed build has a static, script-free 404.
      // Vite serves the shell and the same guard handles in-app navigation.
      if (response?.status() === 404) {
        await expect(page.locator('script[type="module"]')).toHaveCount(0)
        await expect(page.getByRole('heading', { name: '未找到这个页面' })).toBeVisible()
      } else {
        await expect(page.getByRole('heading', { name: '这个地址下面是空的' })).toBeVisible()
      }
      expect(requests).toEqual([])
    })
  }

  test('问答详情从论坛主题地址打开，显示回答区', async ({ page }) => {
    await page.route('**/api/forum/topics/58', (route) =>
      route.fulfill({
        json: {
          id: 58,
          kind: 'question',
          title: '问答详情路由回归测试问题',
          body: '点进列表里的问题后，应看到问题正文和回答区。',
          author: { id: 1, username: '测试作者' },
          created_at: new Date().toISOString(),
          view_count: 3,
          answer_count: 0,
          reactions: {},
          viewer_reactions: [],
          is_locked: false,
        },
      }),
    )
    await page.route('**/api/forum/topics/58/replies**', (route) =>
      route.fulfill({ json: [] }),
    )

    await page.goto('/forum/58')
    await expect(
      page.getByRole('heading', { name: '问答详情路由回归测试问题' }),
    ).toBeVisible()
    await expect(page.getByText('还没有回答')).toBeVisible()
    await page.getByRole('button', { name: '写回答', exact: true }).click()
    await expect(page.getByRole('button', { name: /发布回答/ })).toBeVisible()
  })
})

test.describe('登录后的社区壳', () => {
  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, ADMIN)
  })

  test('桌面顶栏：「栏目」打开六个栏目，右边是工具与说明，作品的位置行可以进入合集', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/forum')
    const bar = page.getByRole('banner')
    await expect(bar.getByRole('link', { name: '科情六处首页' })).toHaveAttribute('href', '/')
    for (const [label, href] of [['工具', '/toolbox'], ['书库', '/books']] as const) {
      await expect(bar.getByRole('link', { name: label, exact: true })).toHaveAttribute('href', href)
    }
    const info = [['关于我们', '/about'], ['平台指南', '/guidelines']] as const
    const more = bar.getByRole('button', { name: '更多页面', exact: true })
    await more.click()
    const menu = page.getByRole('menu')
    for (const [label, href] of info) {
      const item = menu.getByRole('menuitem', { name: label, exact: true })
      await expect(item).toBeVisible()
      await expect(item).toHaveAttribute('href', href)
    }
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await page.setViewportSize({ width: 1600, height: 900 })
    for (const [label, href] of info) {
      const item = bar.getByRole('link', { name: label, exact: true })
      await expect(item).toBeVisible()
      await expect(item).toHaveAttribute('href', href)
    }
    await page.setViewportSize({ width: 1280, height: 800 })
    // 主题论坛属于「开放平台」。
    await bar.getByRole('button', { name: '栏目', exact: true }).click()
    const sections = page.getByRole('navigation', { name: '六个栏目' })
    await expect(sections.getByRole('link')).toHaveCount(6)
    await expect(sections.locator('a[data-here]')).toHaveAttribute('href', '/open')
    await page.keyboard.press('Escape')
    await expect(sections).toBeHidden()
    await page.goto('/catalog')
    await page
      .getByRole('navigation', { name: '档案馆里的页面' })
      .getByRole('link', { name: /合集/ })
      .click()
    await expect(page).toHaveURL(/\/issues$/)
  })

  test('手机顶栏通知进入消息页，可从那里打开通知偏好', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/me')

    // 通知不再塞进抽屉；顶栏铃铛是手机端的固定入口。
    await page.getByRole('link', { name: /^通知(?:，|$)/ }).click()

    await expect(page).toHaveURL(url => url.pathname === '/messages')
    await expect(page.getByRole('heading', { level: 1, name: '消息' })).toBeVisible()
    await expect(page.getByRole('tablist', { name: '消息类型' }).getByRole('tab', { name: /^通知/ })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('link', { name: '通知偏好' }).click()
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === '/me' &&
        url.searchParams.get('tab') === 'settings' &&
        url.searchParams.get('section') === 'notifications',
    )
    await expect(page.getByRole('heading', { name: '账号设置' })).toBeVisible()
  })

  test('手机没有底栏：页面自己滚动，顶栏有搜索，菜单先列六个栏目，再列其余页面', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('**/api/notifications/unread-count', (route) =>
      route.fulfill({ json: { unread: 2 } }),
    )
    await page.goto('/forum')
    // Strata · web (round 11, reply 3)：网页不再有手机底栏；搜索在顶栏，地图在抽屉，页尾有站点地图。
    await expect(page.getByRole('navigation', { name: '主要版块' })).toHaveCount(0)
    await expect(page.getByRole('banner').getByRole('button', { name: '搜索' })).toBeVisible()
    await expect(page.getByRole('banner').getByRole('link', { name: '通知，2 条未读' })).toBeVisible()
    // 顶栏可以先于论坛正文显示。等页面有足够的可滚动内容，再从正文区域滚动。
    await expect(page.getByRole('heading', { level: 1, name: '社区讨论', exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(200)
    await page.mouse.move(195, 422)
    await page.mouse.wheel(0, 900)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)

    await page.getByRole('button', { name: '打开导航' }).click()
    const nav = page.getByRole('navigation', { name: '其他页面' })
    await expect(nav).toBeVisible()
    for (const place of ['关于本站', '工具', '书库', '我的']) {
      await expect(nav.getByRole('heading', { name: place, exact: true })).toBeVisible()
    }
    await page.getByRole('dialog', { name: '全部导航' }).getByRole('button', { name: '关闭导航' }).click()
    await expect(page.getByRole('dialog', { name: '全部导航' })).toHaveCount(0)
    // 六个栏目排在菜单最前面，点一下就到。
    await page.getByRole('button', { name: '打开导航' }).click()
    await page.getByRole('navigation', { name: '六个栏目' }).getByRole('link', { name: /荒诞科学/ }).click()
    await expect(page).toHaveURL(/\/rubbish$/)
    await expect(page.getByRole('heading', { level: 1, name: /荒诞科学/ })).toBeVisible()
    await page.goto('/catalog')
    // 手机上的位置行只有一行，点开才列出同一处的其他页面。
    const row = page.getByRole('navigation', { name: '档案馆里的页面' })
    await row.getByRole('button', { name: /档案馆的其他页面/ }).click()
    await row.getByRole('link', { name: '合集与书单' }).click()
    await expect(page).toHaveURL(/\/issues$/)
    await expect(row.getByRole('button', { name: /档案馆的其他页面/ })).toHaveAttribute('aria-expanded', 'false')
  })
})

test.describe('1.20.30 作品与合集', () => {
  test.beforeEach(async ({ page }) => {
    await primeCookieConsent(page)
  })

  test('合集页先展示当前一版，展开后可读到两个卷的全部合集', async ({
    page,
  }) => {
    const issue = (number: string) => ({
      issue: number,
      article_count: 1,
      first_year: 2026,
      last_year: 2026,
    })
    await page.route('**/api/catalog/volumes/stats', (route) =>
      route.fulfill({
        json: {
          current_volume: '2',
          current_issue: '03',
          data: [
            {
              volume: '1',
              issue_count: 2,
              article_count: 2,
              issues: [issue('02'), issue('01')],
            },
            {
              volume: '2',
              issue_count: 3,
              article_count: 3,
              issues: [issue('05'), issue('03'), issue('04')],
            },
          ],
        },
      }),
    )
    await page.goto('/issues')
    await expect(
      page.getByRole('heading', { name: '合集', exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole('tab', { name: /站方合集\s*5/ }),
    ).toHaveAttribute('aria-selected', 'true')
    const links = page.getByRole('main').locator('a[href^="/collections/"]')
    await expect(links).toHaveCount(4)
    await expect(links.first()).toHaveAttribute('href', '/collections/2/03')
    await page.getByRole('button', { name: '展开其余 1 条' }).click()
    await expect(links).toHaveCount(5)
    await expect(links.nth(1)).toHaveAttribute('href', '/collections/1/01')
    await expect(links.last()).toHaveAttribute('href', '/collections/2/05')
    const reader = page.getByRole('tab', { name: /读者书单/ })
    await reader.click()
    await expect(reader).toHaveAttribute('aria-selected', 'true')
  })

  test('合集详情给出编号、说明与第一篇入口', async ({ page }) => {
    await page.goto('/collections/1/01')
    await expect(
      page.getByRole('heading', { name: '从这里读起', exact: true }),
    ).toBeVisible()
    await expect(page.getByText('合集 01', { exact: true })).toBeVisible()
    await expect(page.getByText('这一组还没有公开作品')).toBeVisible()
  })

  test('读者书单页签可以直达', async ({ page }) => {
    // /library 与 /library/$listId 已下线并合并进 /series/$listId，
    // 读者书单改成 /issues 的页签，直接开该地址就该选中它。
    await page.goto('/issues?tab=reader')
    await expect(page.getByRole('tab', { name: /读者书单/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  test('作品页手机筛选收进弹层', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/catalog?track=paper')
    await expect(page.getByRole('button', { name: '打开筛选' })).toBeVisible()
    await expect(
      page.getByRole('button', { name: '按最近更新排序' }),
    ).toBeVisible()
    await page.getByRole('button', { name: '打开筛选' }).click()
    await expect(page.getByRole('heading', { name: '筛选作品' })).toBeVisible()
    await page.getByRole('button', { name: '看结果' }).click()
    await expect(page.getByRole('heading', { name: '筛选作品' })).toHaveCount(0)
  })
})

test.describe('1.20.32 论坛、我的、动态与公开页', () => {
  test('论坛桌面保留左侧分区，主题按最新排列并可滚动阅读摘要', async ({
    page,
  }) => {
    test.slow()
    await loginViaUi(page, ADMIN)
    const token = await page.evaluate(() => {
      const raw = sessionStorage.getItem('rubbish-auth')
      return raw
        ? (JSON.parse(raw) as { state?: { token?: string } }).state?.token
        : null
    })
    const backend = process.env.E2E_BACKEND_URL ?? 'http://localhost:8000'
    const board = await page.request.post(`${backend}/api/forum/admin/boards`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        slug: 'writing',
        name: '写作讨论',
        description: '写法与材料',
        sort_order: 0,
      },
    })
    expect([201, 409]).toContain(board.status())
    const prefix = `版面验收 ${Date.now()}-`
    const excerpt = '一行摘要，用来确认主题列表可以浏览。'
    await logoutViaUi(page)
    // 每位新作者有独立的每日发帖额度。用三位作者真实发布，保留 12 条的排序和滚动验收。
    for (let batch = 0; batch < 3; batch += 1) {
      const author = nextTestUser('forum')
      await registerAndVerifyViaUi(page, author)
      await loginViaUi(page, author)
      const authorToken = await page.evaluate(() =>
        JSON.parse(sessionStorage.getItem('rubbish-auth')!).state.token,
      )
      for (let index = 1; index <= 4; index += 1) {
        const res = await page.request.post(`${backend}/api/forum/topics`, {
          headers: { Authorization: `Bearer ${authorToken}` },
          data: {
            title: prefix + String(batch * 4 + index).padStart(2, '0'),
            body: excerpt,
            board_slug: 'writing',
          },
        })
        expect(res.status()).toBe(201)
      }
      await logoutViaUi(page)
    }
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/forum')

    await expect(
      page.getByRole('heading', { level: 1, name: '社区讨论', exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: '论坛分区' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: /全部分区/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: '最新' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(page.getByRole('tab', { name: '活跃' })).toBeVisible()
    await expect(page.getByText('社区热榜')).toHaveCount(0)
    const rows = page
      .getByRole('article')
      .filter({ has: page.getByRole('link', { name: new RegExp(prefix) }) })
    await expect(rows).toHaveCount(12)
    await expect(
      rows.first().getByRole('link', { name: prefix + '12' }),
    ).toBeInViewport()
    await expect(rows.first().getByText(excerpt, { exact: true })).toBeVisible()
    const oldest = rows.last().getByRole('link', { name: prefix + '01' })
    await oldest.scrollIntoViewIfNeeded()
    await expect(oldest).toBeInViewport()

    const rail = page.getByRole('navigation', { name: '论坛分区' })
    const box = await rail.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThan(180)
  })

  test('论坛手机分区先收起，展开后可切到后面的根分区', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    const token = await page.evaluate(() => {
      const raw = sessionStorage.getItem('rubbish-auth')
      return raw
        ? (JSON.parse(raw) as { state?: { token?: string } }).state?.token
        : null
    })
    expect(token).toBeTruthy()
    const backend = process.env.E2E_BACKEND_URL ?? 'http://localhost:8000'
    // Other cases seed some of the same slugs with different display names.
    const group = 'm' + Date.now().toString(36)
    const fixtures = [
      ['writing', '写作讨论'],
      ['admissions', '招生与导师'],
      ['help', '求助与反馈'],
      ['teams', '组队与协作'],
      ['notice', '站务公告'],
    ].map(([key, label]) => ({ slug: `${group}-${key}`, name: `${label} ${group}` }))
    for (const [index, { slug, name }] of fixtures.entries()) {
      const res = await page.request.post(`${backend}/api/forum/admin/boards`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { slug, name, description: `${name}分区`, sort_order: index },
      })
      expect(res.status()).toBe(201)
    }

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/forum')
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true)
    // Strata · web (round 11, reply 3)：手机上分区、类型、排序是同一行的三个原生选择框，
    // 分区框里有全部分区，选中后地址和原来的按钮一样。
    const boards = page.getByRole('combobox', { name: '分区' })
    for (const { name } of fixtures) {
      await expect(boards.locator('option', { hasText: name })).toHaveCount(1)
    }
    const value = await boards.locator('option', { hasText: fixtures[1].name }).getAttribute('value')
    await boards.selectOption(value!)
    await expect(page).toHaveURL((url) => url.searchParams.get('board') === fixtures[1].slug)
  })

  test('我的只有四个页签，通知进独立消息页', async ({ page }) => {
    await loginViaUi(page, ADMIN)
    await page.goto('/me')

    const tabs = page.getByRole('navigation', { name: '我的功能' })
    await expect(tabs.getByRole('button')).toHaveCount(4)
    for (const label of ['创作', '阅读', '成长', '设置']) {
      await expect(
        tabs.getByRole('button', { name: label, exact: true }),
      ).toBeVisible()
    }
    await expect(
      tabs.getByRole('button', { name: '继续写', exact: true }),
    ).toHaveCount(0)

    // 通知不再是侧滑抽屉：点铃铛进独立的消息页，通知只是其中一个分类。
    await page
      .getByRole('banner')
      .getByRole('link', { name: /^通知(?:，|$)/ })
      .click()
    await expect(page).toHaveURL(/\/messages(?:[?#]|$)/)
    await expect(
      page.getByRole('heading', { name: '消息', exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('tablist', { name: '消息分类' })).toBeVisible()

    await page.goto('/me')

    await tabs.getByRole('button', { name: '设置', exact: true }).click()
    await expect(page).toHaveURL(/tab=settings/)
  })

  test('动态桌面是三栏，手机换成热读/讨论/作者页签', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/explore')
    for (const title of ['热读', '正在讨论', '活跃作者']) {
      await expect(
        page.getByRole('heading', { name: title, exact: true }).first(),
      ).toBeVisible()
    }

    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    const tabs = page.getByRole('tablist', { name: '动态分类' })
    await expect(tabs.getByRole('tab', { name: '热读' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await tabs.getByRole('tab', { name: '讨论' }).click()
    await expect(page).toHaveURL(/tab=topics/)
  })

  test('手机动态在按住讨论页签时加载完成，松开仍能切换', async ({ page }) => {
    await primeCookieConsent(page)
    await page.setViewportSize({ width: 390, height: 844 })
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    await page.route('**/api/explore/overview*', async (route) => {
      await gate
      await route.fulfill({
        json: {
          stats: { resources: 0, topics: 0, members: 0, tags: 0 },
          top_resources: [],
          top_topics: [],
          top_authors: [],
          top_tags: [],
          generated_at: new Date().toISOString(),
        },
      })
    })
    await page.goto('/explore', { waitUntil: 'domcontentloaded' })
    const topics = page.getByRole('tablist', { name: '动态分类' }).getByRole('tab', { name: '讨论' })
    try {
      await topics.hover()
      await page.mouse.down()
      release()
      await expect(page.getByRole('heading', { name: '热读', exact: true })).toBeVisible()
    } finally {
      release()
      await page.mouse.up()
    }
    await expect(page).toHaveURL(/tab=topics/)
    await expect(topics).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('heading', { name: '正在讨论', exact: true })).toBeVisible()
  })

  test('指南给出三个入口，作品搜索显示命中标题和作者原句', async ({ page }) => {
    await page.goto('/guide')
    await expect(
      page.getByRole('heading', { name: '指南', exact: true }),
    ).toBeVisible()
    for (const title of ['读什么', '怎么写', '怎么聊']) {
      await expect(
        page.getByRole('heading', { name: title, exact: true }),
      ).toBeVisible()
    }
    await expect(
      page.getByRole('link', { name: '写第一篇', exact: true }),
    ).toHaveAttribute('href', '/write')

    await page.route('**/api/search?**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          resources: [
            {
              id: 901,
              title: '火星写作练习',
              short_title: '火星写作练习',
              abstract: '把一段材料写成能读下去的短文。',
              type: 'paper',
              authors: ['e2e'],
              author_name: 'e2e',
              discipline: 'writing',
              cover_image: null,
              reads: 3,
              downloads: 1,
              comments: 0,
              bookmarks: 0,
              published_at: '2026-11-29T00:00:00Z',
            },
          ],
          topics: [],
          people: [],
          tags: [],
          meta: {
            query: '火星',
            kind: 'all',
            page: 1,
            page_size: 6,
            totals: { resources: 1, topics: 0, people: 0, tags: 0 },
          },
        }),
      })
    })
    await page.goto('/search?q=火星')
    await expect(page.getByRole('tab', { name: /全部/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /作品/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /主题帖/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /成员/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /标签/ })).toBeVisible()
    const work = page.getByRole('link', { name: /火星写作练习/ })
    await expect(work).toHaveAttribute('href', /^\/catalog\/901(?:\?|$)/)
    await expect(work.locator('mark')).toHaveText('火星')
    await expect(work.getByText('把一段材料写成能读下去的短文。')).toBeVisible()
  })

  test('Header 搜索是轻量层，最近搜索能带着关键词进结果页', async ({
    page,
  }) => {
    await page.goto('/')
    const trigger = page
      .getByRole('banner')
      .getByRole('button', { name: '检索', exact: true })
    await trigger.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('最近搜索', { exact: true })).toBeVisible()

    const input = dialog.getByPlaceholder('搜作品、主题帖、成员或标签…')
    await input.fill('写作')
    await input.press('Enter')
    await expect(page).toHaveURL(/\/search\?q=/)

    await expect(trigger).toHaveCount(1)
    await trigger.click()
    const recent = page
      .getByRole('dialog')
      .getByRole('button', { name: '写作', exact: true })
    await expect(recent).toBeVisible()

    const remove = page
      .getByRole('dialog')
      .getByRole('button', { name: '删除这条最近搜索：写作', exact: true })
    await remove.click()
    await expect(recent).toHaveCount(0)
    // 删空时搜索框应能直接接收输入，不能只把焦点留在对话框外框上。
    await expect(input).toBeFocused()
  })

  test('标签、状态、无障碍与隐私页都能匿名打开', async ({ page }) => {
    for (const path of [
      '/tags',
      '/status',
      '/accessibility',
      '/privacy',
      '/about',
    ]) {
      await page.goto(path)
      await expect(page.locator('body')).toBeVisible()
      await expect(page.getByText('页面不存在')).toHaveCount(0)
    }
    await page.goto('/status')
    await expect(page.getByRole('heading', { name: '站点服务', exact: true })).toBeVisible()
    await expect(page.getByText('数据库连通', { exact: true })).toBeVisible()
    await expect(page.getByText('限流存储', { exact: true })).toBeVisible()
  })

  test('作者主页作品超过预览上限时能进入全部作品', async ({ page }) => {
    await page.route('**/api/users/rubbish_ai_admin/public', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            id: 1,
            username: 'rubbish_ai_admin',
            display_name: 'SI6 站方',
            avatar_url: null,
            banner_url: null,
            accent_color: '#2f5d46',
            bio: '站方账号',
            affiliation: null,
            department: null,
            academic_title: null,
            research_interests: null,
            subject_disciplines: [],
            location: null,
            website: null,
            google_scholar: null,
            orcid: null,
            contact_email: null,
            created_at: null,
          },
          is_owner: false,
          following: false,
          stats: {
            works: 251,
            forum_topics: 5,
            forum_replies: 1,
            followers: 0,
            following: 0,
            badges: 5,
          },
          works: [
            {
              id: 278,
              title: '高敏感依恋模型',
              type: 'paper',
              cover_image: null,
              published_at: '2026-11-29T00:00:00Z',
              authors: ['第一作者大润发杀鱼工'],
              discipline: 'psychology',
            },
          ],
          topics: [],
          badges: [],
        }),
      })
    })
    await page.goto('/u/rubbish_ai_admin')
    const more = page.getByRole('link', { name: /还有 250 篇，查看全部/ })
    await expect(more).toBeVisible()
    await more.click()
    await expect(page).toHaveURL(/\/catalog\?owner=rubbish_ai_admin/)
    await expect(
      page.getByRole('heading', { name: '@rubbish_ai_admin 的作品' }),
    ).toBeVisible()
    await expect(
      page.getByText('只看 @rubbish_ai_admin 名下公开的作品'),
    ).toBeVisible()
  })
})

test('英文登录页标签与失败提示保持英文', async ({ page }) => {
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({ status: 401, json: { detail: 'invalid_credentials' } }),
  )
  await page.goto('/login?lang=en')
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true }).first()).toBeVisible()
  await expect(page.getByLabel('Username or email')).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()

  await page.locator('#username').fill('nobody')
  await page.locator('#password').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByTestId('login-form-error')).toHaveText('Wrong username or password.')
  await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
})

test('诊断卡不与搜索浮层抢同一层，关闭搜索后再出现', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('banner').getByRole('button', { name: '检索', exact: true }).click()
  const search = page.getByRole('dialog')
  await expect(search).toBeVisible()

  await page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent('rubbish:problem', {
        detail: {
          id: 'e2e-queued-problem',
          at: new Date().toISOString(),
          path: '/',
          tone: 'error',
          title: '操作没有完成',
          message: 'E2E 排队中的诊断',
          context: {},
          source: 'manual',
        },
      }),
    )
  })

  await expect(page.getByTestId('problem-dialog')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByPlaceholder('搜作品、主题帖、成员或标签…')).toHaveCount(0)
  const problem = page.getByTestId('problem-dialog')
  await expect(problem).toBeVisible()
  await expect(problem.getByText('E2E 排队中的诊断')).toBeVisible()
})
