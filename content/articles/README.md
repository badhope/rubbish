# 公开作品归档

本目录是 Rubbish **已发表、公众可公开访问**的作品备份，随公开仓库保存；不存放未公开稿件、审稿材料、用户账号、邮箱、Token 或服务器密钥。

## 内容与数量（2026-12-19 快照）

| 路径 | 内容 | 数量 |
|---|---|---:|
| `published/{id}.md` | 公开正文 Markdown（图片链接指向 `../images/{id}/`） | 293 |
| `word/{id}.docx` | 公开作品对应的 Word 核心件 | 293 |
| `images/{id}/` | 正文引用到的公开图片 | 715 |
| `index.json` | 公开目录元数据（标题、作者公开姓名、年份、学科、摘要、时间等） | 293 |
| `manifest.json` | 逐文件字节数与 SHA256 清单 | 293 条 |

## 字段边界

- 作者只使用公开的 `authors` 姓名数组，不使用邮箱、用户 ID、认领状态等隐私字段。
- 正文来自公开发布后的稿件核心件，通讯作者邮箱已打码；图片只收录公开正文引用的图片。
- 只收录 `publication_status = 'published'` 且投稿状态为 `accepted` 的作品。

## 校验与刷新

- 校验：`python3 scripts/check_content_archive.py`
- 从生产公开 API 刷新：`python3 scripts/sync_public_archive.py`（公开 API 有限流，默认单并发；也可从生产端只读导出后整体替换）

生产服务器仍保留这些公开文件用于在线访问与 `/api/catalog/*` 下载；每日 `uploads` 备份已排除公开作品目录，只备份未公开稿件与用户隐私文件。
