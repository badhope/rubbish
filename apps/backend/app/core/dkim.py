"""DKIM signing (relaxed/relaxed, RSA-SHA256) for outbound mail.

RFC 6376 header/body canonicalisation and RSA signing are delegated to
``dkimpy``. This wrapper only keeps our site policy:

- sign the stable headers present in the message (``from`` always included);
- relaxed/relaxed canonicalisation with RSA-SHA256 and no ``l=`` body limit;
- cache the PEM bytes by path + mtime so a rotated key is picked up without
  restarting the process.

Why sign at all: 腾讯企业邮 relays mail for our domain, but forwarded copies
lose alignment for DMARC at ``p=quarantine`` unless we sign with a key we
control.
"""

from __future__ import annotations

from collections.abc import Iterable
from functools import lru_cache
from pathlib import Path

import dkim

_SIGNED_HEADERS = (
    "from",
    "to",
    "subject",
    "date",
    "message-id",
    "mime-version",
    "content-type",
    "content-transfer-encoding",
)


def _present_headers(raw: bytes) -> list[str]:
    """Return configured header names that actually occur in ``raw`` (in order)."""
    head = raw.partition(b"\r\n\r\n")[0]
    present: set[bytes] = set()
    for line in head.split(b"\r\n"):
        if not line or line[:1] in (b" ", b"\t"):
            continue
        name, separator, _ = line.partition(b":")
        if separator:
            present.add(name.strip().lower())
    return [name for name in _SIGNED_HEADERS if name.encode("ascii") in present]


@lru_cache(maxsize=8)
def _load_pem(path: str, mtime_ns: int) -> bytes:
    """Read (and cache) the PEM key; ``mtime_ns`` busts the cache on rotation."""
    del mtime_ns  # only part of the cache key
    return Path(path).read_bytes()


def sign_message(
    raw: bytes,
    *,
    domain: str,
    selector: str,
    private_key_path: str,
) -> bytes:
    """Return ``raw`` with a ``DKIM-Signature`` header prepended.

    ``raw`` must already use CRLF line endings (``email.policy.SMTP`` serialises
    that way); the returned bytes are what should go on the wire, because the
    body hash covers these exact bytes.
    """
    if not domain or not selector or not private_key_path:
        raise ValueError("dkim: domain, selector and key path are all required")
    signed_headers = _present_headers(raw)
    if not signed_headers:
        raise ValueError("dkim: message has none of the signable headers")
    try:
        stat = Path(private_key_path).stat()
        pem = _load_pem(private_key_path, stat.st_mtime_ns)
        header = bytes(
            dkim.sign(
                raw,
                selector=selector.encode("ascii"),
                domain=domain.encode("ascii"),
                privkey=pem,
                canonicalize=(b"relaxed", b"relaxed"),
                signature_algorithm=b"rsa-sha256",
                include_headers=signed_headers,
                length=False,
            )
        )
    except Exception as exc:  # dkimpy raises its own DKIMException hierarchy
        raise ValueError(f"dkim: signing failed: {exc}") from exc
    return header + raw


def signable_headers(raw: bytes) -> Iterable[str]:
    """Header names this module would sign for a given message (for tests/debug)."""
    return _present_headers(raw)
