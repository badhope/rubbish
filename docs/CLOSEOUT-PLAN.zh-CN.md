# 尚未完成项汇总计划（收尾总计划）

> 汇总自 `docs/OPEN-SOURCE-PARITY-PLAN.zh-CN.md`，把剩余工作合并为“收尾批次”，不再拆成多轮零散推进。
> 当前基线：v2.15.0。

## 本轮已完成（v2.15.0）

- [x] **P3 PDF 结构化解析**：`attachment_text.py` 改为优先 `extraction_mode="layout"` 保留多栏/表格行列关系，失败回退默认抽取；每页写入 `[第 N 页]` 来源标记供引用定位；空文本提示扫描件。测试：`tests/test_pdf_structure_reference_lookup.py`。
- [x] **P4 文献元数据自动补全**：新增 `GET /api/academic-agent/api/references/lookup`（DOI/标题 → Crossref，失败降级 OpenAlex，网络失败不抛 500）；`ReferenceForm.tsx` 增加“按 DOI / 标题自动补全”按钮并回填可改；解析器与 DOI 清洗测试通过。

## 收尾批次剩余项（按同一批验收）

### M. Manifold 批注与共读
- [x] **M1 私有高亮与个人笔记（v2.17.0）**：迁移 173 `reading_notes`；reader notes 增删改查 + Markdown 导出；选区「存为笔记」、笔记面板按作品聚合并可编辑/删除/导出，仅本人可见；后端测试 3 项通过。
- [x] **M2 批注/段落分享锚点（v2.16.0）**：选区浮条/触屏条增加「复制引文链接」，生成 `?quote=` 直达链接；打开后按原文定位滚动并高亮；tsc/eslint 通过。
- [x] **M3 阅读小组/共读列表（v2.18.0）**：迁移 174 四张表，建组/加入/绑定作品/更新进度/组内讨论接口与私密小组权限；新增 `/reading-groups` 页面和更多菜单入口；后端测试 3 项通过。

### F. Forem 论坛增强
- [ ] **F3 多题问卷 Survey**：一帖多题、跳题逻辑、匿名/登录可配、结果导出；兼容既有单选/多选投票，迁移/接口/页面/测试齐全。

### R. drei 3D 体验
- [x] **R1 3D 交互热点（收口）**：确认旧 `SceneModel.tsx` 无任何引用，已删除 1307 行死代码；现行首页视觉使用轻量 Canvas 粒子/物理背景，不再保留旧 3D 场景。
- [x] **R2 资源设备分档（随旧 3D 收口）**：旧 SceneModel 的 DPR/质量自适应代码随死代码一并清理；现行 Canvas 视觉保持轻量并受 reduced-motion 控制，记录见 `QUALITY-AUDIT-2026-12-30.md`。

### Q. 质量门禁
- [ ] **Q1 无障碍回归（基础通过，深度 axe 待补）**：4 页基础扫描 0 未命名控件/0 缺 alt/0 无标签输入，skip-link 与 main 已存在；完整 axe 规则与弹窗焦点陷阱待专门补测。
- [x] **Q2 截图基线**：重写 `apps/frontend/scripts/audit-ui.mjs` 生产只读脚本；4 核心公开页 × 桌面+手机共 8 张截图与 report.json 归档 `si6-baseline/`。
- [x] **Q3 性能预算复检**：构建产物 51MB，最大 JS 500KB < 820KB 阈值；字体 6.56MB 列为后续子集化候选；4 个入口平均耗时 0.46–0.60s，详见 `QUALITY-AUDIT-2026-12-30.md`。
- [x] **Q4 入口巡检**：4 页 93 个内部链接 0 坏链、0 未命名可见控件，报告归档 `QUALITY-AUDIT-2026-12-30.md`。

## 统一验收口径
1. 后端新增能力必须有迁移（如需）+ API 单测；前端改动 `tsc -b`、ESLint、release dry-run 通过。
2. 所有 UI 改动线上登录实测并截图，临时测试数据清理。
3. 每个批次同步勾选主计划 `docs/OPEN-SOURCE-PARITY-PLAN.zh-CN.md` 并更新记忆；三端 main 同步。
