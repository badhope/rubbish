# 站内刷题 · 题小星

工具库「刷题」书架里自带一套题库：题小星（TiXing）。它现在直接并入 Rubbish 主站 SPA，
统一挂在 `/practice` 路由下，与主站共用顶栏、导航与外观切换，不再整页跳去一个独立小站。
题目与作答记录默认只留在访问者本机浏览器。

## 位置与入口

| 入口 | 说明 |
| --- | --- |
| `/practice` | 题小星主入口，渲染在 Rubbish 主站壳层内；`/practice/catalog` 等深链由主站 SPA 直接接管 |
| 桌面顶栏「刷题」 | 位于「工具库」之后，站内路由切换，无整页刷新 |
| 首页窄带入口 | 首页题小星主入口，整条可点；走站内路由 |
| 手机导航抽屉「刷题」 | 与首页 / 问答 / 讨论 / 作品 / 我的并列，站内路由 |
| `/more` 全部功能 | 「浏览」分组收录「刷题 · 题小星」 |
| `/toolbox?category=practice` | 工具库「刷题」分类顶部的站内主卡 |
| `/toolbox/tixing` | 工具说明页，右上角「开始刷题」直接进 `/practice` |
| 工具库数据 | 迁移 `154_practice_tixing` 写入 `slug=tixing`、`url=/practice/`、`category=practice`、`sort_order=0` |

32 个题库、641 道题随前端构建产物一起发布。导入支持 Excel、CSV、JSON、Word、PDF 文本层、
TXT、Markdown；练习、模考、错题复习（FSRS）和学习统计在本机完成，没有账号与云端口令。

## 与主站的一体化方式

- 源码位于 `apps/frontend/src/practice/`，主站路由文件为
  `apps/frontend/src/routes/practice/index.tsx` 与 `$.tsx`（TanStack 文件路由 `/practice/` 与 `/practice/$`）。
- 外层由 Rubbish 的 AppShell / MobileAppShell 提供站点顶栏与导航；题小星内部使用独立
  `BrowserRouter basename="/practice"` 保留原有题库、练习、复习与设置路由，旧书签 `/practice/catalog`
  等继续可用。
- 题小星原有全局样式通过 `apps/frontend/scripts/scope-practice-css.mjs` 收进 `.tx-root` 作用域，
  生成 `src/practice/styles/practice.css`，不会污染主站样式；原样式保留在 `styles/raw/` 便于维护。
  修改原样式后重跑：`cd apps/frontend && node scripts/scope-practice-css.mjs`。
- 外观直接继承 Rubbish 站点主题：`styles/raw/tokens.css` 把题小星的纸色、墨色、强调色、危险色全部映射到主站的
  CSS 变量（亮/暗由主站 `.dark` 驱动，不再维护独立的题小星主题或 `data-theme`）；只保留少量领域色
  （朱砂用于作答量、主色用于答对量）作为图表点缀。字号仍可在「设置 → 外观 → 字号」里单独调大。
- 题小星内部分区导航改为顶部横向标签栏（学习台 / 题库 / 目标 / 策略 / 组卷 / AI 出题 / 题夹 / 档案 / 设置），
  不再渲染原独立侧栏与移动底栏。
- PDF 导入所需 `pdfjs` 静态资源在 `apps/frontend/public/pdfjs/`，由主站根路径 `/pdfjs/` 提供。
- 原独立 PWA 壳（`public/practice/`、Service Worker、manifest、Capacitor/Tauri 原生适配）已移除；
  数据仍在浏览器 IndexedDB 本地保存。

## AI 出题（用户自选模型）

题小星不内置云端模型，也不代管密钥。访问者在「设置 → AI 模型」里任选一个 OpenAI 兼容服务：
DeepSeek、通义千问兼容模式、智谱 GLM、Kimi / Moonshot、硅基流动、自定义接口，或本机 Ollama。
请求由浏览器直接发往用户配置的端点，不经过 Rubbish 服务器；API Key 只保存在本机数据库，
导出备份时会被剥离。由于 `/practice` 已是主 SPA 路由、CSP 随首次 HTML 响应生效，Rubbish
后端 `connect-src` 统一允许 `'self' blob: https: http:`，脚本仍只允许同源。

- 入口：`/practice/ai`；顶部标签与学习台都有「AI 出题」入口。
- 出题：填主题 / 知识点、难度、题型、时长与补充要求，模型返回结构化题目，前端校验去重后组卷。
- 作答与批改：选择 / 判断 / 填空在本机判分，简答题由同一模型对照参考答案批量阅卷；
  模型不可用时退回本地关键词判分。
- 本机记录：整套题、作答与评分保存在浏览器 localStorage（`tixing.ai.practice.v1`），最多 30 套，
  不带 API Key。
- 可选上传：结果页点「上传记录到 Rubbish」才调用 `POST /api/ai-practice/records`，登录态复用
  Rubbish 当前会话；支持列表、取回与删除，只允许访问本人当前租户的记录。接口拒绝凭据键，
  JSON 体积上限 256 KB，`client_id` 幂等 upsert。

## 数据与接口

- 表 `ai_practice_records`（迁移 `155_ai_practice_records`）：`(tenant_id, user_id, client_id)` 唯一，
  含摘要字段与 `payload` JSONB，启用 PostgreSQL 租户 RLS。
- 后端测试：`tests/test_ai_practice_records.py`、`tests/test_migration_155_ai_practice.py`、
  `tests/test_migration_154_practice_tixing.py`。

## 托管与回退规则

- `/practice` 与 `/practice/...` 的 HTML 请求统一走 Rubbish SPA 的 `index.html`，由前端路由渲染；
  `/practice/assets/*`、`/practice/manifest.webmanifest` 等旧静态资源带扩展名路径返回真 404。
- 带内容哈希的 JS/CSS 走 `/assets/*` 长缓存；`practice` 已加入后端 `_SPA_ROUTE_PREFIXES` 与 SEO
  `PAGE_META`，并允许匿名访问（不计入登录墙）。

## 测试

- 前端单测：`src/lib/__tests__/toolbox-category.test.ts`、`src/components/__tests__/interactive-pages.test.tsx`、
  `src/components/layout/__tests__/public-entry.test.ts`。
- E2E：`apps/frontend/tests/e2e/practice.spec.ts` 覆盖主站壳内 `/practice`、深链、旧资源 404、
  工具库主卡、顶栏/首页/全部功能/手机抽屉入口与详情页按钮。
