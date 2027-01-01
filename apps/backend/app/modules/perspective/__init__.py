"""Future Outlook module: public daily issues, articles and the admin desk."""

from app.core.modules import ModuleManifest, registry
from app.interfaces.http.perspective.routes import router

registry.register(
    ModuleManifest(
        name="perspective",
        version="1.0.0",
        description="Future Outlook: 每日科研五条 and editorial articles.",
        dependencies=frozenset(),
        router=router,
    )
)
