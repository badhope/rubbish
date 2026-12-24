"""Public-facing privacy policy page.

GDPR Article 13 / 14 requires that data subjects be informed of the
controller's identity, the categories of data processed, the purposes
of processing, and the retention period before any personal data is
collected. We serve the policy as a small standalone HTML page so a
visitor without JavaScript still gets a readable document (the SPA
shell would render nothing).

Retention constants live in ``app.core.retention`` so this text and the
code cannot drift apart silently.
"""

from __future__ import annotations

from functools import cache

from fastapi import APIRouter
from fastapi.responses import HTMLResponse
from markdown_it import MarkdownIt

from app.application.registration_agreement import AGREEMENT_VERSION, agreement_markdown
from app.core.retention import AUDIT_LOG_RETENTION_DAYS, USER_DELETION_GRACE_DAYS

router = APIRouter(tags=["public"])

CONTACT_EMAIL = "2716195082@qq.com"

PRIVACY_POLICY_MD = f"""\
## 本站数据处理说明

_最后更新：2026-12-24_

## 我们是谁

Rubbish（rubbish.argjiemi.cn）是一个以学术与知识氛围为主的高质量内容社区：提问、回答、讨论与关注是主体，作品是沉淀。你在这里发布作品、参与讨论；我们只收让这些事正常运转所需的数据，不做学术评价。
隐私相关事宜请联系 `{CONTACT_EMAIL}`。

## 我们收集哪些数据

注册账号时收集：

- 邮箱地址（用于登录与密码找回）。
- 用户名（公开显示的社区昵称）。
- 密码（以 bcrypt 哈希存储，我们无法看到明文）。
- 账号创建时间。

使用服务时还会收集：

- 你发布的主题帖、楼层互动、评论与内容记录。
- 你的公开个人资料、关注关系、收藏与阅读进度。
- 安全审计所需的 IP 地址与请求时间。
- 匿名页面访问记录：仅路径与来源页，不含 IP、User-Agent 或账号身份，用于统计内容阅读量，保留 90 天。
- Cookie：一个 HttpOnly 的登录刷新令牌，以及（如启用）CSRF 双提交 Cookie。

我们**不**收集：广告标识符、第三方追踪像素、生物识别数据、特殊类别个人数据。

## 用途

- 提供登录、发帖、回复、内容阅读与收藏等核心服务。
- 防止滥用（限流、暴力破解防护、举报处理）。
- 记录账号操作审计日志，保留 {AUDIT_LOG_RETENTION_DAYS} 天。

## 保留期限

- 账号资料：直至你申请删除。
- 删除账号后：邮箱、用户名、密码、TOTP 密钥立即匿名化，数据行在
  **{USER_DELETION_GRACE_DAYS} 天宽限期**后彻底删除。
- 审计日志：**{AUDIT_LOG_RETENTION_DAYS} 天**。
- 备份：90 天内轮换删除。

## 你的权利

- 导出全部个人数据（不含密码哈希、两步验证密钥等登录凭据）：`GET /api/users/me/export`。
- 注销账号：`DELETE /api/users/me`，{USER_DELETION_GRACE_DAYS} 天内可在注销前的同一浏览器通过 `/restore-account` 恢复。
- 关闭双因素认证：`POST /api/auth/2fa/disable`。
- 其他数据主体请求：发送邮件至 `{CONTACT_EMAIL}`，我们将在 30 天内答复。

## 我们如何保护数据

- 生产环境全站 HTTPS。
- 密码使用 bcrypt 加盐哈希。
- 访问令牌 15 分钟过期，可通过 token 版本号即时吊销。
- 刷新令牌每次使用都轮换，已消费的令牌重放会被拒绝。
- 支持 TOTP 双因素认证，建议所有账号开启。
- 代理层限流拦截暴力破解。
- 审计日志记录操作者、对象、动作与时间。

## 政策变更

重大变更会提前 14 天在站内公告。以上「最后更新」日期为准。
"""


@router.get("/privacy/registration-agreement")
async def get_registration_agreement() -> dict[str, str]:
    return {"version": AGREEMENT_VERSION, "markdown": agreement_markdown()}


@cache
def _render_html() -> str:
    renderer = MarkdownIt("commonmark", {"html": False})
    agreement = renderer.render(agreement_markdown())
    details = renderer.render(PRIVACY_POLICY_MD)

    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="index" />
<title>隐私政策 · Rubbish</title>
<style>
  :root {{ color-scheme: light dark; }}
  body {{ margin: 0; background: #fbfaf6; color: #1b2233;
         font: 16px/1.75 -apple-system, "Segoe UI", "Noto Sans SC", sans-serif; }}
  main {{ max-width: 760px; margin: 0 auto; padding: 48px 20px 72px; }}
  h1 {{ font-size: 30px; margin: 0 0 4px; }}
  h2 {{ font-size: 19px; margin: 32px 0 8px; }}
  p, li {{ color: #333c4f; }}
  .muted {{ color: #6b7488; font-size: 14px; }}
  ul {{ padding-left: 22px; }}
  code {{ background: #efece3; border-radius: 4px; padding: 1px 5px; font-size: 13px; }}
  a {{ color: #33409b; }}
  footer {{ margin-top: 40px; border-top: 1px solid #dcd7c9; padding-top: 16px;
            font-size: 14px; color: #6b7488; }}
  @media (prefers-color-scheme: dark) {{
    body {{ background: #12151c; color: #e8ecf5; }}
    p, li {{ color: #c4cbdb; }}
    code {{ background: #232a37; }}
    a {{ color: #9fb0ff; }}
    footer {{ border-color: #2a3140; color: #8b93a7; }}
  }}
</style>
</head>
<body>
<main>
<h1>隐私政策及用户服务协议</h1>
{agreement}
<details id="site-details"><summary>本站数据处理说明</summary>
{details}</details>
<footer>© 2026 Rubbish · 学术与知识社区 · <a href="/">返回首页</a></footer>
</main>
</body>
</html>"""


@router.get("/privacy", response_class=HTMLResponse, include_in_schema=False)
async def get_privacy_policy() -> HTMLResponse:
    """Return the privacy policy as a standalone HTML page."""
    return HTMLResponse(_render_html())
