#!/usr/bin/env python3
"""Migrate a frozen list of legacy Future Outlook articles into absurd papers.

Safety rules (PR #85 requirement 4):

* Only IDs explicitly listed in the manifest are touched — never keyword
  matching or automatic guesses.
* Default mode is ``dry-run``; ``--apply`` must be given explicitly.
* A JSON backup is written before any UPDATE and the batch id is recorded on
  every audit row so ``--rollback <batch>`` can restore ``before`` values.
* Already-migrated rows are skipped (idempotent); missing rows and rows that
  conflict with the paper track are reported and left untouched.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

ACTION = "migration.perspectives_to_absurd"
ROLLBACK_ACTION = "migration.perspectives_to_absurd_rollback"
DEFAULT_MANIFEST = Path(__file__).with_name("perspectives-legacy-manifest.json")
DEFAULT_BACKUP_DIR = Path(__file__).with_name("backups")


def _is_postgres(url: str) -> bool:
    return url.startswith("postgresql")


def _cast(url: str, expr: str, kind: str) -> str:
    if _is_postgres(url):
        target = "uuid" if kind == "uuid" else "jsonb"
        return f"CAST({expr} AS {target})"
    return expr


def _load_manifest(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise SystemExit("manifest must be a JSON object")
    ids: list[int] = []
    for raw in data.get("ids") or []:
        if isinstance(raw, bool) or not isinstance(raw, int) or raw <= 0:
            raise SystemExit(f"invalid resource id in manifest: {raw!r}")
        ids.append(raw)
    if len(set(ids)) != len(ids):
        raise SystemExit("manifest contains duplicate ids")
    tenant = data.get("tenant_id")
    return {
        "ids": ids,
        "tenant_id": str(tenant) if tenant else None,
        "source": str(data.get("source") or "perspectives-legacy-manifest"),
        "note": str(data.get("note") or ""),
    }


async def _fetch_resource(conn: Any, url: str, rid: int, tenant: str | None) -> dict[str, Any] | None:
    clause = "id = :id"
    params: dict[str, Any] = {"id": rid}
    if tenant:
        clause += f" AND tenant_id = {_cast(url, ':tenant_id', 'uuid')}"
        params["tenant_id"] = tenant
    row = (
        await conn.execute(
            text(
                "SELECT id, tenant_id, title, type, track, content_track, content_category "
                f"FROM resources WHERE {clause}"
            ),
            params,
        )
    ).mappings().first()
    return dict(row) if row else None


def _classify(row: dict[str, Any]) -> str:
    track = row.get("track") or ""
    ct = row.get("content_track")
    cc = row.get("content_category")
    if track == "absurd" and ct == "paper":
        return "already_migrated"
    if ct == "essay" or cc in {"fun", "rant"}:
        return "conflict"
    if track not in {"", "serious", "absurd", None}:
        return "conflict"
    if ct not in {None, "", "paper"}:
        return "conflict"
    return "candidate"


def _before(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "track": row.get("track"),
        "content_track": row.get("content_track"),
        "content_category": row.get("content_category"),
        "type": row.get("type"),
        "title": row.get("title"),
    }


def _jsonable(row: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in row.items():
        out[key] = str(value) if key in {"tenant_id"} and value is not None else value
    return out


async def migrate(args: argparse.Namespace) -> dict[str, Any]:
    manifest = _load_manifest(Path(args.manifest))
    ids: list[int] = manifest["ids"]
    tenant = args.tenant or manifest["tenant_id"]
    url = args.db or os.environ.get("RUBBISH_DATABASE_URL")
    mode = "apply" if args.apply else "dry-run"
    if not ids:
        return {
            "ok": True,
            "mode": mode,
            "manifest": str(args.manifest),
            "source": manifest["source"],
            "counts": {
                "manifest": 0,
                "candidates": 0,
                "updated": 0,
                "already_migrated": 0,
                "missing": 0,
                "conflict": 0,
            },
            "candidates": [],
            "already_migrated": [],
            "missing": [],
            "conflict": [],
            "note": "Manifest has no frozen IDs; nothing to migrate.",
        }
    if not url:
        raise SystemExit("RUBBISH_DATABASE_URL is required when the manifest contains IDs")

    engine = create_async_engine(url)
    batch = "persp-" + datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid4().hex[:6]
    result: dict[str, Any] = {
        "ok": True,
        "mode": mode,
        "batch": batch,
        "manifest": str(args.manifest),
        "source": manifest["source"],
        "candidates": [],
        "already_migrated": [],
        "missing": [],
        "conflict": [],
        "updated": [],
        "backup": None,
    }
    async with engine.begin() as conn:
        found: list[tuple[int, dict[str, Any], str]] = []
        for rid in ids:
            row = await _fetch_resource(conn, url, rid, tenant)
            if row is None:
                result["missing"].append(rid)
                continue
            status = _classify(row)
            found.append((rid, row, status))
            if status == "candidate":
                result["candidates"].append(
                    {"id": rid, "title": row.get("title"), "before": _before(row)}
                )
            elif status == "already_migrated":
                result["already_migrated"].append(rid)
            else:
                result["conflict"].append(
                    {
                        "id": rid,
                        "title": row.get("title"),
                        "reason": "resource is not a serious/press paper record",
                        "before": _before(row),
                    }
                )
        if args.apply and result["candidates"]:
            backup_dir = Path(args.backup_dir)
            backup_dir.mkdir(parents=True, exist_ok=True)
            backup_path = backup_dir / f"{batch}.json"
            backup = {
                "batch": batch,
                "created_at": datetime.now(UTC).isoformat(),
                "source": manifest["source"],
                "manifest": str(args.manifest),
                "rows": [
                    {"id": rid, **_jsonable(row)} for rid, row, status in found if status == "candidate"
                ],
            }
            backup_path.write_text(
                json.dumps(backup, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            result["backup"] = str(backup_path)
            for rid, row, status in found:
                if status != "candidate":
                    continue
                before = _before(row)
                after = {
                    "track": "absurd",
                    "content_track": "paper",
                    "content_category": row.get("content_category"),
                    "type": row.get("type"),
                    "title": row.get("title"),
                }
                await conn.execute(
                    text(
                        "UPDATE resources SET track = 'absurd', content_track = 'paper' "
                        "WHERE id = :id AND tenant_id = "
                        + _cast(url, ":tenant_id", "uuid")
                    ),
                    {"id": rid, "tenant_id": str(row["tenant_id"])},
                )
                payload = json.dumps(
                    {
                        "batch": batch,
                        "source": manifest["source"],
                        "manifest": str(args.manifest),
                        "before": before,
                        "after": after,
                        "title": row.get("title"),
                    },
                    ensure_ascii=False,
                )
                await conn.execute(
                    text(
                        "INSERT INTO audit_logs "
                        "(tenant_id, actor_user_id, action, target_type, target_id, payload, created_at) "
                        f"VALUES ({_cast(url, ':tenant_id', 'uuid')}, NULL, :action, "
                        f"'resource', :target_id, {_cast(url, ':payload', 'json')}, :created_at)"
                    ),
                    {
                        "tenant_id": str(row["tenant_id"]),
                        "action": ACTION,
                        "target_id": str(rid),
                        "payload": payload,
                        "created_at": datetime.now(UTC),
                    },
                )
                result["updated"].append(rid)
    await engine.dispose()
    result["counts"] = {
        "manifest": len(ids),
        "candidates": len(result["candidates"]),
        "updated": len(result["updated"]),
        "already_migrated": len(result["already_migrated"]),
        "missing": len(result["missing"]),
        "conflict": len(result["conflict"]),
    }
    return result


async def rollback(args: argparse.Namespace) -> dict[str, Any]:
    url = args.db or os.environ.get("RUBBISH_DATABASE_URL")
    if not args.rollback:
        raise SystemExit("batch id required")
    if not url:
        raise SystemExit("RUBBISH_DATABASE_URL is required for rollback")
    engine = create_async_engine(url)
    restored: list[int] = []
    skipped: list[dict[str, Any]] = []
    async with engine.begin() as conn:
        rows = (
            await conn.execute(
                text(
                    "SELECT id, tenant_id, target_id, payload FROM audit_logs "
                    "WHERE action = :action ORDER BY id"
                ),
                {"action": ACTION},
            )
        ).mappings().all()
        entries = []
        for row in rows:
            payload = row["payload"]
            if isinstance(payload, str):
                try:
                    payload = json.loads(payload)
                except ValueError:
                    continue
            if isinstance(payload, dict) and payload.get("batch") == args.rollback:
                entries.append((row, payload))
        for row, payload in entries:
            before = payload.get("before") or {}
            try:
                rid = int(row["target_id"])
            except (TypeError, ValueError):
                continue
            current = (
                await conn.execute(
                    text(
                        "SELECT id, tenant_id, track, content_track FROM resources WHERE id = :id"
                    ),
                    {"id": rid},
                )
            ).mappings().first()
            if current is None:
                skipped.append({"id": rid, "reason": "missing"})
                continue
            if current.get("track") != "absurd" or current.get("content_track") != "paper":
                skipped.append(
                    {
                        "id": rid,
                        "reason": "changed_after_migration",
                        "current": {
                            "track": current.get("track"),
                            "content_track": current.get("content_track"),
                        },
                    }
                )
                continue
            await conn.execute(
                text(
                    "UPDATE resources SET track = :track, content_track = :content_track "
                    "WHERE id = :id AND tenant_id = "
                    + _cast(url, ":tenant_id", "uuid")
                ),
                {
                    "track": before.get("track") or "serious",
                    "content_track": before.get("content_track"),
                    "id": rid,
                    "tenant_id": str(row["tenant_id"]),
                },
            )
            restored.append(rid)
            roll_payload = json.dumps(
                {"batch": args.rollback, "before": payload.get("after"), "after": before},
                ensure_ascii=False,
            )
            await conn.execute(
                text(
                    "INSERT INTO audit_logs "
                    "(tenant_id, actor_user_id, action, target_type, target_id, payload, created_at) "
                    f"VALUES ({_cast(url, ':tenant_id', 'uuid')}, NULL, :action, "
                    f"'resource', :target_id, {_cast(url, ':payload', 'json')}, :created_at)"
                ),
                {
                    "tenant_id": str(row["tenant_id"]),
                    "action": ROLLBACK_ACTION,
                    "target_id": str(rid),
                    "payload": roll_payload,
                    "created_at": datetime.now(UTC),
                },
            )
    await engine.dispose()
    return {
        "ok": True,
        "mode": "rollback",
        "batch": args.rollback,
        "restored": restored,
        "skipped": skipped,
    }

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", default=str(DEFAULT_MANIFEST))
    parser.add_argument("--db", default=None, help="SQLAlchemy async database URL (defaults to RUBBISH_DATABASE_URL)")
    parser.add_argument("--tenant", default=None, help="optional tenant UUID filter")
    parser.add_argument("--apply", action="store_true", help="actually update rows (default dry-run)")
    parser.add_argument("--backup-dir", default=str(DEFAULT_BACKUP_DIR))
    parser.add_argument("--rollback", default=None, metavar="BATCH")
    args = parser.parse_args(argv)
    output = asyncio.run(rollback(args) if args.rollback else migrate(args))
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
