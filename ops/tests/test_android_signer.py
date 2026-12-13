"""Exercise both formats of apksigner verify --verbose --print-certs."""

import runpy
import unittest
from pathlib import Path

verify = runpy.run_path(
    str(Path(__file__).resolve().parents[1] / "verify-android-apk.py")
)
digest = verify["signer_digest"]
SHA = "ab" * 32
SINGLE = "Number of signers: 1\n"
CERT = f"certificate SHA-256 digest: {SHA}\n"


class SignerTest(unittest.TestCase):
    def test_old_and_new_build_tools(self):
        for prefix in ("Signer #1", "V2 Signer:", "V3.0 Signer:"):
            with self.subTest(prefix=prefix):
                text = SINGLE + prefix + " " + CERT.replace(SHA, SHA.upper())
                self.assertEqual(
                    digest(text + f"{prefix} public key SHA-256 digest: {SHA}"), SHA
                )

    def test_reject_ambiguous_or_invalid_output(self):
        line = "V3.0 Signer: " + CERT
        for text in (
            "",
            line,
            SINGLE + line + line,
            "Number of signers: 2\n" + line,
            SINGLE + "Source Stamp Signer: " + CERT,
            SINGLE + "Signer #1 public key SHA-256 digest: " + SHA,
            SINGLE + line.replace(SHA, SHA[:-1]),
        ):
            with self.subTest(text=text), self.assertRaises(SystemExit):
                digest(text)


if __name__ == "__main__":
    unittest.main()
