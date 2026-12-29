"""Contact masking shared by readers, excerpts and document exports."""

from __future__ import annotations

import re
from collections.abc import Callable

# Start only at the beginning of a candidate, not again at every character
# of a long word. Dots may separate multiple domain labels.
_EMAIL = re.compile(r"(?<![\w.+%-])[\w.+%-]+@[\w-]+(?:\.[\w-]+)+")
_PHONE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
_IMAGE = re.compile(r"\]\(data:image/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+\)")


def outside_image_payloads(text: str, transform: Callable[[str], str]) -> str:
    """Keep encoded bytes intact. Captions and alt text still need masking."""
    if "](data:image/" not in text:
        return transform(text)
    out: list[str] = []
    start = 0
    for image in _IMAGE.finditer(text):
        out.append(transform(text[start : image.start()]))
        out.append(image.group())
        start = image.end()
    out.append(transform(text[start:]))
    return "".join(out)


def mask_contacts(text: str) -> str:
    def mask(part: str) -> str:
        if "@" in part:
            part = _EMAIL.sub("[邮箱已隐藏]", part)
        if "1" in part:
            part = _PHONE.sub("[手机号已隐藏]", part)
        return part

    return outside_image_payloads(text, mask)
