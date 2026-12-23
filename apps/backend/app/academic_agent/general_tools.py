"""Rubbish 学术助手的领域无关工具：当前时间与联网搜索。

领域无关的两个通用能力：读取当前时间、联网搜索。
"""

from __future__ import annotations

import asyncio
import html
import re
import urllib.parse
import urllib.request
from typing import Any

TOOL_RESULT_MAX_CHARS = 2500


def _schema(
    name: str,
    description: str,
    properties: dict[str, Any] | None = None,
    required: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": properties or {},
                "required": required or [],
                "additionalProperties": False,
            },
        },
    }


GENERAL_TOOLS: list[dict[str, Any]] = [
    _schema(
        "get_now",
        "查询当前日期与时间（服务器本地时区）。适合回答「今天几号」「现在几点」等时间问题。",
    ),
    _schema(
        "web_search",
        "联网搜索，返回相关结果标题。适合回答最新新闻、时事、科普等需要外部信息的问题。",
        {"q": {"type": "string", "description": "搜索关键词"}},
        ["q"],
    ),
]


def truncate_tool_result(text: str) -> str:
    if len(text) <= TOOL_RESULT_MAX_CHARS:
        return text
    return text[:TOOL_RESULT_MAX_CHARS] + "…（已截断，只保留关键内容）"


async def tool_get_now(_args: dict[str, Any]) -> str:
    """返回当前日期与时间（服务器本地时区）。"""
    import datetime as _dt

    now = _dt.datetime.now()
    return f"现在是 {now.strftime('%Y-%m-%d %H:%M:%S')}（服务器本地时间）。"


def _fetch_html(req: urllib.request.Request) -> str:
    """只允许 HTTPS 的同步抓取；scheme 在这里强制校验，不信任调用方拼出的 URL。"""
    parsed = urllib.parse.urlparse(req.full_url)
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError(f"拒绝非 HTTPS 抓取地址：{parsed.scheme or '空'}")
    with urllib.request.urlopen(req, timeout=8) as resp:  # nosec B310 — 上方已强制 HTTPS
        return str(resp.read().decode("utf-8", "ignore"))


def _bing_search(q: str, max_results: int = 5) -> list[dict[str, str]]:
    url = "https://cn.bing.com/search?" + urllib.parse.urlencode(
        {"q": q, "setlang": "zh-Hans", "count": max_results}
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
            ),
            "Accept-Language": "zh-CN,zh;q=0.9",
        },
    )
    html_text = _fetch_html(req)
    out: list[dict[str, str]] = []
    for block in re.findall(r'<li class="b_algo".*?</li>', html_text, flags=re.S):
        m = re.search(r'<h2[^>]*>.*?<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', block, flags=re.S)
        if not m:
            continue
        link = html.unescape(m.group(1))
        title = html.unescape(re.sub(r"<[^>]+>", "", m.group(2))).strip()
        sn = re.search(r"<p[^>]*>(.*?)</p>", block, flags=re.S)
        snippet = (
            html.unescape(re.sub(r"<[^>]+>", "", sn.group(1)))
            .replace("\u2002", " ")
            .replace("阅读更多", "")
            .strip(" ：")
            if sn
            else ""
        )
        if title:
            out.append({"title": title, "snippet": snippet, "url": link})
        if len(out) >= max_results:
            break
    return out


def _so_search(q: str, max_results: int = 5) -> list[dict[str, str]]:
    url = "https://www.so.com/s?q=" + urllib.parse.quote(q)
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
            ),
            "Accept-Language": "zh-CN,zh;q=0.9",
        },
    )
    html_text = _fetch_html(req)
    out: list[dict[str, str]] = []
    starts = [m.start() for m in re.finditer(r'<li class="res-list', html_text)]
    for i, start in enumerate(starts):
        block = html_text[start : starts[i + 1] if i + 1 < len(starts) else start + 3000]
        m = re.search(r'<h3[^>]*>.*?<a[^>]+href="([^"]+)"(.*?)>(.*?)</a>', block, flags=re.S)
        if not m:
            continue
        link, attrs, raw_title = m.group(1), m.group(2), m.group(3)
        md = re.search(r'data-mdurl="([^"]+)"', attrs)
        if md:
            link = md.group(1)
        title = html.unescape(re.sub(r"<[^>]+>", "", raw_title)).strip()
        sn = re.search(r'<p class="res-desc"[^>]*>(.*?)</p>', block, flags=re.S)
        snippet = (
            html.unescape(re.sub(r"<[^>]+>", "", sn.group(1))).replace("\xa0", " ").strip(" ：")
            if sn
            else ""
        )
        if title and link.startswith("http"):
            out.append({"title": title, "snippet": snippet, "url": html.unescape(link)})
        if len(out) >= max_results:
            break
    return out


def _load_ddgs() -> Any:
    """导入 duckduckgo_search 并恢复被 import 副作用替换的事件循环策略。"""
    prev_policy = asyncio.get_event_loop_policy()
    try:
        import duckduckgo_search
    finally:
        asyncio.set_event_loop_policy(prev_policy)
    return duckduckgo_search


async def tool_web_search(args: dict[str, Any]) -> str:
    """联网搜索；失败返回明确提示，不抛错。"""
    q = str((args or {}).get("q") or "").strip()
    if not q:
        return "缺少搜索关键词（q）。"
    loop = asyncio.get_running_loop()
    results: list[dict[str, str]] = []
    try:
        results = await loop.run_in_executor(None, _bing_search, q)
    except Exception:
        results = []
    news_intent = any(w in q for w in ("新闻", "最新", "今日", "消息", "动态", "热点"))
    junk = sum(1 for r in results if ("百科" in r["title"] or "汉典" in r["title"]))
    if news_intent and (not results or junk >= max(2, len(results) // 2)):
        alt_q = q.replace("人工智能", "AI").replace("今日", "").strip()
        if alt_q and alt_q != q:
            try:
                alt = await loop.run_in_executor(None, _bing_search, alt_q)
                if alt:
                    results = alt
            except Exception:
                pass
    junk = sum(1 for r in results if ("百科" in r["title"] or "汉典" in r["title"]))
    if news_intent and (not results or junk >= max(2, len(results) // 2)):
        try:
            alt = await loop.run_in_executor(None, _so_search, q)
            if alt:
                results = alt
        except Exception:
            pass
    if not results:
        try:
            DDGS = _load_ddgs().DDGS

            def _search() -> list[dict[str, str]]:
                with DDGS() as ddgs:
                    return [
                        {
                            "title": r.get("title", ""),
                            "snippet": r.get("body", ""),
                            "url": r.get("href", ""),
                        }
                        for r in ddgs.text(q, region="wt-wt", safesearch="moderate", max_results=5)
                        if r.get("title")
                    ]

            results = await asyncio.wait_for(loop.run_in_executor(None, _search), timeout=10.0)
        except TimeoutError:
            return "联网搜索超时（10 秒）。请稍后再试，或关闭深度研究先回答资料内的问题。"
        except Exception as exc:
            return f"联网搜索暂时不可用：{type(exc).__name__}。请稍后再试。"
    if not results:
        return f"未找到「{q}」的相关结果，换个说法再试试。"
    lines = [
        f"- {r['title']}"
        + (f"：{r['snippet']}" if r.get("snippet") else "")
        + (f"（{r['url']}）" if r.get("url") else "")
        for r in results
    ]
    return "搜索结果（请在回答中用这些链接标注来源）：\n" + "\n".join(lines)


GENERAL_IMPL: dict[str, Any] = {"get_now": tool_get_now, "web_search": tool_web_search}
