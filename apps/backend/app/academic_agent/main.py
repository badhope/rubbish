"""兼容入口：子应用装配已收拢到 ``academic_main``，这里只保留 ``app`` 引用。"""

from .academic_main import app

__all__ = ["app"]
