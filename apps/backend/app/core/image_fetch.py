"""受限的远程图片抓取：只允许公网 http(s)、限制体积、拒绝内网地址。

为什么需要：DOCX/PDF 导出会按正文里的图片链接去取字节，而正文是作者提供的
内容。此前 `urllib` 直接 `open(src)`，等于把「作者能写什么 URL，服务器就去
哪里取」——内网面板、云元数据（169.254.169.254）、本机其他端口都能被打。

约束（都fail-closed，任何一项不满足就返回 None，导出继续、只是这张图不放）：

- 只接受 http/https；
- 主机名解析出的**每一个** IP 都必须是公网地址（拒绝回环/私网/链路本地/
  保留段），这样连 DNS 指向内网的情况也挡住；
- 自带代理环境变量会被绕过（不走 HTTP_PROXY，避免代理再解释一次目标）；
- 最多读 ``max_bytes``；超时 5 秒；
- 取回的字节必须是 PNG/JPEG/GIF/WebP 之一（按文件头判断，不信 Content-Type）。
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from app.core.images import sniff_image_mime

MAX_IMAGE_BYTES = 8 * 1024 * 1024
TIMEOUT_SECONDS = 5.0


def _is_public_ip(raw: str) -> bool:
    try:
        addr = ipaddress.ip_address(raw)
    except ValueError:
        return False
    # is_global 只对真正可全球路由的地址为真：私网、回环、链路本地、CGNAT、
    # 保留段、组播、未指定地址全被排除（比逐个 is_xxx 更严，也更少漏）。
    return addr.is_global


def host_is_public(host: str, *, port: int | None = None) -> bool:
    """主机名解析后是否全部指向公网地址。解析失败视为不安全。"""
    try:
        infos = socket.getaddrinfo(host, port or 443, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError, OSError):
        return False
    addresses = {str(info[4][0]) for info in infos if info[4]}
    if not addresses:
        return False
    return all(_is_public_ip(addr.split("%")[0]) for addr in addresses)


class _NoRedirectHandler(HTTPRedirectHandler):
    """不跟随重定向。

    公网 URL 302 到 ``http://169.254.169.254/`` 就能绕过开头的 host 校验——
    只校验一次入口地址是不够的。导出里丢一张会跳转的图远好过开一个盲 SSRF。
    """

    def redirect_request(
        self, req: Request, fp: object, code: int, msg: str, headers: object, newurl: str
    ) -> None:
        return None


def fetch_remote_image(url: str, *, max_bytes: int = MAX_IMAGE_BYTES) -> bytes | None:
    """按上述约束取一张图；任何不合规或失败都返回 None。"""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    if not host_is_public(parts.hostname, port=parts.port):
        return None

    req = Request(url, headers={"User-Agent": "rubbish-export/1.0"})
    opener = build_opener(ProxyHandler({}), _NoRedirectHandler())
    try:
        with opener.open(req, timeout=TIMEOUT_SECONDS) as resp:
            chunks: list[bytes] = []
            total = 0
            while True:
                chunk = resp.read(64 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    return None
                chunks.append(chunk)
        data = b"".join(chunks)
    except Exception:
        return None
    return data if sniff_image_mime(data) else None


__all__ = [
    "MAX_IMAGE_BYTES",
    "TIMEOUT_SECONDS",
    "fetch_remote_image",
    "host_is_public",
    "sniff_image_mime",
]
