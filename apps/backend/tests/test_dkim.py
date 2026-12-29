"""DKIM 自签的对抗测试。

验证器是**在测试里独立实现的**（不复用 ``app.core.dkim`` 的规范化函数），
否则「签名和验签用同一个有 bug 的实现」会一起通过，测不出问题。
"""

from __future__ import annotations

import base64
import hashlib
import re
from email.message import EmailMessage

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from app.core import dkim
from app.core import email as email_module
from app.core.config import settings

WSP = re.compile(rb"[ \t]+")


def _write_key(tmp_path, name: str = "dkim.pem") -> tuple[str, object]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    path = tmp_path / name
    path.write_bytes(
        key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
    )
    return str(path), key.public_key()


def _sample_message() -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = "Rubbish <info@rubbishasci.cn>"
    msg["To"] = "reader@example.org"
    msg["Subject"] = "你的稿件已进入外审 · 第 3 期"
    msg.set_content("正文第一行\n第二行\n")
    msg.add_alternative("<p>正文</p>", subtype="html")
    return msg


# ---- 独立验签器 ---------------------------------------------------------


def _split(raw: bytes) -> tuple[bytes, bytes]:
    head, _, body = raw.partition(b"\r\n\r\n")
    return head, body


def _plain_headers(head: bytes) -> list[tuple[str, bytes]]:
    out: list[tuple[str, bytes]] = []
    for line in head.split(b"\r\n"):
        if line[:1] in (b" ", b"\t") and out:
            out[-1] = (out[-1][0], out[-1][1] + b"\r\n" + line)
        elif line:
            name, _, value = line.partition(b":")
            out.append((name.decode("ascii").strip().lower(), value.strip(b" \t")))
    return out


def _canon(name: str, value: bytes) -> bytes:
    value = WSP.sub(b" ", value.replace(b"\r\n", b"")).strip(b" \t")
    return name.lower().encode("ascii") + b":" + value + b"\r\n"


def _verify(raw: bytes, public_key) -> dict[str, str]:
    """抛出异常即视为签名无效；成功返回解析出的签名标签。"""
    head, body = _split(raw)
    headers = _plain_headers(head)
    dkim_values = [v for n, v in headers if n == "dkim-signature"]
    assert dkim_values, "message carries no DKIM-Signature header"
    value = dkim_values[0]

    tags: dict[str, str] = {}
    for part in value.decode("ascii").split(";"):
        part = part.strip()
        if not part:
            continue
        key, _, val = part.partition("=")
        tags[key.strip()] = val.strip()

    assert tags["v"] == "1"
    assert tags["a"] == "rsa-sha256"
    assert tags["c"] == "relaxed/relaxed"

    # 1) 正文哈希
    lines = [WSP.sub(b" ", ln).rstrip(b" \t") for ln in body.split(b"\r\n")]
    while lines and not lines[-1]:
        lines.pop()
    canon_body = b"\r\n".join(lines) + (b"\r\n" if lines else b"")
    assert tags["bh"] == base64.b64encode(hashlib.sha256(canon_body).digest()).decode("ascii")

    # 2) RFC 6376 §3.7：先按 h= 顺序签普通头，DKIM-Signature 头（b= 置空）
    #    排最后且不带结尾 CRLF。旧手写实现把 DKIM-Signature 放最前，只有
    #    自己的验证器能通过；dkimpy 与真实收件方一样按 RFC 顺序签。
    signing = b""
    for name in (part.strip() for part in tags["h"].split(":")):
        index = next((v for n, v in headers if n == name), None)
        assert index is not None, f"h= lists {name} but message has no such header"
        signing += _canon(name, index)
    without_sig = re.sub(r"b=[^;]*$", "b=", value.decode("ascii"))
    signing += _canon("dkim-signature", without_sig.encode("ascii")).rstrip()
    signature = base64.b64decode(re.sub(r"[ \t\r\n]", "", tags["b"]))
    public_key.verify(signature, signing, padding.PKCS1v15(), hashes.SHA256())
    return tags


# ---- 用例 --------------------------------------------------------------


def test_signature_verifies_with_independent_checker(tmp_path):
    path, public_key = _write_key(tmp_path)
    raw = _sample_message().as_bytes(policy=email_module.email.policy.SMTP)
    signed = dkim.sign_message(
        raw, domain="rubbishasci.cn", selector="app1", private_key_path=path
    )
    tags = _verify(signed, public_key)
    assert tags["d"] == "rubbishasci.cn"
    assert tags["s"] == "app1"
    assert tags["t"].isdigit()
    assert tags["h"].strip().startswith("from")
    # 签名只在最前面加了一行，其余字节原样
    assert signed.endswith(raw)
    assert signed.count(b"DKIM-Signature:") == 1
    assert signed[: signed.index(b"\r\n") + 2].startswith(b"DKIM-Signature: ")


def test_body_tamper_breaks_verification(tmp_path):
    path, public_key = _write_key(tmp_path)
    raw = _sample_message().as_bytes(policy=email_module.email.policy.SMTP)
    signed = dkim.sign_message(raw, domain="rubbishasci.cn", selector="app1", private_key_path=path)
    tampered = signed.replace(
        b"\xe6\xad\xa3\xe6\x96\x87", b"\xe6\x94\xb9\xe6\x96\x87", 1
    )  # 正文→改文
    assert tampered != signed
    with pytest.raises(Exception):
        _verify(tampered, public_key)


def test_signing_off_by_default_leaves_bytes_untouched():
    raw = _sample_message().as_bytes(policy=email_module.email.policy.SMTP)
    assert _verify_off() is True
    assert email_module._sign_dkim(raw, "info@rubbishasci.cn") == raw


def _verify_off() -> bool:
    return settings.email_dkim_enabled is False


def test_bad_key_path_degrades_to_unsigned(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "email_dkim_enabled", True)
    monkeypatch.setattr(settings, "email_dkim_selector", "app1")
    monkeypatch.setattr(settings, "email_dkim_private_key_path", str(tmp_path / "missing.pem"))
    raw = _sample_message().as_bytes(policy=email_module.email.policy.SMTP)
    assert email_module._sign_dkim(raw, "info@rubbishasci.cn") == raw


def test_send_serialized_puts_signed_bytes_on_the_wire(tmp_path, monkeypatch):
    path, public_key = _write_key(tmp_path)
    monkeypatch.setattr(settings, "email_dkim_enabled", True)
    monkeypatch.setattr(settings, "email_dkim_selector", "app1")
    monkeypatch.setattr(settings, "email_dkim_private_key_path", path)

    captured: dict[str, object] = {}

    class FakeClient:
        def sendmail(self, from_addr, recipients, payload):
            captured["from"] = from_addr
            captured["rcpt"] = list(recipients)
            captured["payload"] = payload
            return {}

    email_module._send_serialized(FakeClient(), "info@rubbishasci.cn", _sample_message())

    payload = captured["payload"]
    assert isinstance(payload, bytes)
    assert captured["from"] == "info@rubbishasci.cn"
    assert captured["rcpt"] == ["reader@example.org"]
    tags = _verify(payload, public_key)
    assert tags["d"] == "rubbishasci.cn"
    assert b"To: reader@example.org" in payload


def test_signable_headers_only_lists_present_ones():
    raw = b"From: a@b.cn\r\nSubject: hi\r\n\r\nbody\r\n"
    assert dkim.signable_headers(raw) == ["from", "subject"]
