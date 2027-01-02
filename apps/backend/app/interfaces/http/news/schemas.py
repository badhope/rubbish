"""News wire format. Summaries contain neither the article text nor the cover binary."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

from app.domain.news.covers import MAX_COVER_LENGTH
from app.domain.news.models import NewsStory

# Keys denote fixed internal routes, never a URL supplied by an editor.
Destination = Literal[
    "about",
    "advances",
    "perspectives",
    "open",
    "rubbish",
    "inquiry",
    "ai-lab",
    "books",
    "toolbox",
    "catalog",
    "clients",
    "guidelines",
]
_SAMPLE_DESTINATION: dict[str, Destination] = {
    "a-new-name": "about",
    "inquiry-opens": "inquiry",
    "assistant-in-ai-lab": "ai-lab",
    "whole-books": "books",
}


class NewsModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class StoryIn(NewsModel):
    destination: Destination | None = None
    headline: str = Field(min_length=1, max_length=48)
    headline_en: str = Field(default="", max_length=90)
    dek: str = Field(default="", max_length=90)
    dek_en: str = Field(default="", max_length=160)
    body: str = Field(default="", max_length=8000)
    body_en: str = Field(default="", max_length=8000)
    cover_alt: str = Field(default="", max_length=160)
    source_url: str = Field(default="", max_length=500)
    source_label: str = Field(default="", max_length=120)
    # On update an omitted cover preserves the existing file.
    cover: str | None = Field(default=None, max_length=MAX_COVER_LENGTH)
    status: Literal["draft", "published"] = "draft"

    @field_validator(
        "headline",
        "headline_en",
        "dek",
        "dek_en",
        "body",
        "body_en",
        "cover_alt",
        "source_url",
        "source_label",
        mode="before",
    )
    @classmethod
    def clean_text(cls, value: object) -> object:
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("invalid_news_text")
            return value.strip().replace("\r\n", "\n").replace("\r", "\n")
        return value

    @field_validator("source_url")
    @classmethod
    def safe_source_url(cls, value: str) -> str:
        if not value:
            return ""
        parsed = urlparse(value)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Source link must start with http(s)://")
        return value


class StoryEdit(StoryIn):
    revision: int = Field(ge=1, strict=True)


class StatusChange(NewsModel):
    revision: int = Field(ge=1, strict=True)
    status: Literal["draft", "published"]


class Move(NewsModel):
    revision: int = Field(ge=1, strict=True)
    direction: Literal[-1, 1]


class StorySummary(NewsModel):
    id: str
    headline: str
    headline_en: str
    dek: str
    dek_en: str
    cover: str
    cover_alt: str
    by: str
    status: Literal["draft", "published"]
    published_at: datetime | None
    updated_at: datetime
    is_sample: bool
    revision: int


class StoryDetail(StorySummary):
    destination: Destination | None = None
    body: str
    body_en: str
    source_url: str
    source_label: str
    next: StorySummary | None = None


class DeskPage(NewsModel):
    items: list[StorySummary]
    total: int


def summary(row: NewsStory, *, studio: bool = False) -> StorySummary:
    cover = row.cover_ref
    if cover.startswith("image/"):
        prefix = "/api/studio/news" if studio else "/api/news"
        cover = f"{prefix}/{row.slug}/cover?v={row.revision}"
    return StorySummary(
        id=row.slug,
        headline=row.headline,
        headline_en=row.headline_en,
        dek=row.dek,
        dek_en=row.dek_en,
        cover=cover,
        cover_alt=row.cover_alt,
        by=row.byline,
        is_sample=row.is_sample,
        revision=row.revision,
        status="published" if row.published_at else "draft",
        published_at=row.published_at.replace(tzinfo=UTC) if row.published_at else None,
        updated_at=row.updated_at.replace(tzinfo=UTC),
    )


def detail(
    row: NewsStory, *, studio: bool = False, following: NewsStory | None = None
) -> StoryDetail:
    return StoryDetail(
        **summary(row, studio=studio).model_dump(),
        destination=_SAMPLE_DESTINATION.get(row.slug) if row.is_sample else row.destination,
        body=row.body,
        body_en=row.body_en,
        source_url=row.source_url,
        source_label=row.source_label,
        next=summary(following) if following else None,
    )
