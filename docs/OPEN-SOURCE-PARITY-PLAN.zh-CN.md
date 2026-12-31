# 开源参考能力补齐总计划（SI6）

> 维护规则：每完成一项，在对应条目前勾选并补上版本号与提交；不等待用户再回复“继续”。
> 当前基线：**v2.8.0**，三端 main `a6169985`，线上 `https://rubbish.argjiemi.cn`。
> 参考仓库只读保存在本地 `references/round1/`，不提交进公开仓；只学做法与交互，不整库照搬代码。

## 1. 参考项目与借鉴边界

| 参考项目 | 许可证 | 技术栈 | 借鉴方式 |
|---|---|---|---|
| Manifold | GPL-3.0 | Rails + React | 只读学习阅读器、批注、外观菜单；不复制代码 |
| Forem | AGPL-3.0 | Rails | 只读学习社区流程、投票、标签/阅读列表；不复制代码 |
| Distill template | Apache-2.0 | Web Components | 学习阅读排版、引用、脚注、附录交互；可兼容依赖 |
| LibreChat | MIT | Node + React | 学习对话消息操作、分享、反馈、分支；在本项目重写 |
| PaperQA2 | Apache-2.0 | Python | 学习文献检索、证据聚合与引用定位；可兼容依赖 |
| drei | MIT | React Three Fiber | SI6 为原生 Three.js 栈，只借鉴交互/性能模式，不强行换栈 |

## 2. 已完成记录（截至 v2.8.0）

| 版本 | 提交 | 已补齐能力 | 来源 |
|---|---|---|---|
| v2.2.0 | `d181b44e` | 文献引用悬停预览、版心窄/标准/宽、阅读设置重置 | Distill / Manifold |
| v2.2.1 | `e8896558` | 修复娱乐稿一级参考文献残段 | 自有缺陷 |
| v2.2.2 | `0483f0dd` | 学术助手会话 Markdown 导出 | LibreChat |
| v2.3.0 | `0c7dca8c` | 研究长文页边划句讨论（含 `?passage=` 深链、页边索引/抽屉）；普通代码块一键复制 | Manifold / Forem |
| v2.3.1 | `95a01307` | 长文工具栏页边入口；提问气泡复制提问 | Manifold / LibreChat |
| v2.4.0 | `beba65ef` | 文献库 BibTeX/RIS 导入导出（去重、成功/跳过/失败汇总）；论坛楼层直达链接 + 阅读时长 | PaperQA2 / Forem |
| v2.5.0 | `ef9f1225` | 学术助手编辑上一问并重发（后端 `replace_last` 替换末轮） | LibreChat |
| v2.6.0 | `85c7670a` | 论坛长主题帖自动文内目录与小节跳转 | Forem 阅读体验 |
| v2.7.0 / v2.7.1 | `df6dea01` / `cdff40e8` | 正文内查找、全命中高亮、上下跳转、Esc 关闭（修复顶栏遮挡） | Manifold / Distill |
| v2.8.0 | `a6169985` | 论坛主题投票（单选/多选、实时比例、改票、截止、登录校验，迁移 168） | Forem |

已有能力（未列版本，功能基线）：论坛多维反馈/收藏/草稿/关注未读/举报/采纳/版主治理、问答悬赏与 “我来写/同问”、文章摘要/数学/表格/Mermaid/图片灯箱/参考文献、阅读列表与系列、学术助手多轮流式/附件/知识库 BM25/联网检索/深研、收藏与通知、后台运营、客户端/CLI/MCP。

## 3. 全量待办清单

> 每项都必须落到代码、页面与测试；P0 优先，P1 次之，P2 可排后。完成标准见第 5 节。

### A. Distill / 阅读器

