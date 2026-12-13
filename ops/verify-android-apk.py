"""Validate Android release files against the certificate trusted by this site."""

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "cn.argjiemi.rubbish"
LINKS = ROOT / "apps/frontend/public/.well-known/assetlinks.json"


def build_tool(command: str) -> str:
    name = command
    if os.name == "nt":
        name += ".bat" if command == "apksigner" else ".exe"
    for home in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        if not os.environ.get(home):
            continue
        versions = Path(os.environ[home]) / "build-tools"
        stable = [
            v for v in versions.glob("*") if re.fullmatch(r"\d+\.\d+\.\d+", v.name)
        ]
        for version in sorted(
            stable, key=lambda v: tuple(map(int, v.name.split("."))), reverse=True
        ):
            if (version / name).is_file():
                return str(version / name)
    tool = shutil.which(name)
    if tool:
        return tool
    raise SystemExit(
        f"Missing {command}. Set ANDROID_HOME to the Android SDK with Build Tools."
    )


def signer_digest(output: str) -> str:
    """Read one APK signer, excluding source stamps and public key digests."""
    # Build Tools 35 prints "Signer #1", 37 uses "V2 Signer:" or "V3.0 Signer:".
    counts = re.findall(r"^Number of signers: (\d+)\s*$", output, re.M)
    digests = re.findall(
        r"^(?:Signer #1|V[123](?:\.\d+)? Signer:) certificate SHA-256 digest: "
        r"([a-fA-F0-9]{64})\s*$",
        output,
        re.M,
    )
    if counts != ["1"] or len(digests) != 1:
        raise SystemExit("Expected exactly one verified Android signer certificate")
    return digests[0].lower()


def verify(apk: Path) -> None:
    name = re.fullmatch(r"Rubbish-Android-(\d+\.\d+\.\d+)\.apk", apk.name)
    if not name or not apk.is_file() or apk.is_symlink():
        raise SystemExit(f"Unexpected Android release file: {apk}")
    version = name[1]
    if tuple(map(int, version.split("."))) < (0, 3, 1):
        raise SystemExit(f"{apk.name}: versions before 0.3.1 have been retired")

    trusted = {
        fingerprint.replace(":", "").lower()
        for link in json.loads(LINKS.read_text(encoding="utf-8"))
        if link["target"].get("package_name") == PACKAGE
        for fingerprint in link["target"]["sha256_cert_fingerprints"]
    }
    certs = subprocess.check_output(
        [build_tool("apksigner"), "verify", "--verbose", "--print-certs", str(apk)],
        encoding="utf-8",
    )
    signer = signer_digest(certs)
    if signer not in trusted:
        raise SystemExit(
            f"{apk.name}: APK signer does not match the official Android certificate"
        )

    info = subprocess.check_output(
        [build_tool("aapt"), "dump", "badging", str(apk)],
        encoding="utf-8",
        errors="replace",
    )
    package = re.search(
        r"^package: name='([^']+)' .*?versionName='([^']+)'", info, re.M
    )
    if not package or (package[1], package[2]) != (PACKAGE, version):
        raise SystemExit(f"{apk.name}: Android package name or version mismatch")
    print(f"Verified {PACKAGE} {version} with certificate {signer}")


if __name__ == "__main__":
    if not sys.argv[1:]:
        raise SystemExit("Pass at least one official APK file")
    for path in sys.argv[1:]:
        verify(Path(path))
