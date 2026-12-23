"""Editorial picks module — 优质内容候选池与编辑精选。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.editorial import models  # noqa: F401
from app.interfaces.http.editorial.routes import router

registry.register(
    ModuleManifest(
        name="editorial",
        version="1.0.0",
        description="Editorial picks and daily candidates.",
        dependencies=frozenset(),
        router=router,
    )
)
