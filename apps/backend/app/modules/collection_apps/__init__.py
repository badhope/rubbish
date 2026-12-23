"""Collection applications module — 合集官方收录申请。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.collection_apps import models  # noqa: F401
from app.interfaces.http.collection_apps.routes import router

registry.register(
    ModuleManifest(
        name="collection_apps",
        version="1.0.0",
        description="Collection inclusion applications.",
        dependencies=frozenset(),
        router=router,
    )
)
