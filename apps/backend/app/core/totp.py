"""TOTP (RFC 6238) helpers for the M2 hardening milestone.

HOTP/TOTP 计算与 otpauth URI 交给成熟库 ``pyotp``，不再自己实现
RFC 4226 的动态截断和 base32 补位。项目测试也用 ``pyotp`` 生成验证码，
生产与测试因此共享同一条算法实现。

仍保留的两点自有约束：

- 密钥生成继续用 ``secrets.token_bytes``：``pyotp.random_base32``
  使用 ``random.choice``（Mersenne Twister），不适合作为认证密钥源；
  这里坚持 20 字节 CSPRNG 输出、32 位无填充 base32（RFC 4226 160 bit）。
- 重放保护仍由调用方记录 ``last_counter``；``verify_totp`` 返回本次
  命中的窗口计数器，只接受当前窗口和 T-1（覆盖 30 秒时钟偏差），
  不接受 T+1。

Encryption-at-rest: the cleartext secret is encrypted with Fernet
before being persisted to ``User.totp_secret_encrypted``. The
encryption/decryption boundary lives here, not in the route, so
every code path that touches the secret is funneled through one
place.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
import time
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal

import pyotp
from cryptography.fernet import Fernet, InvalidToken

from app.core.key_rotation import decode_jwt, encode_jwt

# RFC 4226 section 4: 160-bit secret, 6-digit code, SHA-1 HMAC.
_TOTP_DIGITS: Final = 6
_TOTP_PERIOD: Final = 30
_TOTP_WINDOW: Final = 1  # accept T-1 in addition to T for clock skew
_TOTP_SECRET_BYTES: Final = 20
_BACKUP_CODE_COUNT: Final = 10
_BACKUP_CODE_LENGTH: Final = 10  # 10 chars, base32 alphabet


def generate_secret() -> str:
    """Return a 20-byte base32 secret (no padding) for a new user."""
    raw = secrets.token_bytes(_TOTP_SECRET_BYTES)
    return base64.b32encode(raw).decode("ascii").rstrip("=")


def _totp(secret_b32: str) -> pyotp.TOTP:
    """构建与本站参数一致的 ``pyotp.TOTP``（SHA-1 / 6 位 / 30 秒）。"""
    return pyotp.TOTP(
        secret_b32,
        digits=_TOTP_DIGITS,
        interval=_TOTP_PERIOD,
        digest=hashlib.sha1,
    )


def _hotp(secret_b32: str, counter: int) -> str:
    """Compute HOTP via pyotp; kept as a thin helper for tests and callers."""
    return pyotp.hotp.HOTP(
        secret_b32,
        digits=_TOTP_DIGITS,
        digest=hashlib.sha1,
    ).at(counter)


def verify_totp(secret_b32: str, code: str, last_counter: int = -1) -> int | None:
    """Verify a 6-digit TOTP code against a secret.

    Returns the counter value that successfully verified (for replay
    protection) or ``None`` if the code is invalid. ``last_counter``
    is the highest counter we have already accepted for this user;
    any counter <= ``last_counter`` is rejected.
    """
    if not code or len(code) != _TOTP_DIGITS or not code.isdigit():
        return None
    current = int(time.time()) // _TOTP_PERIOD
    totp = _totp(secret_b32)
    for delta in range(_TOTP_WINDOW + 1):
        candidate = current - delta
        if candidate <= last_counter:
            continue
        if totp.verify(code, for_time=candidate * _TOTP_PERIOD):
            return candidate
    return None


# --- Backup codes ----------------------------------------------------------

_BACKUP_ALPHABET: Final = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # Crockford-ish


def generate_backup_codes() -> list[str]:
    """Return ``_BACKUP_CODE_COUNT`` single-use backup codes.

    Uses a 31-char unambiguous alphabet so users transcribe them
    reliably. Each code is shown to the user ONCE at enrollment /
    regeneration and is never stored in cleartext on the server.
    """
    codes: list[str] = []
    for _ in range(_BACKUP_CODE_COUNT):
        n = secrets.randbelow(len(_BACKUP_ALPHABET) ** _BACKUP_CODE_LENGTH)
        chars: list[str] = []
        for _ in range(_BACKUP_CODE_LENGTH):
            n, r = divmod(n, len(_BACKUP_ALPHABET))
            chars.append(_BACKUP_ALPHABET[r])
        # Group as XXXXX-XXXXX so users don't misread it.
        code = "".join(chars)
        codes.append(f"{code[:5]}-{code[5:]}")
    return codes


def hash_backup_code(code: str) -> str:
    """SHA-256 the normalized backup code.

    Backup codes have low entropy (~52 bits for 10 chars from a 31-char
    alphabet) and are one-shot, so SHA-256 with a constant prefix is
    fine. We do NOT use bcrypt here because (a) it would slow every
    verify noticeably, and (b) the threat model for a backup code is
    DB exfiltration, not online guessing.
    """
    normalized = code.replace("-", "").strip().upper()
    return hashlib.sha256(b"rubbish:backup:" + normalized.encode("ascii")).hexdigest()


def normalize_backup_code(code: str) -> str:
    """Normalize a user-entered backup code for hashing/lookup."""
    return code.replace("-", "").strip().upper()


# --- Fernet at-rest encryption --------------------------------------------


def _fernet() -> Fernet:
    """Build a Fernet instance from the active settings.

    Reads settings through ``get_settings()`` (not the module-level
    ``settings`` singleton) so a hot key rotation — ``key_rotation.reload_settings``
    clearing the LRU cache — reaches every subsequent encryption/decryption.
    """
    from app.core.config import get_settings

    return Fernet(get_settings().fernet_key.encode("utf-8"))


def encrypt_secret(secret_b32: str) -> str:
    """Encrypt a TOTP secret for at-rest storage."""
    return _fernet().encrypt(secret_b32.encode("ascii")).decode("ascii")


def decrypt_secret(token: str) -> str:
    """Decrypt a TOTP secret read from storage.

    Raises ``ValueError`` if the token is undecryptable (e.g. the key
    was rotated and the row was encrypted with the previous key). The
    caller should treat this as a recoverable per-user error, not a
    500 - it just means this particular user needs to re-enroll 2FA.
    """
    try:
        return _fernet().decrypt(token.encode("ascii")).decode("ascii")
    except InvalidToken as exc:
        raise ValueError("TOTP secret cannot be decrypted with the current key") from exc


def otpauth_uri(secret_b32: str, account: str, issuer: str) -> str:
    """Build an otpauth:// URI via pyotp for QR code display."""
    return _totp(secret_b32).provisioning_uri(name=account, issuer_name=issuer)


