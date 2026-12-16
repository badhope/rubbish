"""Thoughts module — 短动态（想法）：200 字以内 + 最多 3 图。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.thoughts import models  # noqa: F401
from app.interfaces.http.thoughts.routes import router

registry.register(
    ModuleManifest(
        name="thoughts",
        version="1.0.0",
        description="Short-form thoughts: up to 200 chars, 3 images, likes and comments.",
        dependencies=frozenset(),
        router=router,
    )
)
