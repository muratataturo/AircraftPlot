"""Compile the freestanding three-dimensional solver with Zig's pinned clang."""

import argparse
import hashlib
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "iaea" if (ROOT / "iaea").is_dir() else "aircraftplot"
SOURCE = ROOT / PACKAGE / "creative" / "volume"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for kernel in ("kernel", "roe", "paired", "modes", "actuator", "nodal", "quadratic"):
        build(kernel, args.check)


def build(kernel, check):
    with TemporaryDirectory() as tmp:
        result = Path(tmp) / (kernel + ".wasm")
        subprocess.run(
            [
                sys.executable,
                "-m",
                "ziglang",
                "cc",
                "-target",
                "wasm32-freestanding",
                "-std=c11",
                "-O3",
                "-ffp-contract=off",
                "-fno-builtin",
                "-fno-stack-protector",
                "-nostdlib",
                "-Werror",
                "-Wall",
                "-Wl,--no-entry",
                "-Wl,--export-memory",
                "-Wl,-z,stack-size=262144",
                "-Wl,--strip-all",
                kernel + ".c",
                "-o",
                str(result),
            ],
            cwd=SOURCE,
            check=True,
        )
        path = SOURCE / result.name
        data = result.read_bytes()
        if check:
            if not path.exists() or path.read_bytes() != data:
                raise SystemExit(f"{kernel}.wasm has changed. Rebuild with ziglang==0.14.1.")
        else:
            path.write_bytes(data)
        print(path.name, len(data), "bytes", hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    main()
