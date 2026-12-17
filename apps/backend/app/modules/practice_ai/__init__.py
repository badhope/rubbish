"""Practice AI module — 题小星 AI 出题练习记录（本人主动上传，可选）。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.practice_ai import models  # noqa: F401
from app.interfaces.http.practice_ai.routes import router

registry.register(
    ModuleManifest(
        name="practice_ai",
        version="1.0.0",
        description="Optional cloud copies of AI-generated practice records uploaded from TiXing.",
        dependencies=frozenset(),
        router=router,
    )
)
