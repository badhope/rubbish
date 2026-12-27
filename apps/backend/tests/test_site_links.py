"""Outgoing notification links must use configured origin and live SPA routes."""

from __future__ import annotations

from app.core.config import settings
from app.core.site_links import site_base_url
from app.domain.submission.security import infected_alert_link


def test_site_base_prefers_frontend_base(monkeypatch) -> None:
    monkeypatch.setattr(settings, "frontend_base_url", "https://example.test/")
    monkeypatch.setattr(settings, "public_base_url", "https://public.example")
    assert site_base_url() == "https://example.test"


def test_site_base_falls_back_to_public_base(monkeypatch) -> None:
    monkeypatch.setattr(settings, "frontend_base_url", "")
    monkeypatch.setattr(settings, "public_base_url", "https://public.example/")
    assert site_base_url() == "https://public.example"


def test_infected_file_alert_links_to_editorial_workbench(monkeypatch) -> None:
    monkeypatch.setattr(settings, "frontend_base_url", "https://example.test")
    link = infected_alert_link(321)
    assert link == "https://example.test/studio/editorial?submission=321"
    assert "/editor/submissions/" not in link
