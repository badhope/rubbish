"""No system writes. Exercise the real logrotate parser if installed."""

import runpy
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

tools = runpy.run_path(str(Path(__file__).resolve().parents[1] / "install-logrotate.py"))
configure = tools["configure"]
JOBS = tools["JOBS"]
LEGACY = """/var/log/rubbish-alerts.log /var/log/rubbish-daily.log
/var/log/rubbish-health.log /var/log/rubbish-offsite.log /var/log/rubbish-venv-prune.log {
    su root root
    weekly
    rotate 8
    missingok
    notifempty
    compress
    delaycompress
}
"""


class Rules(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        config = self.root / "logrotate.d"
        config.mkdir()
        self.main = self.root / "logrotate.conf"
        self.main.write_text(f"include {config}\n")
        self.target = config / "rubbish"
        self.other = config / "rubbish-ops"
        self.old = tools["stanza"]([f"/var/log/rubbish-{job}.log" for job in JOBS], "root")
        self.target.write_text(self.old)
        self.other.write_text(LEGACY)

    def test_preview_then_repeat(self):
        with patch.dict(configure.__globals__, validate=lambda *args: None):
            configure(self.root, "root")
            self.assertEqual(self.target.read_text(), self.old)
            configure(self.root, "root", apply=True)
            before = self.target.read_text()
            self.assertEqual(before.count(".log"), len(JOBS) - 2)
            self.assertNotIn("rubbish-health.log", before)
            self.assertNotIn("rubbish-offsite.log", before)
            configure(self.root, "root", apply=True)
            self.assertEqual(self.target.read_text(), before)
            self.assertEqual(self.other.read_text(), LEGACY)
            self.other.unlink()
            configure(self.root, "root", apply=True)
            self.assertTrue(self.target.read_text().endswith(self.old))

    def test_leave_custom_rules_intact(self):
        for content in ("# custom\n/var/log/rubbish-*.log {\n}\n", "include /tmp/elsewhere\n"):
            self.other.write_text(content)
            with self.assertRaises(ValueError):
                configure(self.root, "root", apply=True)
            self.assertEqual(self.other.read_text(), content)
            self.assertEqual(self.target.read_text(), self.old)
        self.other.unlink()
        self.target.write_text(self.old + "# custom\n")
        with self.assertRaises(ValueError):
            configure(self.root, "root", apply=True)

    def test_rollback_if_global_validation_fails(self):
        def check(*paths):
            if paths == (self.main,):
                self.assertTrue(self.target.exists())
                self.assertNotEqual(self.target.read_text(), self.old)
                raise ValueError("other site has a conflict")

        with patch.dict(configure.__globals__, validate=check):
            with self.assertRaisesRegex(ValueError, "other site"):
                configure(self.root, "root", apply=True)
            self.assertEqual(self.target.read_text(), self.old)
            self.target.unlink()
            with self.assertRaisesRegex(ValueError, "other site"):
                configure(self.root, "root", apply=True)
            self.assertFalse(self.target.exists())

    @unittest.skipUnless(shutil.which("logrotate"), "Linux logrotate unavailable")
    def test_real_parser(self):
        # Run unprivileged. Skip requesting uid 0 in the test-only fixture.
        test_config = LEGACY.replace("    su root root\n", "")
        self.other.write_text(test_config)
        with self.assertRaisesRegex(ValueError, "duplicate log"):
            tools["validate"](self.main)
        configure(self.root, "root", apply=True)
        tools["validate"](self.main)
        self.assertEqual(self.other.read_text(), test_config)
        self.assertNotIn("rubbish-health.log", self.target.read_text())
        self.assertIn("rubbish-refresh.log", self.target.read_text())


if __name__ == "__main__":
    unittest.main()
