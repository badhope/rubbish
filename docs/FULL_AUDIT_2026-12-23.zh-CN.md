# 全量代码体检与加固记录（2026-12-23，1.81.43）

> 范围：`apps/backend/app` 与 `apps/frontend` 全量源码、依赖锁文件、CI 质量门与生产只读巡检。本文只记已落地、可复现的结果。

## 一、修掉的真实缺陷

1. **学术助手会话分叉/删除运行时报错**：`db/_core.py` 缺少 `write_txn`，`history_pending.py` 缺少 `uuid_hex` 导入，调用 `delete_session` / `fork_session` 会直接 `ImportError` / `NameError`。已补齐基于写锁的 `BEGIN IMMEDIATE` 事务与缺失导入，并让分叉复制附件、来源与步骤字段；新增 HTTP 全链路回归测试。
2. **编辑部候选池 work 分支 500**：查询排序用了不存在的 `Submission.created_at`，已改为 `submitted_at`；新增 `content_type=work` 回归测试。
3. **模型日志调用参数错误**：`llm_stream.py` 在降级路径调用 `logger.warning(..., error=...)`，该关键字在标准 `logging.Logger` 不存在，一旦触发会二次抛出 `TypeError`；已改为位置参数格式化。
4. **回填脚本租户上下文类型错误**：`backfill_word_core.py` 把字符串写进只接受 `UUID` 的 `ContextVar`，已改为写入真实 UUID，并在读取 `markdown_path` 前做空值保护。
5. **学术助手临时目录**：`/tmp` 固定路径改为系统临时目录加 UID 子目录、检查符号链接并限制为 0700 权限。
6. **清理**：删除两个永久 skip 的旧论坛归档测试（约 450 行，功能已移除）。

## 二、静态质量与安全

- **Ruff**：`ruff check .` 与 `ruff format --check .` 全部通过；修复存量 lint/format 问题。
- **Mypy strict**：CI 口径（排除已归档的 submission/ingest/review 四个目录）从 395 errors 降到 **0**，覆盖 375 个源文件；补齐函数签名、泛型参数、门面显式导出，并保留 `sse-starlette` 实例级退出事件的有意覆写说明。
- **Bandit**：`--severity-level medium` 从 5 个 Medium 降到 **0**：
  - 会话置顶/归档 SQL 改为三个硬编码常量分支，不再拼接列名；
  - 联网搜索抓取集中到仅允许 HTTPS 的 `_fetch_html`；
  - 本机地址比较与临时目录分别消除误报和真实风险。
- **依赖安全**：`pypdf 6.21.4 → 7.2.0`（CVE-2026-150312）；前端 `parse5` 用 overrides 固定到 `8.1.1`（GHSA-wp8c-jm64-5g84）。`pip-audit` 对 190 个后端运行依赖报 **0 已知漏洞**；`npm audit --omit=dev --audit-level=high` 报 **0 vulnerabilities**。
- **FastAPI 启动契约**：含 `JSONResponse` 分支的学术助手路由统一声明 `response_model=None`，避免把 `dict | JSONResponse` 当 Pydantic 返回模型导致启动失败；全量测试已覆盖应用启动。

## 三、验证结果

| 项 | 结果 |
|---|---|
| 后端 pytest（`-q -n auto`） | **1429 passed, 4 skipped** |
| 前端 `tsc -b --noEmit` / `eslint .` | 通过 |
| 前端 Vitest | **110 个文件 / 556 项通过** |
| 前端生产构建 | 通过（Vite 8 / Rolldown） |
| 后端 Ruff / Mypy / Bandit Medium | 0 问题 |
| 依赖审计 | Python 0 / 前端生产依赖 0 |

## 四、技术选型结论：为什么不重写语言

- **后端保留 Python + FastAPI + SQLAlchemy async + PostgreSQL RLS**：核心资产是十余万行领域逻辑、异步事务、多租户 RLS、Word/PDF 转换与学术助手生态；整体换 Go/Rust 属于高风险重写，带不来与成本匹配的收益。性能与正确性瓶颈已通过类型门禁、SQL/日志缺陷修复和 Rust 工具链（ruff、uv）治理。
- **已经采用更合适的开源组件**：前端为 React 19 + TypeScript + Vite 8（Rolldown）；搜索为 Rust 写的 Meilisearch；依赖管理与 lint 用 Rust 工具（uv、ruff）；PDF/文档转换使用 PyMuPDF/pypdf；数据库为 PostgreSQL 17。
- **后续替换原则**：只对可量化热点（例如独立批量 PDF/图片处理 worker、超高并发检索或需要原生性能的 CLI）引入 Rust/Go 小服务，并用契约测试包裹；不再做整站语言迁移式“大手术”。

## 五、文档修正

`docs/ARCHITECTURE.zh-CN.md` 与 `docs/ARCHITECTURE.md` 原先称 submission/review/ingest 路由未挂载，与实际模块注册表不符，已按当前 `/api` 模块挂载方式改正。
