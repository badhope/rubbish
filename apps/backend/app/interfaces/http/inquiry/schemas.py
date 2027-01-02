"""Wire contracts. The client may never choose an identity, author badge or moderation result."""

from __future__ import annotations

import re
from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic.alias_generators import to_camel

Standing = Literal[
    "disagreement", "unverified", "investigation", "clarified", "finding", "retraction"
]
Headline = Annotated[str, StringConstraints(min_length=1, max_length=300, strip_whitespace=True)]
Evidence = Annotated[str, StringConstraints(min_length=1, max_length=3000, strip_whitespace=True)]
Positive = Annotated[int, Field(strict=True, ge=1, le=2147483647)]


class Payload(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, extra="forbid", str_strip_whitespace=True)

    @field_validator("*", mode="before")
    @classmethod
    def text_only(cls, value: object) -> object:
        for item in value if isinstance(value, list) else [value]:
            if isinstance(item, str) and any(ord(c) < 32 and c not in "\n\r\t" for c in item):
                raise ValueError("Invalid control character")
        return value


class Paper(Payload):
    title: Headline
    authors: Headline
    institution: Headline
    field: Headline
    journal: Headline
    doi: Headline
    year: int = Field(default=0, ge=0, le=9999, strict=True)

    @field_validator("doi")
    @classmethod
    def canonical_doi(cls, value: str) -> str:
        doi = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", value, flags=re.I).lower()
        if not re.fullmatch(r"10\.\d{4,9}/[^\s<>]+", doi) or doi.startswith("10.5555/sec6.demo."):
            raise ValueError("Enter the DOI of a real paper")
        return doi


class StandingFields(Payload):
    standing: Standing
    standing_source: str = Field(default="", max_length=300)
    retraction_reason: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def check_source(self) -> Self:
        if (
            self.standing in {"investigation", "clarified", "finding", "retraction"}
            and not self.standing_source
        ):
            raise ValueError("An institutional or journal source is required")
        if self.standing == "retraction" and not self.retraction_reason:
            raise ValueError("A retraction reason is required")
        return self


class Submit(StandingFields):
    paper: Paper | None = None
    resource_id: Positive | None = None
    headline: Headline
    observation: Evidence
    where: Headline
    evidence: list[Evidence] = Field(min_length=1, max_length=24)
    origin: Literal["original", "reported"]
    report_source: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def complete(self) -> Self:
        if (self.paper is None) == (self.resource_id is None):
            raise ValueError("Specify a site paper or an external paper")
        if self.origin == "reported" and not self.report_source:
            raise ValueError("Cite the original report")
        if sum(map(len, self.evidence)) > 3000:
            raise ValueError("Evidence exceeds 3000 characters")
        return self


class Version(Payload):
    revision: Positive


class EntryIn(Version):
    kind: Literal["check", "report", "response", "correction"]
    body: Evidence
    note: str = Field(default="", max_length=3000)

    @model_validator(mode="after")
    def required_note(self) -> Self:
        if self.kind in {"report", "correction"} and not self.note:
            raise ValueError("Reports require evidence and corrections require a reason")
        if self.note and self.kind not in {"report", "correction"}:
            raise ValueError("Unexpected note")
        return self


class Decision(Version):
    action: Literal["approve", "decline", "withdraw"]
    reason: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def required_reason(self) -> Self:
        if self.action != "approve" and not self.reason:
            raise ValueError("A reason is required")
        return self


class SetStanding(StandingFields, Version):
    pass


class InquiryEdit(StandingFields, Version):
    """Administrator edit of a published record's public fields."""

    paper: Paper
    headline: Headline
    observation: Evidence
    where: Headline
    evidence: list[Evidence] = Field(min_length=1, max_length=24)
    origin: Literal["original", "reported"]
    report_source: str = Field(default="", max_length=300)
    note: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def complete(self) -> Self:
        if self.origin == "reported" and not self.report_source:
            raise ValueError("Cite the original report")
        if sum(map(len, self.evidence)) > 3000:
            raise ValueError("Evidence exceeds 3000 characters")
        return self
