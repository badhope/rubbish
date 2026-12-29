"""Regressions at the manuscript/storage boundary, with synthetic content only."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import threading
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app.core.contact_text import mask_contacts
from app.core.storage import LocalStorage, S3Storage, StorageError
from app.domain.catalog.preview_render import reader_markdown
from app.domain.submission import manuscript
from app.domain.submission.canonical_export import prepare_download_markdown, redact_identity_text


def test_mask_contacts_in_text_without_modifying_encoded_bytes() -> None:
    payload = "AliceAAAAA13800000000aaa"
    text = f"联系13800000000谢谢\n![Alice alice+tag@demo-site.example](data:image/png;base64,{payload})"
    clean = mask_contacts(text)
    assert "联系[手机号已隐藏]谢谢" in clean
    assert "Alice [邮箱已隐藏]" in clean
    assert payload in clean
    entry = SimpleNamespace(authors=["Alice"], title="示例")
    anonymous = redact_identity_text(text, entry)
    assert "![作者 [邮箱已隐藏]]" in anonymous
    assert payload in anonymous
    assert prepare_download_markdown(entry, text, anonymized=False) == clean
    assert mask_contacts("编号 1138000000009，以及 0000000") == "编号 1138000000009，以及 0000000"


def test_essay_reader_applies_contact_policy_after_text_recovery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def unavailable(*_):
        raise ValueError("formatter unavailable")

    monkeypatch.setattr(manuscript, "strip_known_journal_logo", unavailable)
    article = SimpleNamespace(
        id=1, title="题名", authors=[], abstract="", keywords=[], content_track="essay"
    )
    raw = "## 内容\n\n联系13800000000或邮件 hello@journal.example 。".encode() + b"\xff"
    result = reader_markdown(raw, article).decode()
    assert "[邮箱已隐藏]" in result and "[手机号已隐藏]" in result
    assert "hello@" not in result and "13800000000" not in result
    article.content_track = "paper"
    assert "hello@journal.example" in reader_markdown(raw, article).decode()


def test_malformed_images_have_stable_numbers_and_only_one_image_is_decoded(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def image(data: bytes) -> str:
        return f"![](data:image/png;base64,{base64.b64encode(data).decode()})"

    monkeypatch.setattr(manuscript, "JOURNAL_LOGO_SHA256", hashlib.sha256(b"logo").hexdigest())
    text = "\n\n".join(["![bad](data:image/png;base64,*)", image(b"logo"), image(b"last")])
    actual = manuscript.strip_known_journal_logo(text, 71)
    assert "/img/2" not in actual
    assert "![bad](/api/catalog/71/img/1)" in actual
    assert "![](/api/catalog/71/img/3)" in actual
    assert manuscript.embedded_image_at(text.encode(), 1) is None
    spy = Mock(wraps=manuscript._decode_image)
    monkeypatch.setattr(manuscript, "_decode_image", spy)
    result = manuscript.embedded_image_at(text.encode(), 3)
    assert result and result.data == b"last"
    assert manuscript.embedded_image_at(text.encode(), 4) is None
    assert spy.call_count == 1


def test_sidecar_fallback_requires_this_submission_folder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core import config

    monkeypatch.setattr(config, "get_settings", lambda: SimpleNamespace(storage_path=str(tmp_path)))
    group = tmp_path / "tenant" / "4"
    prior = group / "prior.img"
    prior.mkdir(parents=True)
    (prior / "1.png").write_bytes(b"early")
    fetch = manuscript.cached_manuscript_image
    assert fetch("tenant/4/current.md", 1, previous_versions=("tenant", 6)) is None
    found = fetch("tenant/4/current.md", 1, previous_versions=("tenant", 4))
    assert found and found.data == b"early"
    current = group / "current.img"
    current.mkdir()
    (current / "1.png").write_bytes(b"new")
    found = fetch("tenant/4/current.md", 1, previous_versions=("tenant", 4))
    assert found and found.data == b"new"


async def test_local_saves_are_complete_and_confined_to_storage(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core import storage

    local = LocalStorage(str(tmp_path))
    key = "works/1/稿件.md"
    main_thread = threading.get_ident()
    write = storage.write_complete

    def off_thread(path: Path, payload: bytes) -> None:
        assert threading.get_ident() != main_thread
        write(path, payload)

    monkeypatch.setattr(storage, "write_complete", off_thread)
    versions = [b"one" * 512, b"two" * 512, b"three" * 512]
    await asyncio.gather(*(local.save(key, v) for v in versions))
    assert await local.load(key) in versions
    assert list((tmp_path / "works" / "1").iterdir()) == [tmp_path / key]
    await local.delete(key)
    assert not await local.exists(key)
    for invalid in ("", ".", "/", "C:/file", "../file", r"bad\..\file"):
        with pytest.raises(StorageError):
            await local.exists(invalid)


@pytest.mark.parametrize("interrupted", [False, True])
async def test_s3_body_is_consumed_and_closed_off_loop(interrupted: bool) -> None:
    main_thread = threading.get_ident()

    def read() -> bytes:
        assert threading.get_ident() != main_thread
        if interrupted:
            raise OSError("interrupted")
        return b"entire file"

    body = Mock()
    body.read.side_effect = read
    client = Mock()
    client.get_object.return_value = {"Body": body}
    remote = object.__new__(S3Storage)
    remote._client = client
    remote._bucket = "test"
    if interrupted:
        with pytest.raises(StorageError):
            await remote.load("stored/file")
    else:
        assert await remote.load("stored/file") == b"entire file"
    body.close.assert_called_once_with()
