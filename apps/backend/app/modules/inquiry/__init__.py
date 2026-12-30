"""Scholarly inquiry."""

from app.core.modules import ModuleManifest, registry
from app.interfaces.http.inquiry.routes import router

registry.register(
    ModuleManifest(
        name="inquiry",
        version="1.0.0",
        description="Evidence, author responses and moderation for paper inquiries.",
        dependencies=frozenset({"catalog"}),
        router=router,
    )
)
