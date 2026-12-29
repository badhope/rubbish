# 外部集成

**[English](integrations.md) · 简体中文**

科情六处 不依赖外部服务也能运行。只有两类集成是可选的：事务邮件和 OIDC 单点登录。

## 邮件

默认后端把邮件写进应用日志。本地开发、或者由管理员统一管理账号的部署，这样就够了。

要真正发信，配置 SMTP：

```env
RUBBISH_EMAIL_BACKEND=smtp
RUBBISH_EMAIL_OUTBOUND_ENABLED=true
RUBBISH_EMAIL_FROM_ADDRESS=no-reply@example.com
RUBBISH_EMAIL_FROM_NAME=科情六处
RUBBISH_EMAIL_SMTP_HOST=smtp.example.com
RUBBISH_EMAIL_SMTP_PORT=587
RUBBISH_EMAIL_SMTP_USERNAME=...
RUBBISH_EMAIL_SMTP_PASSWORD=...
RUBBISH_EMAIL_SMTP_USE_TLS=false
RUBBISH_EMAIL_SMTP_STARTTLS=true
```

465 端口配 `USE_TLS=true`，587 端口配 `STARTTLS=true`。发件地址必须属于 SMTP 账号，否则多数服务商会拒发。

`RUBBISH_EMAIL_SMTP_ACCOUNTS` 可以填 JSON 账号数组。第一个健康账号负责全部发信；连续失败后会把该账号短暂停用（park），再切到下一个。`GET /api/admin/maintenance/email-status` 只返回主机、地址、池状态和最近错误，不返回密码。

如果日志出现 `535 Error: authentication failed, system busy`，先按“凭据失效”处理：登录对应邮箱网页版确认账号未被冻结，重新生成客户端专用密码（腾讯企业邮尤其需要），更新账号池后重启 `rubbish-app`。这类错误不是网络抖动；账号池切到备用账号只能保证验证码继续发出，不代表主账号已经修好。不要把授权码、SMTP 密码或完整账号池 JSON 贴进日志、工单或文档。

单地址限流在 `app/core/mail_guard.py`，防止验证码或找回密码邮件被反复触发。

## OIDC

OIDC 默认关闭。启用方式：

```env
RUBBISH_OIDC_ENABLED=true
RUBBISH_OIDC_PROVIDER=keycloak
RUBBISH_OIDC_CLIENT_ID=...
RUBBISH_OIDC_CLIENT_SECRET=...
RUBBISH_OIDC_AUTHORIZE_URL=https://sso.example.com/auth
RUBBISH_OIDC_TOKEN_URL=https://sso.example.com/token
RUBBISH_OIDC_USERINFO_URL=https://sso.example.com/userinfo
RUBBISH_OIDC_REDIRECT_URL=https://rubbish.example.com/auth/oidc/callback
RUBBISH_OIDC_SCOPES=openid email profile
```

Google、GitHub 和通用 OIDC 服务都用同一组字段。除非服务商不支持，否则保持 PKCE 开启。

## 没有接入的东西

科情六处 不调用 Crossref、arXiv、ORCID 或其他文献服务。档案元数据在站内录入和保存，离线也能用，也不会把账号数据发给第三方。
