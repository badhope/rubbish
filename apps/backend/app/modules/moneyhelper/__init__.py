"""Moneyhelper 模块 — 站内财务助手（首批：总览与记账）。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.moneyhelper import models  # noqa: F401
from app.interfaces.http.moneyhelper.routes import router

registry.register(
    ModuleManifest(
        name="moneyhelper",
        version="1.0.0",
        description="Personal finance helper: overview and private bookkeeping.",
        dependencies=frozenset(),
        router=router,
    )
)
