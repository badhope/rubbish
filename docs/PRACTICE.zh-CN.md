# 站内刷题 · 题小星

工具库「刷题」书架里自带一套离线题库：题小星（TiXing）。它由站方自己托管在
`/practice/`，不是外跳链接；断网可用，题目与作答记录只留在访问者本机浏览器。

## 位置与入口

| 入口 | 说明 |
| --- | --- |
| `/practice/` | 题小星独立小站（Web / PWA，可添加到主屏幕离线用） |
| 桌面顶栏「刷题」 | 位于「工具库」之后，整页跳转到 `/practice/` |
| 首页窄带入口 | 首页首屏下方的题小星主入口，整条可点；窄屏自动换行 |
| 手机导航抽屉「刷题」 | 主导航第五项，与首页 / 问答 / 讨论 / 作品 / 我的并列 |
| `/more` 全部功能 | 「浏览」分组收录「刷题 · 题小星」，可直接搜索 |
| `/toolbox?category=practice` | 工具库「刷题」分类顶部的站内主卡 |
| `/toolbox/tixing` | 工具说明页，右上角「开始刷题」直接进 `/practice/` |
| 工具库数据 | 迁移 `154_practice_tixing` 给每个租户写入 `slug=tixing`、`url=/practice/`、`category=practice`、`sort_order=0` |

32 个题库、641 道题随构建产物一起发布。导入支持 Excel、CSV、JSON、Word、PDF 文本层、
TXT、Markdown；练习、模考、错题复习（FSRS）和学习统计在本机完成，没有账号与云端口令。

## AI 出题（用户自选模型）

题小星不内置云端模型，也不代管密钥。访问者在「设置 → AI 模型」里任选一个 OpenAI 兼容服务：
DeepSeek、通义千问兼容模式、智谱 GLM、Kimi / Moonshot、硅基流动、自定义接口，或本机 Ollama。
请求由浏览器直接发往用户配置的端点，不经过 Rubbish 服务器；API Key 只保存在本机数据库，
导出备份时会被剥离。Rubbish 后端安全头仅对 `/practice/` 子树把 `connect-src` 放宽为
`'self' blob: https: http:`，以允许任意 HTTPS 服务与本机 / 局域网 Ollama，主站其余页面不变。

- 入口：`/practice/ai`；题小星桌面侧栏、移动底栏与学习台都有「AI 出题」入口。
- 出题：填主题 / 知识点、难度、题型（单选 / 多选 / 判断 / 填空 / 简答）、题量与补充要求，
  模型返回结构化题目，前端校验、去重、纠偏后组装成卷。
- 作答与批改：用户交卷后，选择 / 判断 / 填空在本机判分，简答题由同一模型对照参考答案与
  关键词批量阅卷；模型不可用时自动退回本地关键词判分。
- 本机记录：整套题、作答与评分保存在浏览器 localStorage（`tixing.ai.practice.v1`），最多 30 套；
  不带 API Key。
- 可选上传：用户在结果页点「上传记录到 Rubbish」才会调用 `POST /api/ai-practice/records`，
  登录态复用 Rubbish 现有会话；支持列表、取回与删除，只允许访问本人当前租户的记录。
  接口拒绝包含 `apiKey` 等凭据键的 payload，JSON 体积上限 256 KB，`client_id` 幂等 upsert。

## 数据与接口

- 表 `ai_practice_records`（迁移 `155_ai_practice_records`）：`(tenant_id, user_id, client_id)` 唯一，
  含摘要字段与 `payload` JSONB，启用 PostgreSQL 租户 RLS。
- 测试：`tests/test_ai_practice_records.py`、`tests/test_migration_155_ai_practice.py`。
- 测试：`tests/test_migration_154_practice_tixing.py`（可重复执行、每租户一份、可回滚）。

## 源码与子路径构建

原独立仓库在融入 Rubbish 后已按下线处理，站内以 `apps/frontend/public/practice/` 的构建产物为准。
子路径适配（`VITE_BASE_PATH`）使路由 basename、静态资源、PWA 的 `scope` / `start_url` /
icons / shortcuts 与 Service Worker 的 `navigateFallback` 都跟着基路径走；不设变量时仍是 `/`。
若将来要改题小星源码，需先从已有镜像或本地工作副本恢复源码后再按上面的命令重建。

重新生成静态产物（在已有题小星源码副本里执行）：

```bash
cd /path/to/ti-xing-offline-ai-practice
pnpm install --frozen-lockfile
VITE_BASE_PATH=/practice/ pnpm build
rm -rf <rubbish>/apps/frontend/public/practice
mkdir -p <rubbish>/apps/frontend/public/practice
cp -a dist/. <rubbish>/apps/frontend/public/practice/
```

产物约 5.9 MB（最大单文件是 PDF 导入用到的 `pdfjs/` 约 1.3 MB，其余为按路由拆分的 JS/CSS）。
不要手工改 `public/practice/` 里的文件，改上游后重新构建、整套替换。

## 托管与回退规则

- 前端构建把 `public/practice/` 原样复制到 `dist/practice/`。
- 后端 `spa_static_fallback`（`RUBBISH_STATIC_DIR` 开启时）：
  - `/practice` 307 到 `/practice/`；`/practice/` 与所有无扩展名深链（如
    `/practice/catalog`、`/practice/review?tab=wrong`）回落到 `practice/index.html`；
  - 缺失的带扩展名路径（`/practice/assets/x.js`、`/practice/icons/x.png` 等）返回真 404，
    不拿 HTML 冒充资源；
  - `index.html`、`sw.js`、`manifest.webmanifest` 返回 `Cache-Control: no-cache`，
    `.webmanifest` 明示为 `application/manifest+json`；带哈希的 `assets/*` 走正常静态缓存。
- 开发期 `vite.config.ts` 的 `practice-spa-fallback` 插件提供同样语义，保证 `npm run dev`
  与 E2E 也能验证深链和缺失资源 404。

## 测试

- 后端：`tests/test_migration_154_practice_tixing.py`（可重复执行、每租户一份、可回滚）。
- 前端单测：`src/lib/__tests__/toolbox-category.test.ts` 覆盖站内工具标签与路径判断；
  `src/components/__tests__/interactive-pages.test.tsx` 覆盖题小星主卡的站内链接与代价说明。
- E2E：`tests/e2e/practice.spec.ts` 覆盖 `/practice/` 首页、`/practice/catalog` 深链、
  缺失静态资源 404、工具库刷题主卡与详情页站内按钮。