# --- Two-factor pending token (login step 2) --------------------------------
#
# When a 2FA-enabled account passes the password check at /auth/login, the
# server issues a short-lived, type-tagged "2fa_pending" JWT instead of real
# credentials. The client redeems it plus a TOTP (or recovery) code at
# /auth/login/2fa. The pending token carries ``token_version`` so a password
# change / logout-everywhere invalidates it like any other token.
#
# These were relocated from the now-deleted ``app.core.twofactor`` module.
# They are signed and verified through ``key_rotation`` (kid header +
# previous-key fallback), so a hot key rotation landing between the
# password step and the code step does not break the half-finished
# login: a token minted under the old key still verifies until it
# expires.


TWO_FACTOR_PENDING_TOKEN_TYPE: Literal["2fa_pending"] = "2fa_pending"
PENDING_TOKEN_TTL_MINUTES = 5


def create_two_factor_pending_token(user_id: int, token_version: int) -> str:
    """Mint a short-lived 2FA-pending token for ``user_id``."""
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "token_version": token_version,
        "type": TWO_FACTOR_PENDING_TOKEN_TYPE,
        "exp": datetime.now(UTC) + timedelta(minutes=PENDING_TOKEN_TTL_MINUTES),
        "jti": secrets.token_urlsafe(16),
    }
    return encode_jwt(payload)


def decode_two_factor_pending_token(token: str) -> dict[str, Any] | None:
    """Decode + type-check a pending token; ``None`` on any failure.

    ``decode_jwt`` rejects a signature it cannot verify on ANY active
    key, and refuses to fall through to older keys when the ``type``
    claim is wrong — so a real access/refresh token presented here is
    rejected exactly like before, while rotation tolerance is gained
    for free.
    """
    return decode_jwt(token, expected_type=TWO_FACTOR_PENDING_TOKEN_TYPE)


__all__ = [
    "create_two_factor_pending_token",
    "decode_two_factor_pending_token",
    "decrypt_secret",
    "encrypt_secret",
    "generate_backup_codes",
    "generate_secret",
    "hash_backup_code",
    "normalize_backup_code",
    "otpauth_uri",
    "verify_totp",
]
