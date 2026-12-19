# Rubbish 学术助手 · 智能体迁入基线

本目录是原独立项目 **Moneyhelper** 的完整智能体源码迁入基线，不是线上当前的精简原生版。

- **来源**：`badhope/moneyhelper`，版本 `4.27.2`，提交 `5e11797`（2026-11-25）
- **原许可**：MIT，见本目录 `LICENSE`（版权归原作者 badhope）；迁入后继续保留该许可与版权声明。
- **迁入日期**：2026-12-20

## 已迁入内容

| 部分 | 内容 |
| --- | --- |
| 后端 | `backend/app/` 543 个 Python 文件：FastAPI 入口、对话与 SSE、LangGraph 多智能体编排（supervisor）、工具层、长期记忆、Agent Studio、长任务、调度、MCP、SQLite 数据层与各业务域 |
| 后端测试 | `backend/tests/` 157 个测试文件及夹具 |
| 前端 | `frontend/src/` 266 个 TS/TSX 文件：对话主界面、会话栏、右侧工作台（文件/预览/浏览器）、财务工作区 22 个视图、设置中心与 Agent Studio 配置页 |
| 文档 | `docs/**/*.md`（架构、Agent、Studio、模块地图等参考文档）与 `README*.md`、`CHANGELOG.md` |
| 运行配置 | 后端 `requirements*.txt`、`pyproject.toml`、`run.py`；前端 `package*.json`、Vite/TypeScript/Vitest/Playwright 配置；根目录开发脚本、Docker 配置与 CI 工作流参考 |

未迁入构建产物、桌面壳与运行数据：`node_modules/`、`dist/`、`build/`、`releases/`、`site/`、`desktop/`（Tauri 桌面打包壳）、`backend/data/`、日志、缓存与个人数据。

## 当前状态（重要）

- 这里只是**源码整包迁入**，尚未接入 Rubbish 的登录、租户、路由、主题或生产部署。
- 线上 `/toolbox/academic` 目前仍由 Rubbish 原生模块提供：
  - 后端：`apps/backend/app/domain/academic/`、`apps/backend/app/interfaces/http/academic/`
  - 前端：`apps/frontend/src/academic/`、`apps/frontend/src/routes/toolbox/academic.tsx`
- 原项目的品牌、财政/理财业务文案与工具仍在快照里保持原样，方便先对照原行为，后续分批替换为学术主题与学术工具。

## 后续改造顺序

1. **跑通基线**：在本目录按原项目方式启动后端与前端，确认对话、会话、工具与 Studio 能启动。
2. **接入 Rubbish 壳层**：统一 Rubbish 登录与用户身份，去掉第二次登录；路由挂到 `/toolbox/academic` 的原生页面体系，不做整页外跳或 iframe；套用 Rubbish 纸色/墨绿主题。
3. **迁智能体内核**：对话会话（SSE）、LangGraph supervisor 多智能体、工具调用与审批、长期记忆、Agent Studio（角色/技能/提示词/约束/Hook/市场）、工作台、定时任务与 MCP。
4. **财政转学术**：把账本/持仓/税务/总账/采购等工具和提示词，逐项换成学术场景（文献、阅读、写作、项目、引用、投稿、审稿、数据分析、研究计划等）；确定性计算与可溯源原则保留。
5. **收编现有原生视图**：现有总览/研究日志/项目/待办/文献/工具六视图逐步并入完整 Agent 工作台，或作为快捷面板保留；全部验收后再替换线上入口。

## 原项目主要业务视图（22 个）

`overview`、`autopilot`、`holdings`、`market`、`ledger`、`health`、`strategy`、`research`、`statements`、`review`、`paper`、`connect`、`tax`、`budget`、`external`、`debts`、`gl`、`expenses`、`procurement`、`longtask`、`ecommerce`、`bank`（见 `frontend/src/lib/views.ts`）。