"""Choose the manuscript consistently for the reader, discussions and downloads."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import and_, case, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.submission.models import Submission


async def pick_manuscript(
    db: AsyncSession, resource_id: int, tenant_id: UUID, *, allow_original: bool = False
) -> Submission | None:
    """Use the same first readable version across the reader, downloads and exports."""
    markdown = and_(Submission.markdown_path.is_not(None), Submission.markdown_path != "")
    query = select(Submission).where(
        Submission.resource_id == resource_id, Submission.tenant_id == tenant_id
    )
    if allow_original:
        original = and_(Submission.file_path.is_not(None), Submission.file_path != "")
        query = query.where(or_(markdown, original)).order_by(case((markdown, 0), else_=1))
    else:
        query = query.where(markdown)
    result = await db.execute(query.order_by(Submission.id.asc()).limit(1))
    return result.scalar_one_or_none()
