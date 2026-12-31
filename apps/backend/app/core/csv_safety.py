"""CSV export helpers: neutralise spreadsheet formula injection.

Spreadsheet apps evaluate cells beginning with ``=``, ``+``, ``-`` or
``@`` (and tolerate leading whitespace / full-width variants in some
locales).  Any user-controlled text written to a CSV must go through
:func:`csv_safe_cell` so it is treated as plain text on open.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

# ASCII formula markers plus full-width lookalikes used in CJK input.
_FORMULA_PREFIXES = frozenset("=+-@＝＋－＠")
_LEADING_WHITESPACE = " \t\r\n"


def csv_safe_cell(value: Any) -> Any:
    """Prefix risky strings with a single quote without touching numbers."""
    if not isinstance(value, str) or not value:
        return value
    if value[0] in ("\t", "\r", "\n"):
        return "'" + value
    lead = value.lstrip(_LEADING_WHITESPACE)
    if lead and lead[0] in _FORMULA_PREFIXES:
        return "'" + value
    return value


def csv_safe_row(values: Sequence[Any]) -> list[Any]:
    return [csv_safe_cell(value) for value in values]


def write_csv_row(writer: Any, values: Sequence[Any]) -> None:
    """Write one row through :func:`csv_safe_cell`.

    ``writer`` is a ``csv.writer`` in production; typed as ``Any`` so the
    helper also works with thin wrappers used in tests.
    """
    writer.writerow(csv_safe_row(values))
