"""Books module — 在线书库（整本在线书，站方维护，所有人可读）。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.books import models  # noqa: F401
from app.interfaces.http.books.routes import router

registry.register(
    ModuleManifest(
        name="books",
        version="1.0.0",
        description="Curated online books hosted or linked by the site.",
        dependencies=frozenset(),
        router=router,
    )
)
