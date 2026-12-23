"""Appeals module — 内容处罚申诉与复核。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.appeals import models  # noqa: F401
from app.interfaces.http.appeals.routes import router

registry.register(
    ModuleManifest(
        name="appeals",
        version="1.0.0",
        description="Moderation appeals.",
        dependencies=frozenset(),
        router=router,
    )
)
