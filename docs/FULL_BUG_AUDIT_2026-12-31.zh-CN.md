# 全仓 Bug 扫描与依赖替代审计（2026-12-31，基线 v2.19.6 → v2.19.7）

本轮按“全代码扫描、能找到的真实缺陷全部修、能换成熟库的手写实现直接换”执行。扫描范围：后端 `apps/backend/app`（440 个 Python 文件、106,750 行）、前端 `apps/frontend/src`（742 个 TS/TSX 文件、138,452 行），外加 `alembic/versions`、测试与生产数据库约束/RLS 实查。

## 一、扫描方法与门禁

| 项目 | 工具/方式 | 结果 |
| --- | --- | --- |
| 后端静态检查 | `ruff check app`、`mypy app` | 通过（0 错误） |
| 后端安全扫描 | `bandit -r app -lll` | 无 Medium/High，Low 仅为既有 `assert`/测试边界 |
| 后端依赖漏洞 | `pip-audit` | 无已知漏洞 |
| 前端类型/规范 | `npm run typecheck`、`npm run lint` | 通过 |
| 前端依赖漏洞 | `npm audit`（官方 registry） | 修复后 `found 0 vulnerabilities` |
| 后端全量测试 | `uv run pytest -n auto -q` | **1595 passed, 16 skipped**（合入 2.19.6 后复跑通过） |
| 前端全量测试 | `npm test` | **143 文件 / 722 passed** |
| 前端生产构建 | `npm run build` | 通过（built in 36.23s） |
| 死代码扫描 | `vulture` 人工逐条复核 | 清掉 `word_core.py` 无效分支与未用参数；其余为 FastAPI 依赖签名/测试用参数，非死代码 |
| 生产只读巡检 | access log + PostgreSQL `pg_class/pg_policy/pg_constraint` 查询 | 无新增 5xx；发现并修复下列 DB 约束与 RLS 缺口 |

合入线上已部署的 2.19.6（github/main `8a685e39`，含 `ToolContext.submission_tasks()`、首页性能、阅读小组单查询聚合、176 迁移等）后，重新跑了 `ruff check`、`mypy`（0 错误）、后端全量 1595 passed / 16 skipped、前端 typecheck/lint/vitest 722 passed 与生产构建。合入后的迁移链唯一 head 为 `177_fk_rls_followup`。

## 二、已修复的真实缺陷

### P1：运行时错误 / 数据正确性 / 安全

1. **AI 作者工具调用路由函数签名错位**（`word_core_jobs.py`、`ai/tools.py`、`ai/author.py`）
   - v2.19.5 给 4 个投稿路由加了 `BackgroundTasks` 参数，AI 工具仍按旧位置传参，严格 `mypy` 报 5 处错误，线上对应的 AI 改稿/保存动作会运行时错位。
   - 修复：合入远端 2.19.6 的 `ToolContext.submission_tasks()` 方案，`_update_own`/`_save_body`/`_revise`/`revise_file` 统一以关键字参数调用新的路由签名，`mypy app` 0 错误。
2. **新迁移表缺失租户 RLS**（`alembic/versions/176_group_survey_guards.py`）
   - 生产实查发现 `forum_survey_votes` 有 `tenant_id` 却未启用 RLS、无策略；`github_star_claims` 未 `FORCE ROW LEVEL SECURITY`。其余租户表已启用并强制。
   - 修复：176 为 `forum_survey_votes` 补 `ENABLE/FORCE ROW LEVEL SECURITY` 与 `tenant_isolation` 策略（与既有表同表达式）并给四个阅读小组表补租户索引；177 为 `github_star_claims` 补 `FORCE ROW LEVEL SECURITY`。
3. **外键 `ON DELETE SET NULL` 与 `NOT NULL` 自相矛盾**（`forum/models.py`、`reader/models.py`、177 迁移）
   - 生产 `information_schema` 查出 `forum_topics.board_id` 与 `reading_group_works.added_by` 两处矛盾约束：删除被引用版块/用户会触发非空冲突。
   - 修复：`board_id` 改为 `ON DELETE RESTRICT`（帖子必须有版块）；`added_by` 改为可空并同步迁移。`review` 的 `assigned_by` 类型标注同步为 `int | None`。
4. **奖励/通知 best-effort 失败后 rollback 过期 ORM，响应阶段 `MissingGreenlet` 500**
   - 涉及 `forum/routes.py`（发帖/回帖奖励失败）、`library/routes.py`（合集加作品、订阅并发）、`follows/routes.py`（关注/订阅/标签并发 `IntegrityError`）、`gamification/routes.py`（GitHub Star 并发登记、角色申请通知失败）、`catalog/routes.py`（预览资产批量重建任一条失败即污染整批循环）。
   - 修复：`rollback` 前缓存纯量 ID/字符串，失败分支 `refresh` 或重查依赖对象；批量重建按纯量 id 循环并重查资源；补回归测试 `test_forum_post_and_reply_survive_reward_failures`、`test_catalog_preview_rebuild_reports_failure_without_crashing`（修复前会 500）。
