"""Regression tests for the 2026-12-31 full-repo bug audit."""

from __future__ import annotations

import csv
import io
import zipfile

import pytest
from conftest import auth_headers
from httpx import AsyncClient

from app.core.csv_safety import csv_safe_cell, write_csv_row
from app.domain.forum.models import ForumSurveyVote, ForumTopic
from app.domain.reader.models import ReadingGroupWork
from app.domain.submission import fileformat
from app.domain.submission.manuscript import convert_manuscript


def test_csv_safe_cell_neutralises_formula_and_fullwidth() -> None:
    assert csv_safe_cell("=1+1") == "'=1+1"
    assert csv_safe_cell("+2") == "'+2"
    assert csv_safe_cell("-3") == "'-3"
    assert csv_safe_cell("@cmd") == "'@cmd"
    assert csv_safe_cell("  =1+1") == "'  =1+1"
    assert csv_safe_cell("\t=1") == "'\t=1"
    assert csv_safe_cell("＝1+1") == "'＝1+1"
    assert csv_safe_cell("normal") == "normal"
    assert csv_safe_cell(12) == 12
    assert csv_safe_cell(None) is None

    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    write_csv_row(writer, ["=evil", 3])
    assert buf.getvalue().startswith("'=evil,")


def test_zip_archive_expansion_guard(monkeypatch: pytest.MonkeyPatch) -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", "A" * 4096)
    payload = buf.getvalue()
    assert fileformat.docx_archive_within_limits(payload) is True

    monkeypatch.setattr(fileformat, "MAX_ARCHIVE_UNCOMPRESSED_BYTES", 1024)
    assert fileformat.docx_archive_within_limits(payload) is False
    detected = fileformat.detect_format(payload, "bomb.docx")
    assert detected.actual == fileformat.FMT_UNKNOWN
    result = convert_manuscript(payload, "bomb.docx")
    assert result.needs_docx is True and result.markdown is None
    assert "解压后体积过大" in (result.reason or "")

    monkeypatch.undo()
    monkeypatch.setattr(fileformat, "MAX_ARCHIVE_ENTRIES", 1)
    assert fileformat.docx_archive_within_limits(payload) is False


async def test_survey_export_neutralises_formula_cells(
    client: AsyncClient, test_user: dict
) -> None:
    created = await client.post(
        "/api/forum/topics",
        json={
            "title": "公式注入导出检查",
            "body": "导出问卷结果时转义公式。",
            "survey": {
                "anonymous": True,
                "questions": [
                    {
                        "id": "q1",
                        "question": "=1+1 请选择",
                        "options": ["+2+2", "@cmd"],
                    }
                ],
            },
        },
        headers=auth_headers(test_user),
    )
    assert created.status_code == 201, created.text
    topic_id = created.json()["id"]
    exported = await client.get(
        f"/api/forum/topics/{topic_id}/survey/export", headers=auth_headers(test_user)
    )
    assert exported.status_code == 200
    rows = list(csv.reader(io.StringIO(exported.text.lstrip("\ufeff"))))
    assert rows[1][1] == "'=1+1 请选择"
    assert rows[1][2] == "'+2+2"
    assert rows[2][2] == "'@cmd"


async def test_reading_notes_reject_whitespace(
    client: AsyncClient, test_user: dict, admin_user: dict
) -> None:
    r = await client.post(
        "/api/catalog",
        json={
            "type": "paper",
            "title": "Audit Note Paper",
            "authors": ["Alice"],
            "year": 2024,
            "venue": "Journal",
            "discipline": "computer-science",
            "abstract": "Abstract",
            "preview": "Preview",
        },
        headers=auth_headers(admin_user),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    h = auth_headers(test_user)

    blank = await client.post(
        "/api/reader/notes", json={"resource_id": rid, "note": "   "}, headers=h
    )
    assert blank.status_code == 422

    created = await client.post(
        "/api/reader/notes", json={"resource_id": rid, "note": "正常笔记"}, headers=h
    )
    assert created.status_code == 201
    nid = created.json()["id"]
    patched = await client.patch(f"/api/reader/notes/{nid}", json={"note": "  \n "}, headers=h)
    assert patched.status_code == 422


def test_model_schema_matches_delete_rules() -> None:
    assert ReadingGroupWork.__table__.c.added_by.nullable is True
    assert ForumTopic.__table__.c.board_id.nullable is False
    topic_fks = [fk for fk in ForumTopic.__table__.foreign_keys if fk.parent.name == "board_id"]
    assert topic_fks and topic_fks[0].ondelete == "RESTRICT"
    assert ForumSurveyVote.__tablename__ == "forum_survey_votes"


async def test_forum_post_and_reply_survive_reward_failures(
    client: AsyncClient, test_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Rollback in best-effort reward code must not expire response objects."""
    from app.domain.gamification import currency as currency_mod
    from app.domain.gamification import service as service_mod

    async def boom(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("reward backend down")

    monkeypatch.setattr(service_mod, "award", boom)
    monkeypatch.setattr(currency_mod, "award", boom)
    h = auth_headers(test_user)
    created = await client.post(
        "/api/forum/topics",
        json={"title": "奖励失败仍可发帖", "body": "正文内容足够长，用于测试回滚后响应仍正常。"},
        headers=h,
    )
    assert created.status_code == 201, created.text
    topic_id = created.json()["id"]
    replied = await client.post(
        f"/api/forum/topics/{topic_id}/replies",
        json={"body": "奖励失败仍可回帖，内容不应丢失。"},
        headers=h,
    )
    assert replied.status_code == 201, replied.text
    assert replied.json()["body"].startswith("奖励失败仍可回帖")


async def test_catalog_preview_rebuild_reports_failure_without_crashing(
    client: AsyncClient, admin_user: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = await client.post(
        "/api/catalog",
        json={
            "type": "paper",
            "title": "Preview Rebuild Failure Paper",
            "authors": ["Bob"],
            "year": 2024,
            "venue": "Journal",
            "discipline": "computer-science",
            "abstract": "Abstract",
            "preview": "Preview",
        },
        headers=auth_headers(admin_user),
    )
    assert r.status_code == 201, r.text
    rid = r.json()["id"]

    from app.domain.catalog import preview_assets

    async def fail_preview(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("renderer down")

    monkeypatch.setattr(preview_assets, "ensure_resource_preview", fail_preview)
    rebuilt = await client.post(
        "/api/catalog/admin/preview-assets/rebuild",
        json={"ids": [rid], "force": True},
        headers=auth_headers(admin_user),
    )
    assert rebuilt.status_code == 200, rebuilt.text
    data = rebuilt.json()
    assert data["requested"] == 1
    assert data["results"][0]["id"] == rid
    assert data["results"][0]["ok"] is False
    assert "renderer down" in data["results"][0]["error"]
