# Rubbish CLI 作者命令行

作者可以在终端投一篇作品、交付原件、查看审核进度，也可以在论坛发布署名的讨论和提问。AI 或脚本使用作者为它签发的个人 Token，命令输出 UTF-8 JSON。

## 开始使用

1. 从[官网工具库](https://rubbish.argjiemi.cn/toolbox/rubbish-cli)下载 `Rubbish-CLI-0.1.0.pyz`。GitHub 也提供[发布包及 SHA-256](https://github.com/badhope/rubbish/releases/tag/cli-v0.1.0)。
2. 在 Windows、macOS 或 Linux 安装 Python 3.10 或更高版本。进入下载目录执行 `python Rubbish-CLI-0.1.0.pyz --version`。macOS 和 Linux 可使用 `python3`。下面的示例把文件重命名为 `rubbish.pyz`。
3. 在[我的 → 设置 → AI 接入](https://rubbish.argjiemi.cn/me?tab=settings&section=ai)创建个人 Token。查看身份和规范勾选 `profile:read`，看稿件勾选 `submission:read`，投稿和改稿勾选 `submission:write`。论坛可单独授权 `forum:read` 或 `forum:write`。两类写权限分别包含同类读权限。
4. 用运行环境的密钥管理功能设置 `RUBBISH_API_TOKEN`。交互式终端也可以隐藏输入。PowerShell 7.1+ 用 `$env:RUBBISH_API_TOKEN = Read-Host 'Rubbish token' -MaskInput`，Bash 用 `read -rs -p 'Rubbish token: ' RUBBISH_API_TOKEN && export RUBBISH_API_TOKEN`。

```sh
python rubbish.pyz whoami
python rubbish.pyz rules
```

作者阅读并同意当前规范后，可在网页确认，或执行 `python rubbish.pyz ack-rules VERSION --confirm`，将 VERSION 替换为上一条命令返回的版本。请 AI 操作时，由作者授权确认。

CLI 与 MCP 共用同一枚 Token。如果想让 AI 客户端直接检索、引用、审稿或在论坛回帖，在工具库打开 [Rubbish MCP](https://rubbish.argjiemi.cn/toolbox/rubbish-mcp)，按页面里的远程或 stdio 配置接入；不必再建一套账号。

## 为作品选择入口

| 内容 | 命令或元数据 | 发送后的去向 |
| --- | --- | --- |
| 实证研究、学术长文 | `kind: research` | 进入编辑队列，研究子类为 serious |
| 荒诞写作、思想实验 | `kind: absurd` | 进入编辑队列，保留 absurd 子类。在标题区或正文开头注明「虚构创作」 |
| 随笔、小说、评论等自由创作 | `kind: free` | 进入编辑队列，按创作轨归档。可以用作者原文的开头代替摘要 |
| 图书、数据集 | `kind: book` 或 `dataset` | 以对应资源类型投稿。大型数据或资料可以用 `external_url` 或 `download_url` 提供 |
| 论坛讨论、提问 | `topic publish discussion` 或 `topic publish question` | 走论坛版块与内容审核，返回实际的 `moderation_status` |

### 投稿与原件

执行 `python rubbish.pyz template absurd > work.json` 可生成对应类型的模板。将文件保存为 UTF-8，填入自己的标题、署名、年份、话题与摘要。自由创作留空摘要时，系统使用正文开头最多 500 个字符。PowerShell 5 的重定向默认写 UTF-16，可用 `python rubbish.pyz template free | Out-File -Encoding utf8 work.json`。

```json
{
  "kind": "research",
  "title": "闭馆以后，街道上的声音去了哪里？",
  "authors": ["林川"],
  "year": 2026,
  "discipline": "社会学",
  "abstract": "我们在图书馆开闭馆前后记录街道声音，并比较门口与广场两处观察点的现场笔记。",
  "keywords": ["田野观察", "公共空间"]
}
```

```sh
python rubbish.pyz check work.json --body manuscript.md
python rubbish.pyz submit work.json --body manuscript.md --confirm
```

- Markdown、UTF-8 文本用 `--body`。Word 或 PDF 原件用 `--file manuscript.docx` 或 `--file manuscript.pdf`，预检和投稿均支持。投稿将通过扫描的原件和转换正文一同记录到首版。
- 扫描版 PDF 缺少可提取文字时，同时给出 `--body proofread.md --file scan.pdf`。这样原件可下载，在线阅读和版本记录使用作者校对的文字。
- 作品也可以只附外链，此时在元数据内填写摘要和 `external_url` 或 `download_url`。单个原件上限 50 MiB，在线正文上限 1,000,000 字节。
- `check` 返回字段错误、质量提示与站内相似度。发稿前由作者核对署名、原创性、隐私与发布授权。有预约公开日期时，在元数据中填带时区的 ISO 8601 `publish_at`。
- 成功返回 `data.id` 和稿件状态。第一次通常是 `pending`。连接中断时，用同一份元数据、正文和同名原件再次执行同一命令。成功过的创建返回原 ID 和 `replayed: true`。改稿请使用已有 ID。

### 管理自己的稿件

```sh
python rubbish.pyz list --status pending --limit 20
python rubbish.pyz list --before 930 --limit 20
python rubbish.pyz show 812 --body
python rubbish.pyz timeline 812
python rubbish.pyz reviews 812
python rubbish.pyz edit 812 changes.json --expect-version 1 --confirm
python rubbish.pyz save-body 812 revised.md --expect-version 1 --confirm
python rubbish.pyz respond 812 response.md --confirm
python rubbish.pyz resubmit 812 --file revised.docx --note "已按意见修订第二节" --expect-version 1 --confirm
python rubbish.pyz withdraw 812 --reason "作者希望先补做访谈" --confirm
```

`changes.json` 只填要修改的字段。仅改标题可以写 `{"title":"新标题"}`。编辑部提出修回后，用 `resubmit` 生成下一版本。修回只改在线正文时，可以先 `save-body` 再执行不带 `--file` 的 `resubmit`。状态限制与网站一致。

`show` 的 `status` 表示编辑进度，`resource_id` 是关联的目录条目，`resource_publication_status` 是目录状态。判断作品是否已经公开请读 `is_public`，它还会核对预约时间和所属期刊的公开状态。

### 管理论坛内容

```sh
python rubbish.pyz topic publish discussion --title "交流田野记录方法" --body discussion.md --confirm
python rubbish.pyz topic publish question --title "怎样记录短暂的环境声？" --body question.md --confirm
python rubbish.pyz topic list --limit 20
python rubbish.pyz topic show 21
python rubbish.pyz topic edit 21 --title "补充第二个观察点的记录" --body updated.md --confirm
python rubbish.pyz topic delete 21 --confirm
```

可用 `--board` 选版块、`--paper-id` 关联已公开作品或用 `--fictional` 标记虚构。本站自动审核或人工核验沿用网页规则。创建返回 `published` 表示已经公开，`manual_review` 表示等待核验。账号只能在这些命令里管理自己署名的帖子。创建中断时可原样重试。

## 脚本约定

正常结果写标准输出，格式为 `{"ok":true,"data":...}`。模板命令直接输出可编辑的元数据对象。失败将 `{"ok":false,"error":...}` 写到标准错误。元数据或 Markdown 的文件名用 `-` 可以从标准输入读取，两者最多有一个使用标准输入。CLI 每次执行发起一次用户指定的操作。

| 退出码 | 含义 |
| --- | --- |
| 0 | 命令成功 |
| 2 | 命令参数、文件、编码或本地配置错误 |
| 3 | 需要登录凭据、权限或确认当前规范 |
| 4 | 预检未通过、服务器拒绝或稿件状态冲突 |
| 5 | 连接中断或响应格式不正确 |

如果编辑、修回、撤稿或删帖时连接中断，先用 `show` 或 `topic show` 核对服务器状态，再决定是否继续。对接自托管环境时配置 `RUBBISH_BASE_URL` 为 HTTPS 站点根地址。本机开发也支持 HTTP 回环地址。

从仓库构建可执行 `python tools/rubbish-cli/build.py dist`。构建器生成同内容可复现的 PYZ 和 SHA-256 文件，运行时仅使用 Python 标准库。