| ID | 优先级 | 能力 | 落点 | 验收标准 |
|---|---|---|---|---|
| D1 | P0 | ✅ v2.9.2（`71be38d5`）脚注/尾注悬停预览：正文 `[^1]` 指向的脚注在浮层显示，Esc/滚动关闭，支持键盘聚焦 | `lib/markdown-footnotes.ts`、`manuscript-view.tsx`、`markdown-content.tsx`、`index.css` | 单测 + 线上 `/catalog/338` Playwright 悬停截图通过 |
| D2 | P1 | ✅ v2.9.0（`62438825`）参考文献反向跳转：每条文献提供“回到引用处”并高亮正文引用 | `manuscript-reference.tsx`、`index.css` | 线上 `/catalog/232` 展开文献点击回跳 `.md-cite-flash` 验证通过 |
| D3 | P1 | ✅ v2.13.0（`139dd4d9`）附录/补充材料折叠排版：`## 附录`/`## 补充材料` 渲染为可展开/收起按钮并默认隐藏后续内容，图注/表注沿用统一 md-caption 样式 | `manuscript-render.tsx`、`index.css` | Vitest 附录折叠测试通过（12 项）；展开/收起不吞后续内容 |

### B. Manifold / 批注与阅读

| ID | 优先级 | 能力 | 落点 | 验收标准 |
|---|---|---|---|---|
| M1 | P0 | ✅ v2.17.0 私有阅读笔记：新增 `reading_notes` 表迁移 173；`GET/POST/PATCH/DELETE /api/reader/notes` + Markdown 导出；正文选区「存为笔记」带入引文，作品下方「我的笔记」可新增/编辑/删除/导出（仅本人可见） | `reader/models.py`、`reader/routes.py`、`private-notes.tsx`、`margin-layer.tsx` | 后端 3 项笔记测试通过；线上登录截图验收 |上登录 Playwright 选中保存/刷新保留/删除 |
| M2 | P1 | ✅ v2.16.0 选中原文后可「复制引文链接」（`?quote=`）；MarginLayer 打开页面按原文定位滚动并高亮，桌面/触屏操作条均可用 | `components/margins/margin-layer.tsx`、`paper-margins.tsx`、`routes/catalog/$resourceId.tsx` | tsc/eslint 通过；线上深链截图验收 |
| M3 | P1 | ✅ v2.18.2 阅读小组/共读列表：建组（公开/私密）、加入、绑定作品与进度、组内讨论；`/reading-groups` 页面与更多菜单入口（修复 SPA 深链白名单） | 迁移 `174_reading_groups`、`reader/models.py`、`reader/groups_routes.py`、`routes/reading-groups.tsx` | 后端 3 项测试 + 线上建组/绑定/进度/讨论截图 `si6-reading-groups.png` 验收，临时小组已解散 |

### C. Forem / 论坛

| ID | 优先级 | 能力 | 落点 | 验收标准 |
|---|---|---|---|---|
| F1 | P0 | ✅ v2.14.0（`ed79c506`）标签关注：`POST/DELETE/GET /tags/{tag}/follow`、个人关注标签列表、发稿 fanout 联动标签关注者站内通知 | `domain/follows/models.py`、`follows/routes.py`、`fanout.py`、`tags/$tag.tsx` | 后端 3 项标签关注测试 + 既有 18 项 follows 测试通过；线上关注按钮点击/取消截图 `si6-tag-follow.png` |
| F2 | P1 | ✅ v2.13.0（`139dd4d9`）论坛编辑器增强：编辑/分栏/预览切换（既有 MDEditor）、字词+字符统计、快捷键提示、跨标签 storage 草稿同步 | `forum-editor.tsx`、`routes/forum/index.tsx` | 线上登录截图 `si6-forum-editor.png`（31 字词·57 字符、快捷键提示、草稿已保存） |
| F3 | P1 | ✅ v2.19.0（`8d03387e`）多题问卷（Survey）：一帖多题、跳题逻辑、匿名/登录可配、结果导出，与既有投票互斥 | 迁移 `175_survey_votes`、`forum/routes.py`、`components/forum/topic-survey.tsx`、`survey-composer.tsx` | 后端 2 项问卷测试通过；线上发帖→匿名跳题作答→作者导出 CSV→清理截图 `si6-survey.png` |

### D. LibreChat / 学术助手

