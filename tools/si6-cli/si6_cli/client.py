"""HTTP transport and machine-readable failures. No third-party dependencies."""

import hashlib
import http.client
import json
import mimetypes
import os
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from . import __version__


class Failure(Exception):
    def __init__(self, code, detail, exit_code=2, status=None):
        super().__init__(code)
        self.value = {"code": code, "detail": detail}
        if status is not None:
            self.value["status"] = status
        self.exit_code = exit_code


class NoRedirect(HTTPRedirectHandler):
    # A personal token is issued for exactly one origin.
    def redirect_request(self, *args):
        return None


def json_bytes(value):
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    ).encode()


def request_key(action, fields, original=None):
    payload = {"action": action, "fields": fields}
    if original:
        name, data = original
        payload.update(filename=name, sha256=hashlib.sha256(data).hexdigest())
    return "cli1-" + hashlib.sha256(json_bytes(payload)).hexdigest()


def multipart(fields, original):
    boundary = uuid.uuid4().hex
    parts = []
    for name, value in fields.items():
        parts += [
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode(),
            str(value).encode(),
            b"\r\n",
        ]
    name, data = original
    if (
        '"' in name
        or "\\" in name
        or any(ord(ch) < 32 or ord(ch) == 127 for ch in name)
    ):
        raise Failure(
            "invalid_filename",
            "Use a filename without quotes, backslashes or control characters.",
        )
    mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
    parts += [
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {mime}\r\n\r\n'.encode(),
        data,
        f"\r\n--{boundary}--\r\n".encode(),
    ]
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def rejected(status, detail):
    code = detail.get("code") if isinstance(detail, dict) else None
    return Failure(
        code or "request_rejected", detail, 3 if status in (401, 403) else 4, status
    )


class Client:
    def __init__(self):
        raw = os.environ.get("RUBBISH_BASE_URL", "https://rubbish.argjiemi.cn").rstrip(
            "/"
        )
        base = urlsplit(raw)
        local = (
            base.hostname in ("localhost", "127.0.0.1", "::1") and base.scheme == "http"
        )
        if (
            (base.scheme != "https" and not local)
            or not base.hostname
            or base.username is not None
            or base.password is not None
            or base.path
            or base.query
            or base.fragment
        ):
            raise Failure(
                "invalid_base_url",
                "Use an HTTPS origin, or HTTP on localhost for development.",
            )
        self.base = raw + "/api/ai"
        token = os.environ.get("RUBBISH_API_TOKEN", "").strip()
        if (
            not token.startswith("rbk_")
            or not token.isascii()
            or any(ord(c) <= 32 or ord(c) == 127 for c in token)
        ):
            raise Failure(
                "token_required",
                "Set RUBBISH_API_TOKEN to a personal token from Settings → AI access.",
                3,
            )
        self.headers = {
            "Authorization": "Bearer " + token,
            "Accept": "application/json",
            "User-Agent": "SI6-CLI/" + __version__,
        }
        self.http = build_opener(NoRedirect())

    def request(self, method, path, payload=None, *, file=None, key=None):
        headers = self.headers.copy()
        body = None
        if file is not None:
            body, headers["Content-Type"] = multipart(payload, file)
        elif payload is not None:
            body = json_bytes(payload)
            headers["Content-Type"] = "application/json"
        if key is not None:
            headers["Idempotency-Key"] = key
        req = Request(self.base + path, method=method, data=body, headers=headers)
        try:
            with self.http.open(req, timeout=120) as res:
                if res.status == 204:
                    return None
                return json.load(res)
        except HTTPError as exc:
            with exc:
                raw = exc.read(65536)
            try:
                error = json.loads(raw)
                detail = (
                    error.get("detail", error) if isinstance(error, dict) else error
                )
            except (UnicodeError, ValueError):
                detail = "HTTP " + str(exc.code)
            raise rejected(exc.code, detail) from None
        except (URLError, OSError, http.client.HTTPException):
            raise Failure(
                "connection_error",
                "No complete response. Check connectivity and the state of your request.",
                5,
            ) from None
        except (ValueError, UnicodeError):
            raise Failure(
                "invalid_response", "The server did not return JSON.", 5
            ) from None

    def tool(self, name, arguments):
        response = self.request(
            "POST", "/tools/call", {"name": name, "arguments": arguments}
        )
        try:
            value = json.loads(response["content"][0]["text"])
            failed = response["isError"]
            if not isinstance(failed, bool):
                raise ValueError()
        except (KeyError, TypeError, IndexError, ValueError):
            raise Failure("invalid_response", "Unexpected tool response.", 5) from None
        if failed:
            status = value.get(
                "status",
                403
                if value.get("error") in ("missing_scope", "role_required")
                else 400,
            )
            detail = value.get("error")
            if isinstance(detail, str) and detail in ("missing_scope", "role_required"):
                detail = {**value, "code": detail}
            raise rejected(status, detail if detail is not None else value)
        return value
