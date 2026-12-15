# Rubbish MCP

Rubbish 的个人 Token 接入层。远程和本地共用同一套工具清单，底层调用站内现有接口，不复制权限逻辑。

## 能做什么

- 检索：站内论文与论坛一起搜，按学科、年份、作者、DOI、版块筛选。
- 阅读：题录、摘要、公开 Markdown 正文、相关研究、作者主页。
- 引用：BibTeX、RIS、GB/T 7714、APA 四种格式，缺字段会明确列出。
- 写作：规范确认、干跑检查、正文投稿、Word/PDF 原件预检与投稿、改题录、保存正文、修回重投、逐条回应、撤稿。
- 账户：查积分余额与已发表修订价格；已发表修订按次扣积分。
- 论坛：读主题、搜讨论；作者可发帖、改自己的帖子、删自己的帖子。
- 互评：看任务与匿名稿、接受/拒绝邀请、提交五维（荒诞刊为六维）报告。
- 编辑：四栏工作台、基础检查队列、候选人、指派、时间线、互评报告、终审。
- 助手层：7 条 MCP prompt（文献地图、论文精读、引用核查、修回回应、审稿报告、投稿体检、研究问题速答）与可挂载的 resources。

当前远程端点 45 个工具、7 条 prompt、5 类资源模板。工具会随账号角色与 Token 作用域过滤。

## 严格闸门

- Token 只存 SHA-256，明文只返回一次；作用域不能超过账号真实角色，调用时角色还会再验一次。
- 投稿必须 `confirm=true`、`idempotency_key` 和正文（或文件/外链），并先确认当前规范版本；敏感词、站内相似度、v1 快照与积分照常执行。
- 文件投稿远程上限 8 MiB；更大的文件走 CLI，MCP 不假装能传。
- 互评报告每维必须有评分理由和正文证据；编辑决定必须防陈旧，返修直接录用与低于 40 分破例仍走原有硬门槛。
- 已发表修订先看 `get_my_wallet`；服务端按次扣积分，余额不足直接拒绝。
- 所有关键写操作写审计；MCP 不是绕过站内规则的后门。

## 远程接入（推荐）

在站点 `设置 → AI 接入` 创建 Token，作用域按身份勾选。客户端配置：

```json
{
  "mcpServers": {
    "rubbish": {
      "type": "http",
      "url": "https://rubbish.argjiemi.cn/api/mcp",
      "headers": { "Authorization": "Bearer rbk_..." }
    }
  }
}
```

也支持 `X-API-Key: rbk_...`。端点说 JSON-RPC 2.0，支持 `initialize` / `tools/list` / `tools/call` / `prompts/list` / `prompts/get` / `resources/list` / `resources/templates/list` / `resources/read` / `ping`。传输为 JSON POST，暂不提供 SSE。

客户端认的字段并不一样，工具库详情页按预设生成，别把一份 JSON 复制到所有地方：

- Cherry Studio：`type: "streamableHttp"`，设置 → MCP 服务器 → 从 JSON 导入。
- Cursor：只写 `url` 与 `headers`，放进 `~/.cursor/mcp.json`。
- Claude Code：`claude mcp add --transport http rubbish <url> --header "Authorization: Bearer ..."`。
- 通用 HTTP：`type: "http"`。

页面上的「验一下这枚 Token」会当场发一次 `initialize` 和 `tools/list`，返回服务端版本与这枚 Token 可用的工具数。

## Skill 与自检

`tools/rubbish-skill/` 是给智能体的说明书，不绑定具体客户端：

- `SKILL.md`：六条不变量、工具地图、输出规范、失败处理。
- `references/workflows.md`：七条工作流的推荐顺序与参数组合。
- `scripts/doctor.py`：检查端点、Token、核心工具、prompt 与资源模板；`--smoke` 会真实跑检索、读稿与默认格式引用。

发布时打包为 `/assets/skills/rubbish-research.zip`，工具库详情页可直接下载。自检也可以单独跑：

```bash
python3 scripts/doctor.py --token rbk_... --smoke
```

工具清单按作用域过滤，所以 doctor 不比对固定总数，只确认 `get_context`、`search_papers`、`get_paper`、`get_paper_citation` 这些核心工具在不在。

## 本地 stdio

工具库的 MCP 详情页可直接下载单文件 `rubbish-mcp.py`；也可以从源码目录运行：

```json
{
  "mcpServers": {
    "rubbish": {
      "command": "python3",
      "args": ["/abs/path/rubbish-mcp.py"],
      "env": {
        "RUBBISH_API_TOKEN": "rbk_...",
        "RUBBISH_BASE_URL": "https://rubbish.argjiemi.cn"
      }
    }
  }
}
```

stdio 服务只做代理：工具清单从 `/api/ai/tools` 拉取，工具调用转发到 `/api/ai/tools/call`，prompts/resources 转发到 `/api/mcp`。客户端不需要跟着后端 schema 漂移。`submit_paper_file` / `preflight_submission_file` 传 `file_path` 时，stdio 会读取本地文件并转 Base64，再发给远程。

## 推荐顺序

1. `get_context` 看角色、Token 作用域、规范确认状态。
2. `get_editorial_rules`；必要时 `acknowledge_rules`（必须用户明确授权代确认）。
3. 做研究：`search_papers` → `get_paper` → `get_paper_fulltext` → `get_related_papers` → `get_paper_citation`。
4. 作者：`preflight_submission`（或 `preflight_submission_file`）→ `submit_paper`（或 `submit_paper_file`）→ `list_my_submissions`。
5. 修回：`get_my_submission` → `save_my_submission_body` / `update_my_submission` → `resubmit_my_submission`。
6. 互评：`list_my_review_assignments` → `get_review_task` → `accept_review_assignment` → `submit_review_report`。
7. 编辑：`get_editor_workbench` / `list_triage_queue` → `triage_submission` / `assign_reviewer` → `get_submission_reports` → `decide_submission`。
8. 论坛：`search_forum` / `get_forum_topic` 读；`list_my_topics` / `publish_forum_topic` / `edit_my_topic` / `delete_my_topic` 写。
9. 已发表修订：`get_my_wallet` → `revise_published_submission`。

## 故障排查

- 401：Token 撤销/过期，或请求没带 `Authorization` / `X-API-Key`。
- 403 `missing_scope`：到设置页给这个 Token 加作用域，或按角色新建。
- 403 `role_required`：账号真实角色不够，Token 作用域不能替代角色。
- 409 `stale_decision` / `stale_revision`：作品状态或版本变了，重新读时间线/报告再决定。
- 413 / 文件过大：远程 MCP 单文件上限 8 MiB，改用 CLI。