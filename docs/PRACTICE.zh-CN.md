# 站内刷题 · 题小星

工具库「刷题」书架里自带一套离线题库：题小星（TiXing）。它由站方自己托管在
`/practice/`，不是外跳链接；断网可用，题目与作答记录只留在访问者本机浏览器。

## 位置与入口

| 入口 | 说明 |
| --- | --- |
| `/practice/` | 题小星独立小站（Web / PWA，可添加到主屏幕离线用） |
| `/toolbox?category=practice` | 工具库「刷题」分类顶部的站内主卡 |
| `/toolbox/tixing` | 工具说明页，右上角「开始刷题」直接进 `/practice/` |
| 工具库数据 | 迁移 `154_practice_tixing` 给每个租户写入 `slug=tixing`、`url=/practice/`、`category=practice`、`sort_order=0` |

32 个题库、641 道题随构建产物一起发布。导入支持 Excel、CSV、JSON、Word、PDF 文本层、
TXT、Markdown；练习、模考、错题复习（FSRS）和学习统计在本机完成，没有账号与云端上传。
可选的 AI 讲题只在访问者本机运行 Ollama / llama.cpp，默认关闭。

## 源码与子路径构建

上游仓库：<https://github.com/badhope/ti-xing-offline-ai-practice>。子路径适配已合并进
上游 `main`（PR #54，提交 `8652e8e`）：路由 basename、静态资源、PWA 的 `scope` /
`start_url` / icons / shortcuts 与 Service Worker 的 `navigateFallback` 都跟着基路径走；
不设变量时仍是 `/`，桌面端与 APK 不受影响。

重新生成静态产物：

```bash
git clone https://github.com/badhope/ti-xing-offline-ai-practice.git /tmp/tixing
cd /tmp/tixing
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