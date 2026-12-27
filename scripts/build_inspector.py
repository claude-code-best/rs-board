"""Rebuild the embedded NSH Web inspector or compare it with the checked-in parts."""

import argparse
import gzip
from pathlib import Path
import subprocess
import tomllib


ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "inspector"
ASSETS = ROOT / "crates" / "board-inspector" / "assets"
PART_SIZE = 720_000


def pack(directory):
    """Store each public file as 'path[.gz] size\n' followed by its exact bytes."""
    if not (directory / "index.html").is_file():
        raise SystemExit(f"Missing NSH index.html in {directory}")
    files = {}
    for path in directory.rglob("*"):
        if path.is_symlink():
            raise SystemExit(f"Unexpected symbolic link: {path}")
        if not path.is_file() or path.suffix in (".br", ".gz"):
            continue
        name = path.relative_to(directory).as_posix()
        if not name.isascii() or any(c.isspace() for c in name):
            raise SystemExit(f"Invalid NSH asset name: {name!r}")
        data = path.read_bytes()
        # NSH emits reproducible gzip sidecars. Preserve their exact bytes,
        # avoiding dependence on the local version of Python or zlib.
        sidecar = path.with_name(path.name + ".gz")
        if name != "index.html" and sidecar.is_file():
            if sidecar.is_symlink():
                raise SystemExit(f"Unexpected symbolic link: {sidecar}")
            encoded = sidecar.read_bytes()
            if gzip.decompress(encoded) != data:
                raise SystemExit(f"Stale gzip sidecar: {sidecar}")
            data = encoded
            name += ".gz"
        files[name] = data

    # Keep changes to the app, host and entry page in the last part.
    output = bytearray(b"NSH1\n")
    for name in sorted(files, key=lambda key: (key.startswith(("app.", "host.", "index.")), key)):
        data = files[name]
        output.extend(f"{name} {len(data)}\n".encode("ascii"))
        output.extend(data)
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-dir", type=Path, help="Use an existing NSH Web build instead of invoking nsh")
    parser.add_argument("--check", action="store_true", help="Fail if the checked-in parts differ")
    args = parser.parse_args()
    directory = args.from_dir
    if directory is None:
        tools = tomllib.loads((APP / "mise.toml").read_text())["tools"]
        expected = tools["http:nsh"]["version"]
        version = subprocess.check_output(["nsh", "--version"], text=True, cwd=APP).strip()
        if version.split()[:2] != ["nsh", expected]:
            raise SystemExit(f"Expected nsh {expected}, found {version}. See inspector/mise.toml")
        subprocess.run(["nsh", "check"], cwd=APP, check=True)
        subprocess.run(["nsh", "package", "--target", "web"], cwd=APP, check=True)
        directory = APP / ".nsh" / "out" / "Board"

    data = pack(directory)
    parts = {
        ASSETS / f"nsh-{i:03}.bin": data[offset:offset + PART_SIZE]
        for i, offset in enumerate(range(0, len(data), PART_SIZE))
    }
    stale = set(ASSETS.glob("nsh-*.bin")) - parts.keys()
    changed = [path for path, piece in parts.items() if not path.exists() or path.read_bytes() != piece]
    if args.check:
        if changed or stale:
            raise SystemExit("NSH assets are out of date. Run python3 scripts/build_inspector.py")
    else:
        ASSETS.mkdir(parents=True, exist_ok=True)
        for path in changed:
            path.write_bytes(parts[path])
        for path in stale:
            path.unlink()
    print(f"NSH inspector: {len(parts)} parts, {len(data)} bytes")


if __name__ == "__main__":
    main()
