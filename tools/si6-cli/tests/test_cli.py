import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from build import build
from si6_cli.client import Client, Failure, NoRedirect, request_key


class DistributionTest(unittest.TestCase):
    def test_zipapp_is_reproducible_and_runs_without_installed_packages(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            first = build(out).read_bytes()
            pkg = build(out)
            self.assertEqual(first, pkg.read_bytes())

            def invoke(*args):
                return subprocess.run(
                    [sys.executable, "-IS", str(pkg), *args],
                    capture_output=True,
                    env={**os.environ, "RUBBISH_API_TOKEN": ""},
                    cwd=tmp,
                )

            self.assertIn(b"0.1.0", invoke("--version").stdout)
            for kind in ("research", "absurd", "free", "book", "dataset"):
                self.assertEqual(
                    json.loads(invoke("template", kind).stdout)["kind"], kind
                )
            self.assertEqual(invoke("whoami").returncode, 3)
            missing = invoke("submit", "paper.json")
            self.assertEqual(missing.returncode, 2)
            self.assertEqual(json.loads(missing.stderr)["error"]["code"], "usage")

    def test_request_keys_bind_action_fields_and_the_exact_file(self):
        a, b = {"title": "云", "kind": "free"}, {"kind": "free", "title": "云"}
        self.assertEqual(request_key("submission", a), request_key("submission", b))
        self.assertNotEqual(request_key("submission", a), request_key("forum", a))
        self.assertNotEqual(
            request_key("submission", a, ("a.pdf", b"1")),
            request_key("submission", a, ("a.pdf", b"2")),
        )

    def test_token_transport(self):
        with patch.dict(
            os.environ,
            {"RUBBISH_BASE_URL": "http://example.com", "RUBBISH_API_TOKEN": "rbk_test"},
        ):
            with self.assertRaises(Failure):
                Client()
        self.assertIsNone(
            NoRedirect().redirect_request(
                None, None, 302, "", {}, "https://example.com"
            )
        )
