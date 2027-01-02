#!/usr/bin/env python3
"""Run only the Mac adapter test, with no system board in its native source."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

here = Path(__file__).resolve().parent
source = (here / "pasteboard.m").read_text()
default = "#ifndef BRT_BOARD\n#define BRT_BOARD NSPasteboard.generalPasteboard\n#endif"
if source.count(default) != 1:
    raise SystemExit("Unrecognized board selection. Refusing to run.")
source = source.replace(default, "#define BRT_BOARD privateBoard")
fixture = (here / "live_test.m.in").read_text()
if fixture.count('#include "adapter.inc"') != 1:
    raise SystemExit("Expected exactly one adapter in the fixture. Refusing to run.")
source = fixture.replace('#include "adapter.inc"', source)
if "generalPasteboard" in source or "#define BRT_BOARD privateBoard" not in source:
    raise SystemExit("Private board substitution failed. Refusing to run.")

with tempfile.TemporaryDirectory(prefix="brt-board-") as directory:
    root = Path(directory)
    package = root / "pasteboard"
    package.mkdir()
    shutil.copytree(here.parent / "core", root / "core")
    for name in ("package.blood", "mac.blood", "clipboard.blood", "clipboard_tests.blood"):
        shutil.copyfile(here / name, package / name)
    (package / "pasteboard.m").write_text(source)
    shutil.copyfile(here / "live_tests.blood.in", package / "live_tests.blood")
    (root / "workspace.blood").write_text('Workspace { members: ["core", "pasteboard"], toolchain: "0.0.26" }\n')
    result = subprocess.run(["blood", "test", "--release", "pasteboard/live_tests.blood"],
                            cwd=root, env=dict(os.environ, BLOOD_NO_VERDICT_CACHE="1"))
    raise SystemExit(result.returncode)
