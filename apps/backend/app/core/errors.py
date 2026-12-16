"""领域层可预期的业务拒绝：由 main.py 统一映射为 HTTP 响应。"""

from __future__ import annotations


class DomainBlockedError(Exception):
    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