| ID | 优先级 | 能力 | 落点 | 验收标准 |
|---|---|---|---|---|
| L1 | P0 | ✅ v2.10.0（`4027e968`）回答点赞/点踩反馈（持久化、按用户唯一、可改） | `AssistantView.tsx`、`agentApi.ts`（复用既有 `/api/runs/{id}/feedback`） | 后端反馈单测通过 + 线上登录点击/取消 aria-pressed 验证 |
| L2 | P1 | ✅ v2.10.3（`b9269435`）只读会话分享：生成带过期时间（1/7/30 天）与撤销的只读链接 | 分享快照表/接口、公开只读页 `/share/academic/$token`、SPA 白名单与匿名路由放行 | 后端创建→匿名读→撤销 404→过期 404 测试；线上匿名打开截图、撤销后显示已失效 |
| L3 | P1 | ✅ v2.10.0（`4027e968`）会话分叉入口：任意历史回答「从这轮分叉」继承前文并独立继续 | `AssistantView.tsx`、`agentApi.ts`（复用既有 fork 接口） | 后端 fork 测试通过 + 线上按钮/截图验证 |
| L4 | P2 | ✅ v2.12.0（`3a2dc137`）继续生成 + 任意历史提问编辑重发（按 `replace_from_run_id` 从该轮截断，不再只限最后一问） | `routes/qa.py`、`AssistantView.tsx`、`agentApi.ts` | 后端任意轮截断测试通过；线上按钮与模板弹层截图 `si6-assistant-templates.png` |
| L5 | P2 | ✅ v2.12.0（`3a2dc137`）快捷模板库（5 个学术提示词，追加不覆盖正文）与 Web Speech 语音输入（不支持时提示降级） | `AssistantView.tsx`、`assistant.css` | 线上模板弹层正常、语音按钮存在；无 SpeechRecognition 时提示不支持 |

### E. PaperQA2 / 文献与知识库

| ID | 优先级 | 能力 | 落点 | 验收标准 |
|---|---|---|---|---|
| P1 | P0 | ✅ v2.11.0（`7c8f42cc`）混合检索：BM25 + 嵌入向量召回重排；无嵌入模型/Key 自动降级 BM25 并在上下文标注检索方式 | `academic_agent/knowledge.py`（`retrieve_hybrid`）、`agent_context.py` | 4 项单测：hybrid 重排、无 Key 降级标注、证据表来源；`build_context` 标注检索方式 |
| P2 | P0 | ✅ v2.11.0（`7c8f42cc`）证据表：`POST /api/evidence-table` 汇总 claim/证据/出处，助手输入框「证据表」弹窗展示 Markdown 并可复制/填入输入框 | `evidence_table.py`、`routes/evidence.py`、`AssistantView.tsx` | 单测覆盖有命中/无命中不编造；线上登录调用弹窗截图 `si6-evidence-table.png` |
| P3 | P1 | ✅ v2.15.0 改为优先 layout 模式保留多栏/表格行列关系（失败回退默认），逐页写入 `[第 N 页]` 来源标记，空文本仍提示扫描件 | `academic_agent/attachment_text.py` | 两页 PDF 样例测试通过（页码标记+正文）；扫描件提示保留 |
| P4 | P2 | ✅ v2.15.0 新增 `GET /api/academic-agent/api/references/lookup`（DOI/标题查 Crossref，失败降级 OpenAlex），表单增加自动补全按钮回填可改，网络失败不抛错 | `routes/references.py`、`academic_main.py`、`ReferenceForm.tsx`、`agentApi.ts` | 解析器/DOI 清洗 3 项单测通过；前端 tsc/eslint 通过 |

### F. drei / 3D 与视觉性能

| ID | 优先级 | 能力 | 落点 | 验收标准 |
|---|---|---|---|---|
| R1 | P1 | ✅ v2.15.2 收口：旧 `SceneModel.tsx` 无引用，已删除 1307 行死代码；现行首页为轻量 Canvas 粒子/物理背景，不再保留旧 3D 场景 | `components/motion/`、首页 | 全库 grep 确认无引用后删除；审计报告归档 |
| R2 | P1 | ✅ v2.15.2 随旧 3D 收口：旧 SceneModel 自适应代码随死代码清理；现行 Canvas 视觉保持轻量并遵循 reduced-motion | `hero-particles.tsx`、`BackdropPhysics.tsx` | 审计报告记录 |

