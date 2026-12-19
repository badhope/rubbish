#!/usr/bin/env python3
"""把 Rubbish 公开目录里的已发表作品同步进 content/articles。

只读取公开接口（无需登录、无需生产库），因此不会把未发表稿件、审稿意见或
用户隐私带进仓库。同步内容：正文 Markdown、Word 核心件、正文引用到的公开图片，
以及逐文件 SHA256 清单与目录索引。

用法：python3 scripts/sync_public_archive.py [--base https://rubbish.argjiemi.cn]
"""
from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import io
import json
import re
import shutil
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "content" / "articles"
IMG_REF = re.compile(r"/api/catalog/(\d+)/img/(\d+)")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)
URL = re.compile(r"https?://[^\s)\]>\"']+")


def fetch(url: str, *, timeout: int = 90) -> tuple[bytes, dict[str, str]]:
    last: Exception | None = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "RubbishArchiveSync/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read(), {k.lower(): v for k, v in resp.headers.items()}
        except urllib.error.HTTPError as exc:
            last = exc
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise
            retry_after = exc.headers.get("Retry-After") if exc.headers else None
            delay = float(retry_after) if retry_after and retry_after.isdigit() else 4.0 * (attempt + 1)
            time.sleep(min(delay, 30))
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            last = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"fetch failed: {url}: {last}")


def sha256(blob: bytes) -> str:
    return hashlib.sha256(blob).hexdigest()


def ext_for(content_type: str) -> str:
    ct = content_type.split(";", 1)[0].strip().lower()
    return {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/webp": "webp",
        "image/gif": "gif",
        "image/svg+xml": "svg",
    }.get(ct, "png")


def docx_text(blob: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(blob)) as zf:
        xml = zf.read("word/document.xml").decode("utf-8", errors="ignore")
    return re.sub(r"<[^>]+>", " ", xml)


