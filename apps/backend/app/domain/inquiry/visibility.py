"""Visibility of a concern linked to a site paper, shared by the API and HTML."""

from uuid import UUID

from sqlalchemy import ColumnElement, or_, select

from app.domain.catalog.models import Resource
from app.domain.catalog.visibility import public_conditions
from app.domain.inquiry.models import Inquiry


def visible_paper() -> ColumnElement[bool]:
    return or_(
        Inquiry.resource_id.is_(None),
        select(Resource.id)
        .where(
            Resource.id == Inquiry.resource_id,
            Resource.tenant_id == Inquiry.tenant_id,
            *public_conditions(),
        )
        .correlate(Inquiry)
        .exists(),
    )


def public_feed(tenant_id: UUID, q: str) -> list[ColumnElement[bool]]:
    """Keep the first document and the paginated feed on the same public set."""
    clauses = [Inquiry.tenant_id == tenant_id, Inquiry.state == "published", visible_paper()]
    if q.strip():
        clauses.append(Inquiry.search_text.contains(q.strip().casefold(), autoescape=True))
    return clauses