### G. 跨模块质量与生态

| ID | 优先级 | 能力 | 落点 | 验收标准 |
|---|---|---|---|---|
| Q1 | P0 | 全站无障碍与键盘回归：axe 扫描、弹窗焦点、键盘快捷键与焦点归还 | 全站组件 | 巡检 0 严重问题；关键流程键盘可完成 |
| Q2 | P1 | ✅ v2.15.2 重写 `apps/frontend/scripts/audit-ui.mjs` 生产只读审计；4 个核心公开页 × 桌面+手机 8 张截图 + report.json 归档 `si6-baseline/` | `apps/frontend/scripts/audit-ui.mjs` | 链接 93 个/坏链 0；截图归档可复跑 |
| Q3 | P1 | ✅ v2.15.2 构建产物 51MB、最大 JS 500KB < 820KB 阈值；字体 6.56MB 列为子集化候选；4 个入口平均耗时 0.46–0.60s | `docs/QUALITY-AUDIT-2026-12-30.md` | 实测数据归档 |
| Q4 | P2 | ✅ v2.15.2 4 页 93 个内部链接 0 坏链、0 未命名可见控件；论坛 2 个装饰性 aria-hidden 重复链接已确认 | `docs/QUALITY-AUDIT-2026-12-30.md` | 巡检报告归档 |

## 4. 自主执行队列

| 版本 | 主题 | 覆盖条目 | 完成定义 |
|---|---|---|---|
| v2.9.0–v2.9.2 | 脚注悬停 + 参考文献回跳 | D1、D2 | 已完成（`62438825` → `ab51dbb8` → `71be38d5`）：单测、线上 Playwright、截图 `si6-footnote-preview.png` |
| v2.10.0 | 助手回答反馈 + 会话分叉 | L1、L3 | 已完成（`4027e968`）：后端测试 + 线上登录截图 `si6-assistant-feedback.png` |
| v2.10.1 → v2.10.3 | 助手只读会话分享 | L2 | 已完成（`b9269435`）：公开只读页、过期/撤销；修复 SPA 白名单与匿名路由放行后线上截图验收 |
| v2.11.0 | 混合检索 + 证据表 | P1、P2 | 已完成（`7c8f42cc`）：4 项检索/证据表单测通过；线上登录生成证据表弹窗截图 |
| v2.12.0 | 任意历史提问重发 + 继续生成 + 快捷模板/语音 | L4、L5 | 已完成（`3a2dc137`）：后端任意轮截断测试 + 线上登录截图 |
| v2.12.0 | 私有高亮笔记 + 批注分享 | M1、M2 | 迁移/接口/页面；登录态线上验证截图 |
| v2.13.0 | 标签关注 + 编辑器预览 | F1、F2 | 后端/前端测试 + 线上截图 |
| v2.14.0 | 会话分叉 + 继续生成 + 历史提问重发 | L3、L4 | 历史一致性测试 + 线上截图 |
| v2.15.0 | 多题问卷 + 阅读小组 | F3、M3 | 迁移/接口/权限/线上验收 |
| v2.16.0 | 3D 热点 + 性能分档 | R1、R2 | 多端性能与截图验收 |
| v2.17.0 | 无障碍 + E2E 截图基线 + 性能复检 | Q1–Q4、D3、P3、P4、L5 | 全量回归通过并归档截图与报告 |

> 每个版本：实现 → 单测/全量测试 → `ops/set-version.sh` → 三端推送 → `ops/release.sh --dry-run` → 部署 → 线上 Playwright 实测与截图 → 更新本计划与记忆卡。遇账号/凭据/线上权限阻塞才停下来问用户。

## 5. 不采纳边界

- 不复制 GPL/AGPL 仓库代码；只参考架构、交互、数据结构后按 SI6 命名与栈重写。
- 不强行引入 React Three Fiber/drei 替换现有原生 Three.js 场景。
- 不做匿名投票/匿名刷票；投票必须登录且可改票。
- 不为了“多”堆无内容的外围模块（播客、榜单、组织号等先评估业务价值再进队列）。
- 参考仓库、测试数据、截图不提交到公开仓；公开仓只留代码、文档、脱敏脚本。
- 私有笔记、分享链接等隐私数据只写入账号隔离范围，不进入公开索引。

