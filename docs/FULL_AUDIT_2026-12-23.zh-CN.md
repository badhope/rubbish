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

## 六、第二轮全量优化（1.81.44）

1. **首屏体积**：英文词典（167 KB）拆为懒加载块，中文首屏 JS gzip 约 374 KB → 319 KB；英文语言切换等待词典加载后再应用，避免中英闪烁。
2. **翻译运行时**：无中文文本跳过全部模式正则；翻译结果有界缓存（4096 条）；`I18nRuntime` 用 layout effect 首帧前翻译，去掉重复 DOM 遍历。
3. **图片加载**：私信头像、提及头像、刷题图、积分封面、想法配图、论坛封面预览补齐 `loading="lazy"` / `decoding="async"`。
4. **数据库访问**：`users.py` 学科校验一次查询复用；`forum` 合并主题帖预取目标关注集合，消除循环内查询。
5. **实测**：本地真实 Chromium 验证中文首屏词典请求 0 次、英文首屏与站内切换各 1 次且翻译正确；TypeScript / ESLint / 全量 Vitest / 生产构建通过；后端全量 pytest、Ruff、mypy、Bandit 通过。

## 七、第三轮全量优化（1.81.45）

1. **结构请求过滤**：`WorkShelf`、`RelatedReading`、公开主页、目录列表、搜索、标签页只对 `!cover_image` 的作品调用 `useStructures`；有封面卡片不渲染层叠图，不再为它们请求结构数据。首页 hero 仅请求 `candidates` 的结构，不再夹带 `research`。
2. **首页请求去重**：`CommunityFeed` 与 `CommunityRail` 改为接收首页 `recent` 查询结果（最新 8 条），移除各自重复的 `/catalog?page_size=3`、`/catalog?page_size=5` 请求；二者用 `worksLoading` 保持骨架屏状态一致。
3. **首页停止轮询**：`useResources(params, enabled, live)` 新增第三参，首页三组列表传 `live=false`，去掉每分钟 3 次后台重取；目录/详情页实时计数轮询保持不变。
4. **验证**：TypeScript、ESLint、全量 Vitest（110 / 556）与生产构建通过；发布完成后在生产以移动视口复验首页接口数量与页面无报错。

## 八、智能体平台化第一步：刷题并入学术助手专项（1.81.46）

1. **信息架构**：删除独立 `practice` 一级 place，`/practice` 与 `/practice/*` 改由 `academic` place 拥有，并在其下增加「刷题专项」页面；`placeOf('/practice/...')` 返回学术助手，桌面页眉与移动抽屉不再出现独立刷题一级入口。
2. **前端入口**：`/toolbox/academic` 标签栏增加「刷题专项」链接，`AssistantView` 欢迎页增加专项插件卡片；`PracticeShell` 品牌改为「Rubbish 学术助手 · 刷题专项」并增加返回学术助手入口；首页站内工具卡、工具库横幅、页脚、路由元信息同步收口。
3. **智能体能力**：`academic_agent_tools.py` 新增只读 `list_my_practice_records`，读取当前租户/用户自己上传的 `AiPracticeRecord` 汇总，返回总数、平均正确率、总题数、正确数、总时长与最近记录摘要；不返回 payload，不泄露其他用户数据。提示词说明本地未上传记录服务端不可见。
4. **测试**：新增 `tests/test_academic_agent_practice_tool.py` 覆盖工具接线、统计汇总、返回条数限制与跨用户隔离；`places.test.ts` 覆盖刷题归入学术助手、独立 place 移除与一级导航收缩。
