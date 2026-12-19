#!/usr/bin/env python3
"""校验 content/articles 公开归档是否自洽。

只读：不访问生产库，不修改文件。清单里的字节数和 SHA256 必须与磁盘上的
正文 Markdown、Word 核心件与公开图片一致；索引条目必须与清单一一对应。

用法：python3 scripts/check_content_archive.py
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "content" / "articles"


def _check_file(path: Path, expected_bytes: int, expected_sha: str) -> None:
    blob = path.read_bytes()
    if len(blob) != expected_bytes:
        raise SystemExit(f"size mismatch: {path.relative_to(ARCHIVE)}")
    if hashlib.sha256(blob).hexdigest() != expected_sha:
        raise SystemExit(f"sha256 mismatch: {path.relative_to(ARCHIVE)}")


def main() -> None:
    manifest = json.loads((ARCHIVE / "manifest.json").read_text(encoding="utf-8"))
    index = json.loads((ARCHIVE / "index.json").read_text(encoding="utf-8"))
    records = manifest["records"]
    counts = manifest.get("counts", {})
    if len(records) != counts.get("records") or len(records) != counts.get("resources"):
        raise SystemExit("manifest record count mismatch")
    resource_ids = [record["resource_id"] for record in records]
    if len(set(resource_ids)) != len(resource_ids):
        raise SystemExit("duplicate resource_id in archive manifest")
    if [item["id"] for item in index] != resource_ids:
        raise SystemExit("index.json ids do not match manifest order")
    image_count = 0
    for record, entry in zip(records, index):
        if entry.get("docx") != f"articles/{record['docx']['path']}":
            raise SystemExit(f"index docx mismatch: {record['resource_id']}")
        if entry.get("file") != f"articles/{record['markdown']['path']}":
            raise SystemExit(f"index markdown mismatch: {record['resource_id']}")
        _check_file(ARCHIVE / record["markdown"]["path"], record["markdown"]["bytes"], record["markdown"]["sha256"])
        _check_file(ARCHIVE / record["docx"]["path"], record["docx"]["bytes"], record["docx"]["sha256"])
        for image in record["images"]:
            _check_file(ARCHIVE / image["path"], image["bytes"], image["sha256"])
            image_count += 1
    if image_count != counts.get("image_files"):
        raise SystemExit("image count mismatch")
    md_files = len(list((ARCHIVE / "published").glob("*.md")))
    docx_files = len(list((ARCHIVE / "word").glob("*.docx")))
    if md_files != len(records) or docx_files != len(records):
        raise SystemExit(f"file count mismatch: md={md_files} docx={docx_files}")
    print(
        "CONTENT_ARCHIVE_OK: "
        f"{len(records)} published works, {md_files} markdown, {docx_files} docx, {image_count} images"
    )


if __name__ == "__main__":
    main()