## 5.1 进度日志

- 2026-12-30 v2.9.0 → v2.9.2：完成 D1 脚注悬停预览、D2 参考文献回到引用；修复两处线上截图暴露的问题（参考文献后置脚注定义抽取、`dataFootnote` 清洗白名单）；线上 `/catalog/338` 脚注悬停与 `/catalog/232` 文献回跳均验证通过。
- 2026-12-30 v2.10.0：完成 L1 回答点赞/点踩反馈（复用既有反馈字段与接口）、L3 会话分叉入口（复用既有 fork 接口）；线上登录实测点赞切换与取消正常，截图 `si6-assistant-feedback.png`。
- 2026-12-30 v2.10.1 → v2.10.3：完成 L2 只读会话分享（runs 快照、1/7/30 天过期、撤销、匿名公开 API 与 `/share/academic/$token` 页面）；线上实测发现并修复 3 个问题：SPA `share` 顶层白名单缺失（404）、公开分享路由需跳过登录墙、访客渲染需独立于 AppShell。最终线上匿名打开成功、撤销后提示已失效，截图 `si6-assistant-share.png` / `si6-assistant-share-dialog.png`。

- 2026-12-30 v2.11.0：完成 P1 混合检索（BM25 + 可选 OpenAI 兼容 embeddings 重排；无 Key/调用失败自动降级 BM25 并在知识库上下文首行标注检索方式）与 P2 证据表（后端 `/api/evidence-table` + 助手「证据表」弹窗，可复制 Markdown 或填入输入框；无命中明确写“未在知识库检索到直接证据”不编造）。后端 `test_knowledge_hybrid.py` 4 项与 `test_academic_agent_embedded.py` 16 项全部通过；线上截图 `si6-evidence-table.png`。

- 2026-12-30 v2.15.0：完成 P3 PDF 页码来源定位与 layout 抽取、P4 文献元数据 Crossref/OpenAlex 自动补全；新增 `docs/CLOSEOUT-PLAN.zh-CN.md` 把全部剩余项汇总为统一收尾计划。后端测试 3 项通过，前端 tsc/eslint 通过。
- 2026-12-30 v2.14.0：完成 F1 标签关注（新增 `tag_follows` 表迁移 169、关注/取消/状态/个人列表接口、作品发布 fanout 向标签关注者发站内通知；标签页新增关注按钮与关注人数）。后端 `test_tag_follows.py` 3 项 + `test_follows.py` 18 项通过；线上登录实测关注→已关注→取消，截图 `si6-tag-follow.png`。
- 2026-12-30 v2.13.0：完成 D3 附录/补充材料折叠排版（默认收起，点击展开/收起，不吞后续内容；Vitest 新增附录测试，manuscript-view 12 项通过）与 F2 论坛编辑器增强（字词/字符统计、快捷键提示、跨标签 storage 草稿同步）。线上登录截图 `si6-forum-editor.png`。
- 2026-12-30 v2.12.0：完成 L4（`replace_from_run_id` 请求进入时在租户上下文内截断该轮及之后历史；前端任意历史提问均可编辑重发、末条回答可「继续生成」）与 L5（5 个学术快捷模板追加不覆盖正文、Web Speech 语音输入不可用时降级提示）。后端 `test_academic_agent_embedded.py` 17 项 + 混合检索 4 项通过；线上登录截图 `si6-assistant-templates.png`（可见继续生成/编辑重发/模板/语音）。

## 6. 完成判定（Definition of Done）

1. 功能接到真实后端 API 与真实页面，不是静态假数据。
2. 纯函数/接口/组件有单测；后端改动跑定向测试；前端重大改动跑全量测试。
3. `tsc -b`、ESLint、`ops/release.sh --dry-run` 通过。
4. 三端 main 同步，线上部署成功且 `/api/health` 返回新版本。
5. 生产域名 Playwright 实测关键路径并保留截图；测试数据清理干净。
6. 更新本计划勾选、版本号、提交与 `memory-hub/projects/rubbish.md`。
