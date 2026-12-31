# 质量巡检报告（2026-12-30，基线 v2.15.1）

本报告记录 Q1–Q4 与代码清理的实际检查结果；所有访问均为生产只读巡检，不提交表单、不写业务数据。

## Q2 截图基线与 Q4 入口巡检
- 脚本：`apps/frontend/scripts/audit-ui.mjs`（重写为生产只读审计，不再指向旧离线副本与合成 token）。
- 运行命令：`AUDIT_BASE=https://rubbish.argjiemi.cn AUDIT_OUT=<归档目录> node scripts/audit-ui.mjs`。
- 结果：4 个核心公开页面（`/`、`/catalog`、`/forum`、`/toolbox/academic`）× 桌面 1440×1000 + 手机 390×844，共 8 张截图归档到 `si6-baseline/`。
- 内部链接：93 个去重链接，坏链 **0**。
- 基础无障碍：未命名可见控件 0、图片缺 `alt` 0、输入缺标签 0。论坛列表有 2 个 `aria-hidden` 的装饰性缩略图重复链接，已从可见控件统计中排除，属于有意隐藏。

## Q3 性能预算复检
- 构建产物 `apps/frontend/dist` 约 51 MB；最大 JS chunk `pdf-*.js` 500,135 字节（低于 820 KB 告警阈值），其次 `markdown-content` 442 KB、`shell-deps` 336 KB。
- 最大单个静态资源为中文字体 `noto-serif-sc-*.woff2`（6.56 MB），是后续若要继续压缩体积时的首要候选（建议做字形子集化，但需保持现有视觉）。
- 生产入口 TTFB/总耗时三次平均：`/api/health` 0.461s、`/` 0.493s、`/catalog` 0.497s、`/forum` 0.596s，均远低于超时阈值；未发现需要立即处理的慢接口。

## Q1 无障碍基础回归
- AppShell / MobileAppShell 已有 skip-to-content 链接与 `<main id="main-content" tabIndex={-1}>`。
- 上述 4 页基础扫描 0 个未命名可见控件、0 张缺 alt 图片、0 个无标签输入。
- 深度 axe 规则（颜色对比、完整焦点陷阱逐项）仍需专门依赖扫描，未在本轮冒充完成。

## 代码清理与模块化
- 删除长期未被任何路由/组件引用的旧 3D 组件 `apps/frontend/src/components/motion/SceneModel.tsx`（1307 行死代码）；现行首页动态视觉走轻量 Canvas 粒子（`hero-particles.tsx`、`BackdropPhysics.tsx`）。
- `apps/frontend/scripts/audit-ui.mjs` 从旧离线副本路径（指向个人目录与合成 token）重写为可复用的生产只读审计脚本，移除旧路径配置。
- R1/R2 旧 3D 任务据此收口：不再为已废弃的 SceneModel 继续堆代码，相关验收转为现有 Canvas 视觉的性能与可访问性检查。
