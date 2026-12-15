#!/usr/bin/env python3
"""Rubbish MCP 自检：确认端点、Token、工具与 prompt 是否齐全；--smoke 会真实调用检索、读稿和引用。

用法：
    python3 doctor.py --token rbk_xxx
    RUBBISH_API_TOKEN=rbk_xxx python3 doctor.py
    python3 doctor.py --token rbk_xxx --base https://rubbish.argjiemi.cn --smoke
    python3 doctor.py --token rbk_xxx --json

退出码：0 全部通过；1 检查未通过；2 参数或网络错误。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any

DEFAULT_BASE = "https://rubbish.argjiemi.cn"
# 工具清单按 Token 作用域过滤，所以不比对固定总数；这四件对任何身份都该在。
CORE_TOOLS = ("get_context", "search_papers", "get_paper", "get_paper_citation")
EXPECTED_PROMPTS = 7
EXPECTED_TEMPLATES = 5
PROTOCOL_VERSION = "2024-11-05"
TIMEOUT = 20


class CheckError(RuntimeError):
    pass


def rpc(base: str, token: str, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = {"jsonrpc": "2.0", "id": 1, "method": method}
    if params is not None:
        payload["params"] = params
    request = urllib.request.Request(
        f"{base}/api/mcp",
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Authorization": f"Bearer {token}",
            "User-Agent": "rubbish-doctor/1.0",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            body = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        if exc.code == 401:
            raise CheckError(
                "401：Token 无效、已撤销或已过期。到「我的 → 设置 → AI 接入」重新创建一枚。"
            ) from exc
        if exc.code == 403:
            raise CheckError(f"403：Token 缺少作用域，或账号角色不够。服务端说：{detail}") from exc
        raise CheckError(f"HTTP {exc.code}：{detail}") from exc
    except urllib.error.URLError as exc:
        raise CheckError(f"连不上 {base}：{exc.reason}") from exc

    try:
        data = json.loads(body)
    except json.JSONDecodeError as exc:
        raise CheckError(f"返回的不是 JSON：{body[:200]}") from exc
    if "error" in data:
        error = data["error"]
        raise CheckError(f"JSON-RPC 错误 {error.get('code')}：{error.get('message')}")
    return data.get("result") or {}


def _tool_payload(call: dict[str, Any]) -> dict[str, Any]:
    """把 tools/call 的 content[0].text 解成对象；错误统一转成可读的 CheckError。"""
    if call.get("isError"):
        text = ""
        content = call.get("content") or []
        if content and isinstance(content[0], dict):
            text = str(content[0].get("text") or "")
        raise CheckError(f"工具返回 isError：{text[:200] or '没有说明'}")
    content = call.get("content") or []
    if not content or not isinstance(content[0], dict):
        raise CheckError("工具没有返回 content")
    text = str(content[0].get("text") or "")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise CheckError(f"工具返回的不是 JSON：{text[:160]}") from exc
    if not isinstance(data, dict):
        raise CheckError("工具返回的 JSON 不是对象")
    return data


def check(base: str, token: str, smoke: bool) -> list[tuple[str, bool, str]]:
    results: list[tuple[str, bool, str]] = []

    init = rpc(
        base,
        token,
        "initialize",
        {
            "protocolVersion": PROTOCOL_VERSION,
            "clientInfo": {"name": "rubbish-doctor", "version": "1.0"},
        },
    )
    server = init.get("serverInfo") or {}
    caps = init.get("capabilities") or {}
    version = server.get("version") or "未知"
    missing = [name for name in ("tools", "prompts", "resources") if name not in caps]
    results.append(
        (
            "握手",
            not missing,
            f"server {version} · 协议 {init.get('protocolVersion') or PROTOCOL_VERSION}"
            + (f" · 缺能力 {', '.join(missing)}" if missing else ""),
        )
    )

    tools = (rpc(base, token, "tools/list").get("tools") or [])
    names = {str(item.get("name") or "") for item in tools if isinstance(item, dict)}
    missing_tools = [name for name in CORE_TOOLS if name not in names]
    results.append(
        (
            "工具",
            not missing_tools,
            f"{len(tools)} 个可用（按作用域过滤）"
            + (f" · 缺核心工具 {', '.join(missing_tools)}" if missing_tools else " · 核心工具齐全"),
        )
    )

    prompts = (rpc(base, token, "prompts/list").get("prompts") or [])
    results.append(
        (
            "工作流",
            len(prompts) >= EXPECTED_PROMPTS,
            f"{len(prompts)} 条" + ("" if len(prompts) >= EXPECTED_PROMPTS else f"，少于预期的 {EXPECTED_PROMPTS}"),
        )
    )

    templates = (rpc(base, token, "resources/templates/list").get("resourceTemplates") or [])
    results.append(
        (
            "资源模板",
            len(templates) >= EXPECTED_TEMPLATES,
            f"{len(templates)} 类" + ("" if len(templates) >= EXPECTED_TEMPLATES else f"，少于预期的 {EXPECTED_TEMPLATES}"),
        )
    )

    rules = rpc(base, token, "resources/read", {"uri": "rubbish://rules/current"})
    contents = rules.get("contents") or []
    results.append(("规则资源", bool(contents), "可读" if contents else "返回为空"))

    if smoke:
        try:
            search = _tool_payload(
                rpc(
                    base,
                    token,
                    "tools/call",
                    {"name": "search_papers", "arguments": {"q": "研究", "page_size": 1}},
                )
            )
            items = search.get("data") or []
            total = int((search.get("meta") or {}).get("total") or 0)
            if not items:
                raise CheckError(f"search_papers 调用成功，但站内没有可检索内容（total={total}）")
            first = items[0]
            paper_id = first.get("id")
            title = str(first.get("title") or "无标题")
            if not isinstance(paper_id, int):
                raise CheckError("search_papers 返回了条目，但没有整数 id")

            paper = _tool_payload(
                rpc(
                    base,
                    token,
                    "tools/call",
                    {"name": "get_paper", "arguments": {"paper_id": paper_id}},
                )
            )
            if str(paper.get("title") or "") != title:
                raise CheckError("get_paper 返回的标题与检索结果不一致")

            # 故意不传 style：验证 schema 声明的 GB/T 7714 默认值真的生效。
            citation = _tool_payload(
                rpc(
                    base,
                    token,
                    "tools/call",
                    {"name": "get_paper_citation", "arguments": {"paper_id": paper_id}},
                )
            )
            if citation.get("style") != "gbt7714" or not citation.get("citation"):
                raise CheckError("get_paper_citation 没有按默认 GB/T 7714 返回引用")

            results.append(
                (
                    "真实调用",
                    True,
                    f"检索 {total} 篇 · 读稿《{title[:28]}》 · 引用 {citation.get('style')}",
                )
            )
        except CheckError as exc:
            results.append(("真实调用", False, str(exc)[:240]))

    return results


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Rubbish MCP 自检")
    parser.add_argument("--base", default=os.environ.get("RUBBISH_BASE_URL", DEFAULT_BASE))
    parser.add_argument("--token", default=os.environ.get("RUBBISH_API_TOKEN", ""))
    parser.add_argument(
        "--smoke",
        action="store_true",
        help="真实调用 search_papers → get_paper → get_paper_citation（默认引用格式）",
    )
    parser.add_argument("--json", action="store_true", help="输出 JSON")
    args = parser.parse_args(argv)

    token = args.token.strip()
    if not token:
        print("缺少 Token：用 --token 传入，或设置 RUBBISH_API_TOKEN。", file=sys.stderr)
        return 2
    if not token.startswith("rbk_"):
        print("Token 应以 rbk_ 开头；确认复制的是明文，而不是前缀。", file=sys.stderr)
        return 2
    base = args.base.rstrip("/")
    if not base.startswith(("http://", "https://")):
        print("--base 必须是 http(s) 地址。", file=sys.stderr)
        return 2

    try:
        results = check(base, token, args.smoke)
    except CheckError as exc:
        if args.json:
            print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        else:
            print(f"✗ {exc}", file=sys.stderr)
        return 2 if "连不上" in str(exc) or "不是 JSON" in str(exc) else 1
    except KeyboardInterrupt:
        return 2

    ok = all(passed for _, passed, _ in results)
    if args.json:
        print(
            json.dumps(
                {
                    "ok": ok,
                    "base": base,
                    "checks": [{"name": n, "ok": p, "detail": d} for n, p, d in results],
                },
                ensure_ascii=False,
            )
        )
    else:
        print(f"Rubbish MCP 自检 · {base}")
        for name, passed, detail in results:
            print(f"  {'✓' if passed else '✗'} {name}：{detail}")
        print("通过。" if ok else "有检查未通过；先按上面的提示处理，再重跑。")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))