5. **论文大文档 CSV 导出可被公式注入**（新增 `app/core/csv_safety.py`；`exporters.py`、`forum/routes.py`、`api/admin.py`）
   - 问卷导出的题目/选项、管理后台审计/周期报表中的用户可控字段原样写 CSV；Excel/WPS 打开可执行 `= + - @` 公式。
   - 修复：共享 `csv_safe_cell`（含前后空白、全角 `＝＋－＠` 与 Tab/CR），所有后端 CSV 导出统一走 `write_csv_row`；补导出集成测试。
6. **docx zip bomb 防护缺失**（`fileformat.py`、`manuscript.py`、`word_core.py`）
   - 50 MB 上传限制只约束压缩包，解压后 XML 可膨胀到数 GB；mammoth/python-docx/pandoc 会直接吃进内存。
   - 修复：`docx_archive_within_limits` 限制 4096 条目 / 单文件 128 MB / 总解压 256 MB；在 `detect_format`、转换入口、核心件解析入口统一拦截；补单测。
7. **阅读小组**（`reader/groups_routes.py`）
   - `mine=true` 原来返回全部公开小组（而非“我创建的 + 我加入的”）；列表接口存在最多约 300 次 N+1 查询（远端 2.19.6 改为单条 SQL 聚合，测试锁定仅 1 条 SELECT）；本地叠加修复创组/发言空白内容、绑定作品公开性校验、`join_group` / `add_group_work` 并发 `IntegrityError` 回滚后访问过期对象、owner 查询租户过滤与 `added_by: int | None` 类型标注。已补测试。
8. **阅读笔记**（`reader/routes.py`）
   - 导出接口返回类型声明与真实 `PlainTextResponse` 不符、底部 import 触发 E402；空白笔记可写入；私有/未公开作品可被绑定笔记并泄露存在性。已修复并补测试。

### P2：依赖与手写实现替代

- **前端练习 CSV 导出改用已安装的 PapaParse**（`src/practice/lib/csvExport.ts`）：删除手写引号/换行转义，保留原有公式注入防护（含全角与前置空白）并新增 `csvExport.test.ts`。
- **`ws` 传递依赖升级**：`npm audit` 发现 dev 依赖 `happy-dom → ws@8.23.1` 高危 advisory，通过 `package.json` `overrides.ws=^8.23.4` 升级锁文件，审计清零。生产依赖此前已无漏洞。
- **已在使用、无需重复替换的库**：`pyotp`(2FA)、`cachetools`、`dkimpy`、`PyJWT`、`bcrypt`、`citeproc`、`defusedxml`、`PyMuPDF/pymupdf4llm`、`mammoth`、`pypandoc`、`markdownify/markdown-it-py`、`rank-bm25`、`tiktoken`、`litellm`、`httpx`、`redis`、`tenacity`、`imagesize/filetype`；前端 `rehype-sanitize`、`PapaParse`、`jsdiff`、Mermaid `securityLevel: 'strict'`。
- **评估后暂不替换**：`markdown-footnotes.ts` 的脚注提取+悬停交互依赖现有 DOM 结构且已有单测，换 remark 插件收益低、回归面大；Mermaid 输出已由 strict 模式约束，未再叠加 DOMPurify 以免误伤标签/foreignObject。

### P3：死代码 / 清理

- `word_core.py`：删除 `if False else full_md` 无效分支、`sub_id` 未用参数。
- 清理 `reader/routes.py` 底部 import 并统一顶部导入；格式化本轮触及的后端文件。
- `ruff`/`mypy` 全绿；`git` 中历史废弃入口/旧品牌未重新引入。

## 三、生产验证（v2.19.7 已部署）

- 发布：`ops/release.sh` 输出 `RELEASE_OK 2.19.7 @ 6bfacfeb399f00bfc129d490d65f4c6b3ae3889a slot=blue`；`/api/health` 返回 `{"status":"ok","version":"2.19.7"}`，首页 HTTP 200，`/opt/rubbish-app/RELEASE` 版本 2.19.7、commit `6bfacfeb399f00bfc129d490d65f4c6b3ae3889a`、静态入口 `/assets/index-DSMKR-GK.js`。
- 迁移：生产 `alembic_version=177_fk_rls_followup`；`reading_group_works.added_by` 为 `is_nullable=YES`；`fk_forum_topics_board_id` 的 `confdeltype=r`（RESTRICT）；`forum_survey_votes` 与 `github_star_claims` 的 `relrowsecurity=t, relforcerowsecurity=t`。
- 线上巡检：部署后（2026-12-31 07:30 UTC 起）Nginx 访问日志无 5xx；`scripts/audit-ui.mjs` 对首页、`/catalog`、`/forum`、`/toolbox/academic` 做桌面+手机巡检，8 张截图、页面全部 200、无未标注控件/缺 alt 图片/无标签输入框，95 个站内链接 0 死链。

## 四、未改动的观察项

- `require_2fa_for_admin` 生产默认关闭，属于管理员账号策略：直接开启可能把未完成 TOTP 绑定的管理员锁在门外，需先确认管理员绑定状态再单独变更，本轮不擅自开关。
- `markdown-footnotes` 手写提取器、Mermaid 严格模式保留原实现；如后续升级 Mermaid 或需要 GFM 脚注完整语法，再评估替换。
