"""DM module — 一对一私信。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.dm import models  # noqa: F401
from app.interfaces.http.dm.routes import router

registry.register(
    ModuleManifest(
        name="dm",
        version="1.0.0",
        description="One-to-one direct messages between members.",
        dependencies=frozenset(),
        router=router,
    )
)
