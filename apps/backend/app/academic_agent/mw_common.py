"""中间件共享常量：免 X-Academic-Token 的公开端点清单。"""

from __future__ import annotations

# /api/health 在 Rubbish 外层登录墙之后调用；子应用允许它匿名探测，
# 若带了合法 X-Academic-Token 仍会绑定用户上下文读取该用户的模型配置。
_SKIP_AUTH_PATHS = {"/api/health"}