def sync_resource(base: str, item: dict, stage: Path) -> dict:
    rid = int(item["id"])
    md_blob, _ = fetch(f"{base}/api/catalog/{rid}/manuscript")
    md = md_blob.decode("utf-8")

    # Word 核心件：公开下载接口返回的就是站内公开发布的稿件核心件。
    docx_blob, docx_headers = fetch(f"{base}/api/catalog/{rid}/file")
    ctype = docx_headers.get("content-type", "")
    if "wordprocessingml" not in ctype and not docx_blob.startswith(b"PK"):
        raise RuntimeError(f"resource {rid}: unexpected file content-type {ctype}")
    if not zipfile.is_zipfile(io.BytesIO(docx_blob)):
        raise RuntimeError(f"resource {rid}: docx is not a zip file")

    # 正文只有公开接口返回的内容；防泄露自检：去掉合法外部链接后，
    # 不应再出现内部租户 UUID 或内部存储路径（外部引用链接里的 UUID 不报错）。
    md_without_urls = URL.sub("", md)
    docx_without_urls = URL.sub("", docx_text(docx_blob))
    if UUID.search(md_without_urls) or UUID.search(docx_without_urls):
        raise RuntimeError(f"resource {rid}: internal UUID leaked into public content")

    image_numbers = sorted({int(n) for match_id, n in IMG_REF.findall(md) if int(match_id) == rid})
    images: list[dict] = []
    replacements: dict[str, str] = {}
    for n in image_numbers:
        img_blob, img_headers = fetch(f"{base}/api/catalog/{rid}/img/{n}")
        ext = ext_for(img_headers.get("content-type", ""))
        rel = f"images/{rid}/{n}.{ext}"
        target = stage / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(img_blob)
        images.append({"path": rel, "bytes": len(img_blob), "sha256": sha256(img_blob)})
        replacements[f"/api/catalog/{rid}/img/{n}"] = f"../images/{rid}/{n}.{ext}"
    for old, new in replacements.items():
        md = md.replace(old, new)

    md_bytes = md.encode("utf-8")
    md_rel = f"published/{rid}.md"
    (stage / md_rel).write_bytes(md_bytes)
    docx_rel = f"word/{rid}.docx"
    (stage / docx_rel).parent.mkdir(parents=True, exist_ok=True)
    (stage / docx_rel).write_bytes(docx_blob)

    md_emails = sorted(set(EMAIL.findall(md)))
    return {
        "resource": item,
        "md_rel": md_rel,
        "md_bytes": md_bytes,
        "docx_rel": docx_rel,
        "docx_bytes": docx_blob,
        "images": images,
        "md_emails": md_emails,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="https://rubbish.argjiemi.cn")
    parser.add_argument("--workers", type=int, default=1, help="并发数；公开 API 有限流，默认 1")
    args = parser.parse_args()
    base = args.base.rstrip("/")

    items: list[dict] = []
    page = 1
    total = None
    while True:
        listing_blob, _ = fetch(f"{base}/api/catalog?page={page}&page_size=100")
        listing = json.loads(listing_blob)
        items.extend(listing["data"])
        meta = listing["meta"]
        total = int(meta["total"])
        if len(items) >= total or page >= int(meta.get("total_pages", page)):
            break
        page += 1
    if len(items) != total or len({int(x["id"]) for x in items}) != total:
        raise SystemExit(f"catalog pagination mismatch: got {len(items)} of {total}")
    print(f"catalog: {len(items)} public resources")

    readme_text = (ARCHIVE / "README.md").read_text(encoding="utf-8") if (ARCHIVE / "README.md").is_file() else None
    stage = Path(tempfile.mkdtemp(prefix="rubbish-archive-", dir="/tmp"))
    results: list[dict] = []
    failures: list[str] = []
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
            futures = {pool.submit(sync_resource, base, item, stage): int(item["id"]) for item in items}
            for idx, future in enumerate(concurrent.futures.as_completed(futures), 1):
                rid = futures[future]
                try:
                    results.append(future.result())
                except Exception as exc:  # noqa: BLE001
                    failures.append(f"{rid}: {exc}")
                if idx % 20 == 0 or idx == len(items):
                    print(f"  progress {idx}/{len(items)} failed={len(failures)}")
        if failures:
            raise SystemExit("sync failed:\n" + "\n".join(failures[:20]))

        results.sort(key=lambda r: int(r["resource"]["id"]))
        index_entries = []
        manifest_records = []
        total_md = total_docx = total_img = total_img_count = 0
        email_hits: list[str] = []
        for res in results:
            item = res["resource"]
            rid = int(item["id"])
            md_emails = res["md_emails"]
            if md_emails:
                email_hits.append(f"{rid}: {', '.join(md_emails)}")
            total_md += len(res["md_bytes"])
            total_docx += len(res["docx_bytes"])
            total_img += sum(img["bytes"] for img in res["images"])
            total_img_count += len(res["images"])
            index_entries.append({
                "id": rid,
                "slug": item.get("slug"),
                "type": item.get("type"),
                "title": item.get("title"),
                "authors": item.get("authors") or [],
                "year": item.get("year"),
                "venue": item.get("venue"),
                "discipline": item.get("discipline"),
                "subdiscipline": item.get("subdiscipline"),
                "tags": item.get("tags") or [],
                "keywords": item.get("keywords") or [],
                "doi": item.get("doi"),
                "license": item.get("license"),
                "published_at": item.get("publish_at") or item.get("created_at"),
                "updated_at": item.get("updated_at"),
                "abstract": item.get("abstract"),
                "file": f"articles/{res['md_rel']}",
                "docx": f"articles/{res['docx_rel']}",
                "images": [f"articles/{img['path']}" for img in res["images"]],
            })
            manifest_records.append({
                "resource_id": rid,
                "slug": item.get("slug"),
                "title": item.get("title"),
                "authors": item.get("authors") or [],
                "role": "published",
                "markdown": {
                    "path": res["md_rel"],
                    "bytes": len(res["md_bytes"]),
                    "sha256": sha256(res["md_bytes"]),
                },
                "docx": {
                    "path": res["docx_rel"],
                    "bytes": len(res["docx_bytes"]),
                    "sha256": sha256(res["docx_bytes"]),
                },
                "images": res["images"],
            })

        (stage / "index.json").write_text(
            json.dumps(index_entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        manifest = {
            "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "source": f"{base}/api/catalog (public endpoints only)",
            "public_fields": ["catalog metadata", "markdown manuscript", "Word manuscript", "public images"],
            "counts": {
                "resources": len(index_entries),
                "records": len(manifest_records),
                "markdown_files": len(index_entries),
                "docx_files": len(index_entries),
                "image_files": total_img_count,
                "markdown_bytes": total_md,
                "docx_bytes": total_docx,
                "image_bytes": total_img,
            },
            "records": manifest_records,
        }
        (stage / "manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

        if readme_text is not None:
            (stage / "README.md").write_text(readme_text, encoding="utf-8")
        # 原子替换：旧 archive 整体换成本次公开快照（editorial 在 articles 之外，不受影响）。
        if ARCHIVE.exists():
            shutil.rmtree(ARCHIVE)
        shutil.move(str(stage), str(ARCHIVE))
        print(f"done: {len(index_entries)} works, md={total_md/1e6:.1f}MB, docx={total_docx/1e6:.1f}MB, images={total_img_count} ({total_img/1e6:.1f}MB)")
        if email_hits:
            print(f"WARN: email-like strings in markdown ({len(email_hits)}): " + "; ".join(email_hits[:5]))
    finally:
        if stage.exists():
            shutil.rmtree(stage, ignore_errors=True)


if __name__ == "__main__":
    main()
