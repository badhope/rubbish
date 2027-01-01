"""Wire contracts for Future Outlook issues, articles and the editorial desk."""

from __future__ import annotations

from datetime import date
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

Kind = Literal["daily", "article"]
Status = Literal["draft", "published"]


class Payload(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")

    @field_validator("*", mode="before")
    @classmethod
    def clean_control_characters(cls, value: object) -> object:
        if isinstance(value, str):
            if any(ord(c) < 32 and c not in "\n\r\t" for c in value):
                raise ValueError("Invalid control character")
            return value.strip().replace("\r\n", "\n").replace("\r", "\n")
        return value


class DailyItem(Payload):
    title: str = Field(default="", max_length=200)
    summary: str = Field(default="", max_length=600)
    source: str = Field(default="", max_length=200)
    source_url: str = Field(default="", max_length=500)
    comment: str = Field(default="", max_length=1000)

    @field_validator("source_url")
    @classmethod
    def safe_source_url(cls, value: str) -> str:
        if not value:
            return ""
        parsed = urlparse(value)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Source link must start with http(s)://")
        return value

    def empty(self) -> bool:
        return not any((self.title, self.summary, self.source, self.source_url, self.comment))

    def complete(self) -> bool:
        return bool(self.title and self.summary and self.source)


class WorkingBase(Payload):
    issue_date: date | None = None
    title: str = Field(default="", max_length=200)
    summary: str = Field(default="", max_length=600)
    body: str = Field(default="", max_length=20000)


class WorkingFields(WorkingBase):
    items: list[DailyItem] = Field(default_factory=list, max_length=10)


class CreateIn(WorkingBase):
    kind: Kind
    items: list[DailyItem] | None = Field(default=None, max_length=10)


class VersionIn(Payload):
    revision: int = Field(ge=1, strict=True)


class EditIn(WorkingFields, VersionIn):
    pass


class PublishIn(VersionIn):
    pass


class RestoreIn(VersionIn):
    pass


def item_payload(item: DailyItem) -> dict[str, str]:
    return {
        "title": item.title,
        "summary": item.summary,
        "source": item.source,
        "sourceUrl": item.source_url,
        "comment": item.comment,
    }


def items_payload(items: list[DailyItem]) -> list[dict[str, str]]:
    return [item_payload(item) for item in items]


def item_from_stored(value: object) -> DailyItem | None:
    if not isinstance(value, dict):
        return None
    try:
        return DailyItem.model_validate(value)
    except Exception:
        return None
