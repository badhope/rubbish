"""Build a byte-reproducible zipapp using only the Python standard library."""

import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile, ZipInfo

from si6_cli import __version__


def build(output, *, checksums=True):
    here = Path(__file__).resolve().parent
    output.mkdir(parents=True, exist_ok=True)
    path = output / f"SI6-CLI-{__version__}.pyz"
    files = {
        "__main__.py": b"from si6_cli.__main__ import main\nraise SystemExit(main())\n"
    }
    for src in sorted((here / "si6_cli").glob("*.py")):
        files["si6_cli/" + src.name] = src.read_text(encoding="utf-8").encode()
    with ZipFile(path, "w") as archive:
        for name, data in files.items():
            entry = ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
    if checksums:
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        (output / "SHA256SUMS.txt").write_bytes(f"{digest}  {path.name}\n".encode())
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive-only", action="store_true")
    args = parser.parse_args()
    print(build(args.output, checksums=not args.archive_only))
