"""Community ops module — sanctions, appeals and community overview."""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.community_ops import models  # noqa: F401
from app.interfaces.http.community_ops.routes import router

registry.register(
    ModuleManifest(
        name="community_ops",
        version="1.0.0",
        description="Community governance, sanctions and appeals.",
        dependencies=frozenset(),
        router=router,
    )
)
