"""Topics module — 话题页与主持人。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.topics import models  # noqa: F401
from app.interfaces.http.topics.routes import router

registry.register(
    ModuleManifest(
        name="topics",
        version="1.0.0",
        description="Topic hosts.",
        dependencies=frozenset(),
        router=router,
    )
)
