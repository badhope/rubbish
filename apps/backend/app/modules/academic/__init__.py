"""Rubbish 学术助手模块：研究项目、日志、待办、文献与学术工具。"""

from __future__ import annotations

from app.core.modules import ModuleManifest, registry
from app.domain.academic import models  # noqa: F401
from app.interfaces.http.academic.routes import router

registry.register(
    ModuleManifest(
        name="academic",
        version="1.0.0",
        description="Rubbish academic assistant: research log, projects, deadlines, references and citation tools.",
        dependencies=frozenset(),
        router=router,
    )
)
