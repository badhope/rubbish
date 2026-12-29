from __future__ import annotations

import pytest

from app.domain.academic.citation import STYLE_LABELS, format_citation


def test_csl_formats_english_journal_article() -> None:
    kwargs = {
        "title": "Deep Reading",
        "authors": "John Smith; Alice Lee",
        "venue": "Journal of Tests",
        "year": 2021,
        "doi": "10.1000/xyz",
    }
    assert format_citation("gbt7714", **kwargs) == (
        "SMITH J, LEE A, 2021. Deep Reading[J/OL]. Journal of Tests. DOI:10.1000/xyz."
    )
    assert format_citation("apa", **kwargs) == (
        "Smith, J., & Lee, A. (2021). Deep Reading. Journal of Tests. https://doi.org/10.1000/xyz"
    )
    assert format_citation("mla", **kwargs) == (
        "Smith, J., and A. Lee. “Deep Reading”. Journal of Tests, 2021, https://doi.org/10.1000/xyz."
    )


def test_webpage_keeps_concise_legacy_formats() -> None:
    assert (
        format_citation("gbt7714", title="无作者网页资料", url="https://example.org/a")
        == "无作者网页资料[EB/OL]. https://example.org/a."
    )
    assert format_citation("apa", title="A Page", authors="张三", url="https://example.org") == (
        "张三 (n.d.). A Page. https://example.org"
    )


def test_citation_rejects_unknown_style_and_empty_title() -> None:
    assert set(STYLE_LABELS) == {"gbt7714", "apa", "mla"}
    with pytest.raises(ValueError):
        format_citation("chicago", title="x")
    with pytest.raises(ValueError):
        format_citation("apa", title="  ")
