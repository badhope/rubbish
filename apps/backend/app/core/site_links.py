"""Absolute links placed in outgoing text/email notifications.

Keep the configured public origin in one place instead of hard-coding the
production domain, so self-hosted deployments and tests get working links.
"""

from __future__ import annotations


def site_base_url() -> str:
    from app.core.config import settings

    return (
        settings.frontend_base_url
        or settings.public_base_url
        or "https://rubbish.argjiemi.cn"
    ).rstrip("/")
