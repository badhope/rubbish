"""Roundtables module — 圆桌专题。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.roundtables import models  # noqa: F401
from app.interfaces.http.roundtables.routes import router

registry.register(
    ModuleManifest(
        name="roundtables",
        version="1.0.0",
        description="Roundtable topics.",
        dependencies=frozenset(),
        router=router,
    )
)
