"""P3 PDF 页码来源定位 + P4 Crossref/OpenAlex 元数据解析测试。"""

from __future__ import annotations

from app.academic_agent.attachment_text import extract_pdf_text
from app.academic_agent.routes.references import (
    clean_doi,
    parse_crossref_item,
    parse_openalex_item,
)


def _two_page_pdf() -> bytes:
    import pymupdf

    doc = pymupdf.open()
    for text in ("First page content", "Second page content"):
        page = doc.new_page()
        page.insert_text((72, 72), text)
    return doc.tobytes()


def test_pdf_text_includes_page_markers_for_citation() -> None:
    body, note = extract_pdf_text(_two_page_pdf())
    assert note == ""
    assert "[第 1 页]" in body and "First page content" in body
    assert "[第 2 页]" in body and "Second page content" in body


def test_clean_doi_strips_url_and_prefix() -> None:
    assert clean_doi("https://doi.org/10.1000/ABC") == "10.1000/ABC"
    assert clean_doi("doi: 10.1000/xyz") == "10.1000/xyz"
    assert clean_doi(" 10.1000/q ") == "10.1000/q"


def test_parse_crossref_and_openalex_metadata() -> None:
    cr = parse_crossref_item(
        {
            "title": ["A Crossref Paper"],
            "author": [{"given": "Ada", "family": "Lovelace"}],
            "container-title": ["Journal of Tests"],
            "issued": {"date-parts": [[2024, 5, 1]]},
            "DOI": "10.1000/test",
            "URL": "https://doi.org/10.1000/test",
        }
    )
    assert cr is not None and cr.title == "A Crossref Paper" and cr.authors == "Ada Lovelace"
    assert cr.venue == "Journal of Tests" and cr.year == 2024 and cr.doi == "10.1000/test"

    oa = parse_openalex_item(
        {
            "display_name": "OpenAlex Paper",
            "authorships": [{"author": {"display_name": "Grace Hopper"}}],
            "publication_year": 1952,
            "doi": "https://doi.org/10.1000/oa",
            "primary_location": {"source": {"display_name": "Annals"}},
        }
    )
    assert oa is not None and oa.title == "OpenAlex Paper" and oa.authors == "Grace Hopper"
    assert oa.year == 1952 and oa.venue == "Annals" and oa.doi == "10.1000/oa"
