from __future__ import annotations

from app.academic_agent import general_tools as tools


def test_bing_search_parses_html_results(monkeypatch) -> None:
    sample = """
    <html><body><ol>
      <li class="b_algo">
        <h2><a href="https://example.org/a?x=1&amp;y=2">A &amp; B 标题</a></h2>
        <p>第一段  摘要 <b>加粗</b></p>
      </li>
      <li class="b_algo"><div>no anchor</div></li>
      <li class="b_algo">
        <h2><a href="https://example.org/b">第二条</a></h2>
        <p>摘要二 阅读更多</p>
      </li>
    </ol></body></html>
    """
    monkeypatch.setattr(tools, "_fetch_html", lambda req: sample)
    rows = tools._bing_search("测试", max_results=5)
    assert rows == [
        {
            "title": "A & B 标题",
            "snippet": "第一段 摘要 加粗",
            "url": "https://example.org/a?x=1&y=2",
        },
        {"title": "第二条", "snippet": "摘要二", "url": "https://example.org/b"},
    ]


def test_so_search_prefers_data_mdurl_and_filters_non_http(monkeypatch) -> None:
    sample = """
    <html><body><ul>
      <li class="res-list">
        <h3><a href="/redirect" data-mdurl="https://example.org/so">搜索 标题</a></h3>
        <p class="res-desc">360 摘要&#160;内容</p>
      </li>
      <li class="res-list">
        <h3><a href="/local-only">站内链接</a></h3>
      </li>
    </ul></body></html>
    """
    monkeypatch.setattr(tools, "_fetch_html", lambda req: sample)
    rows = tools._so_search("测试", max_results=5)
    assert rows == [
        {"title": "搜索 标题", "snippet": "360 摘要 内容", "url": "https://example.org/so"}
    ]


def test_search_parsers_accept_empty_document(monkeypatch) -> None:
    monkeypatch.setattr(tools, "_fetch_html", lambda req: "   ")
    assert tools._bing_search("x") == []
    assert tools._so_search("x") == []
