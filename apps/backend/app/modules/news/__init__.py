"""Homepage news."""

from app.core.modules import ModuleManifest, registry
from app.interfaces.http.news.routes import router

registry.register(
    ModuleManifest(
        name="news",
        version="1.0.0",
        description="Homepage news and the editorial publishing desk.",
        dependencies=frozenset(),
        router=router,
    )
)
