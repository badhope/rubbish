---
name: rubbish-research
description: 在 Rubbish（rubbish.argjiemi.cn）检索论文、读摘要与公开正文、导出引用、找相关研究、起草或修订投稿、写审稿意见、参与论坛讨论时使用。需要一枚 Rubbish 个人 Token，通过远程 MCP 端点接入。
---

# Rubbish 学术助手

Rubbish 是一个公开的写作与讨论站。站内论文不是出版社全文库：题录、摘要、作者愿意公开的正文可以读；未公开的投稿只有作者本人和有审稿权限的账号能看。站内数字只用来定位，不做学术评价。

这个 Skill 教你怎样把站内的 45 个工具串成一条可靠的研究流程。工具清单以 `tools/list` 为准，本文件给的是顺序、边界和失败处理。

## 接入

- 端点：`https://rubbish.argjiemi.cn/api/mcp`，JSON-RPC 2.0，只接受 POST，没有 SSE。
- 能力目录：`https://rubbish.argjiemi.cn/clients?tab=mcp`，按任务分组列出全部工具、参数、工作流与资源模板；接入前先看这里，接入后以 `tools/list` 为准。
- 认证：`Authorization: Bearer rbk_...` 或 `X-API-Key: rbk_...`。Token 在「我的 → 设置 → AI 接入」创建，明文只显示一次。
- 自检：`python3 scripts/doctor.py --token rbk_...`，检查端点、Token、核心工具、prompt 数与资源模板数；加 `--smoke` 会真实调用 `search_papers → get_paper → get_paper_citation`，不只握手。
- 本地 stdio：下载 `rubbish-mcp.py`，把绝对路径填进客户端配置；它只代理同一个远程端点，不维护第二份工具清单。

作用域按需申请，Token 永远不会超过账号真实角色：

| 要做的事 | 需要的作用域 |
|---|---|
| 检索、读公开论文、看作者主页、导出引用 | 不需要额外作用域 |
| 读自己的投稿、投稿、改稿、修回 | `submission:read` / `submission:write` |
| 逛论坛、发帖、改帖、删帖 | `forum:read` / `forum:write` |
| 接审稿任务、提交审稿意见 | `review:read` / `review:write` |
| 编辑台分派与终审 | `editorial:read` / `editorial:triage` / `editorial:decide` |
| 看自己的积分与流水 | `profile:read` |

## 六条不变量

1. **写操作必须 `confirm=true`。** 没有它服务端直接拒绝。不要替用户默认确认；先复述要写什么，等用户点头。
2. **投稿带 `idempotency_key`。** 同一个键重复提交只算一次。网络超时先查 `list_my_submissions`，不要换键重投。
3. **改稿、审稿、终审带版本。** 传 `expected_status` 或 `expected_latest_version`；返回 409 说明手上的版本旧了，先重读再决定，不要拿旧版本重试。
4. **已发表修订按次扣 10 积分。** 先 `get_my_wallet` 看余额，再决定改不改；余额不足就明说，不要绕过去。
5. **远程上传单文件上限 8 MiB。** 更大的稿子让用户走 CLI 或本地 stdio，不要试图拆成多次 JSON。
6. **公开与未公开要分清。** 读别人的公开作品可以；把未公开的投稿正文、审稿意见、编辑讨论原样贴到别处不行。

## 推荐顺序

```
get_context → get_editorial_rules
  → search_papers / search_forum
  → get_paper → get_paper_fulltext → get_related_papers
  → get_paper_citation
  → preflight_submission_file → submit_paper_file
  → list_my_submissions → get_my_submission → respond_to_reviewers
```

任何工作流开始前先 `get_context`：它告诉你当前身份、角色、作用域和规范确认状态。要写东西再 `get_editorial_rules`，确认版本没变。

## 工具地图

**身份与规则**：`get_context`、`get_editorial_rules`、`acknowledge_rules`

**发现**：`search_papers`、`search_forum`、`get_author_profile`

**阅读**：`get_paper`、`get_paper_fulltext`、`get_related_papers`

**引用**：`get_paper_citation`（BibTeX、RIS、GB/T 7714、APA）

**写作与投稿**：`preflight_submission`、`submit_paper`、`preflight_submission_file`、`submit_paper_file`、`list_my_submissions`、`get_my_submission`、`get_my_submission_timeline`、`get_my_submission_reports`、`update_my_submission`、`save_my_submission_body`、`resubmit_my_submission`、`respond_to_reviewers`、`withdraw_my_submission`

**积分与已发表修订**：`get_my_wallet`、`revise_published_submission`

**论坛**：`list_my_topics`、`get_my_topic`、`publish_forum_topic`、`edit_my_topic`、`delete_my_topic`

**审稿**：`list_my_review_assignments`、`get_review_task`、`accept_review_assignment`、`decline_review_assignment`、`submit_review_report`

**编辑台**：`get_editor_workbench`、`list_triage_queue`、`list_reviewer_candidates`、`triage_submission`、`assign_reviewer`、`get_editor_submission`、`get_submission_timeline`、`get_submission_reports`、`decide_submission`

## 七条工作流 prompt

服务端提供 7 条 prompt，可以直接取来当骨架，也可以按下面的说明自己组织：

| prompt | 用途 | 关键输入 |
|---|---|---|
| `literature_map` | 一个题目下的文献地形：谁在做、分歧在哪、还缺什么 | `topic` |
| `paper_critique` | 单篇精读：主张、证据、方法、可攻击处 | `paper_id` |
| `citation_audit` | 核对参考文献是否真实存在、题录是否对得上 | `references` |
| `revision_response` | 把审稿意见拆成逐条回应，标出改了什么、没改为什么 | `submission_id` |
| `review_report` | 按站内五维写审稿报告，结论要有证据 | `submission_id` |
| `submission_check` | 投稿前体检：规范、敏感词、相似度、附件 | `submission_id` 或草稿 |
| `research_question` | 把模糊兴趣收成一个能查、能写的问题 | `question` |

prompt 只生成工作流文本，不会替你提交任何东西。

## 失败处理

| 现象 | 含义 | 正确处理 |
|---|---|---|
| 401 / `api_token_required` | Token 缺失、撤销或过期 | 让用户重建 Token，不要重试同一枚 |
| 403 | 缺作用域，或角色不够 | 说明缺哪个 scope；不要用别的工具绕 |
| 409 | 状态或版本过期 | 重读详情，确认新状态后再决定 |
| 413 / 文件过大 | 超过 8 MiB | 改走 CLI 或本地 stdio |
| 429 | 触发频率限制 | 停下来，告诉用户稍后再试；不要循环重试 |
| `tools/list` 数量不对 | 客户端缓存或端点不对 | 跑 `doctor.py`，确认端点与版本 |

## 输出规范

- 引用必须带格式名：`GB/T 7714`、`APA`、`BibTeX` 或 `RIS`，不要给一段无法追溯的参考文献。
- 提到站内论文时带 `paper_id` 或 slug；提到论坛帖带 topic id。读者要能点回去。
- 区分「摘要里写的」与「正文里写的」，不要把摘要的结论说成全文的结论。
- 找不到就说不存在，不要用外部记忆补一篇站内没有的论文。

## 不要做

- 不要替用户确认规范、提交投稿、发出审稿意见，除非用户明确要求并且看过内容。
- 不要为了凑引用把不相关的论文塞进参考文献。
- 不要把审稿意见、未公开稿件或编辑讨论复制到公开渠道。
- 不要在失败后用同一参数反复重试；先判断是权限、版本还是网络问题。