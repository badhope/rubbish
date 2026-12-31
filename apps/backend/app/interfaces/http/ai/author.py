"""Author-only file and forum operations for personal tokens."""

from __future__ import annotations

import json
from typing import Annotated, Any

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.domain.forum.models import ForumTopic
from app.interfaces.http.ai.scopes import (
    SCOPE_FORUM_READ,
    SCOPE_FORUM_WRITE,
    SCOPE_SUBMISSION_WRITE,
    TokenIdentity,
    require_scope,
)
from app.interfaces.http.ai.tools import (
    ToolContext,
    ToolInputError,
    _latest_version,
    _preflight,
    file_manuscript_body,
    submit_manuscript,
)
from app.interfaces.http.forum import routes as forum
from app.interfaces.http.submission import routes_files as files
from app.models import User

router = APIRouter(prefix="/author")
Db = Annotated[AsyncSession, Depends(get_db)]
Writer = Annotated[TokenIdentity, Depends(require_scope(SCOPE_SUBMISSION_WRITE))]
ForumReader = Annotated[TokenIdentity, Depends(require_scope(SCOPE_FORUM_READ))]
ForumWriter = Annotated[TokenIdentity, Depends(require_scope(SCOPE_FORUM_WRITE))]


def _fields(raw: str) -> dict[str, Any]:
    try:
        value = json.loads(raw)
    except ValueError as exc:
        raise HTTPException(422, "metadata must be a JSON object") from exc
    if not isinstance(value, dict):
        raise HTTPException(422, "metadata must be a JSON object")
    return value


@router.post("/submissions/check-file")
async def check_file(
    identity: Writer, db: Db, metadata: str = Form(...), file: UploadFile = File(...)
) -> Any:
    ctx = ToolContext(identity, db)
    args = _fields(metadata)
    if args.get("body_markdown"):
        await files._read_upload_for_conversion(file)
    else:
        args["body_markdown"] = await file_manuscript_body(ctx, file)
    try:
        return await _preflight(ctx, args)
    except ToolInputError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/submissions/submit-file")
async def submit_file(
    identity: Writer, db: Db, metadata: str = Form(...), file: UploadFile = File(...)
) -> Any:
    try:
        return await submit_manuscript(ToolContext(identity, db), _fields(metadata), original=file)
    except ToolInputError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/submissions/{submission_id}/resubmit-file")
async def revise_file(
    submission_id: int,
    background_tasks: BackgroundTasks,
    identity: Writer,
    db: Db,
    file: UploadFile = File(...),
    note: str | None = Form(None, max_length=5000),
    confirm: bool = Form(...),
    expected_latest_version: int | None = Form(None, ge=1),
) -> Any:
    if not confirm:
        raise HTTPException(422, "Explicit confirmation is required")
    if expected_latest_version is not None:
        from app.interfaces.http.submission.routes import _get_author_revision

        entry = await _get_author_revision(db, submission_id, identity.user.id)
        if await _latest_version(ToolContext(identity, db), entry) != expected_latest_version:
            raise HTTPException(409, "稿件版本已变化，请重新读取后再修回")
    return await files.resubmit_with_file(
        submission_id=submission_id,
        background_tasks=background_tasks,
        file=file,
        note=note,
        current_user=identity.user,
        db=db,
    )


def _mine(identity: TokenIdentity) -> Select[tuple[ForumTopic]]:
    return select(ForumTopic).where(
        ForumTopic.tenant_id == identity.user.tenant_id,
        ForumTopic.author_id == identity.user.id,
    )


async def _own_topic(db: AsyncSession, identity: TokenIdentity, topic_id: int) -> ForumTopic:
    topic = await db.scalar(
        _mine(identity).where(ForumTopic.id == topic_id, ForumTopic.deleted_at.is_(None))
    )
    if topic is None:
        raise HTTPException(404, "找不到你署名的这个主题")
    return topic


@router.get("/topics")
async def my_topics(
    identity: ForumReader,
    db: Db,
    before_id: int | None = Query(None, ge=1),
    limit: int = Query(20, ge=1, le=50),
) -> Any:
    stmt = _mine(identity).where(ForumTopic.deleted_at.is_(None))
    if before_id is not None:
        stmt = stmt.where(ForumTopic.id < before_id)
    rows = await db.scalars(stmt.order_by(ForumTopic.id.desc()).limit(limit))
    return {
        "data": [
            {
                "id": t.id,
                "kind": t.kind,
                "title": t.title,
                "moderation_status": t.moderation_status,
                "created_at": t.created_at,
            }
            for t in rows
        ]
    }


@router.get("/topics/{topic_id}")
async def my_topic(topic_id: int, identity: ForumReader, db: Db) -> forum.TopicOut:
    await _own_topic(db, identity, topic_id)
    return await forum.get_topic(topic_id, db, identity.user)


@router.post("/topics")
async def publish_topic(
    request: Request,
    payload: forum.TopicCreate,
    identity: ForumWriter,
    db: Db,
    key: Annotated[str, Header(alias="Idempotency-Key", min_length=8, max_length=100)],
) -> Any:
    await db.execute(select(User.id).where(User.id == identity.user.id).with_for_update())
    existing = await db.scalar(_mine(identity).where(ForumTopic.client_ref == key))
    if existing is not None:
        if existing.deleted_at is not None:
            raise HTTPException(409, "此请求对应的主题已经删除")
        topic = await forum.get_topic(existing.id, db, identity.user)
        return {**topic.model_dump(), "replayed": True}
    topic = await forum.create_author_topic(request, payload, identity.user, db, client_ref=key)
    return {**topic.model_dump(), "replayed": False}


@router.patch("/topics/{topic_id}")
async def edit_topic(
    topic_id: int, payload: forum.TopicEditRequest, identity: ForumWriter, db: Db
) -> forum.TopicOut:
    return await forum.edit_topic(topic_id, payload, identity.user, db)


@router.delete("/topics/{topic_id}", status_code=204)
async def delete_topic(topic_id: int, identity: ForumWriter, db: Db) -> Response:
    await _own_topic(db, identity, topic_id)
    await forum.delete_topic(topic_id, identity.user, db)
    return Response(status_code=204)
