"""Certifications module — 领域认证。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.certifications import models  # noqa: F401
from app.interfaces.http.certifications.routes import router

registry.register(
    ModuleManifest(
        name="certifications",
        version="1.0.0",
        description="Field certifications.",
        dependencies=frozenset(),
        router=router,
    )
)
