"""Check the one-port server without starting a database or a network service."""

import os
import runpy
import sys
from pathlib import Path
from unittest.mock import AsyncMock, Mock

import pytest

ENTRY = Path(__file__).parents[1] / "deploy_server.py"
REQUIRED = (
    "RUBBISH_DATABASE_URL",
    "RUBBISH_SECRET_KEY",
    "RUBBISH_FERNET_KEY",
    "RUBBISH_ADMIN_PASSWORD",
    "RUBBISH_ALLOWED_HOSTS",
    "RUBBISH_CORS_ORIGINS",
)


@pytest.fixture
def production(monkeypatch: pytest.MonkeyPatch) -> None:
    # run_path initializes defaults in os.environ, so isolate the whole mapping.
    monkeypatch.setattr(os, "environ", {name: "not-printed" for name in REQUIRED})
    monkeypatch.setenv("RUBBISH_ENVIRONMENT", "production")


@pytest.mark.parametrize("key", REQUIRED)
def test_no_production_fallback(
    key: str, production: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(key, "  ")
    with pytest.raises(SystemExit, match=key) as exc:
        runpy.run_path(str(ENTRY))
    assert "not-printed" not in str(exc.value)


@pytest.mark.parametrize("local", [True, False])
def test_slot_and_container_bindings(
    local: bool, production: None, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture
) -> None:
    if local:
        monkeypatch.setenv("RUBBISH_BIND_HOST", "127.0.0.1")
    monkeypatch.setenv("PORT", "8081")
    runner = Mock()
    monkeypatch.setitem(sys.modules, "uvicorn", runner)
    entry = runpy.run_path(str(ENTRY))
    main = entry["main"]
    main.__globals__["_prepare_sqlite_db"] = AsyncMock()
    main()
    assert runner.run.call_args.kwargs["host"] == ("127.0.0.1" if local else "0.0.0.0")
    assert runner.run.call_args.kwargs["port"] == 8081
    assert "not-printed" not in capsys.readouterr().out
