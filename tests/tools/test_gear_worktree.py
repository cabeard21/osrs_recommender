"""Exercise the actual Windows Orca hook without installing dependencies."""

import os
import shutil
import subprocess
from pathlib import Path

import pytest


@pytest.mark.skipif(os.name != "nt", reason="Windows desktop hook")
def test_orca_native_environment(tmp_path):
    for tool in ("py.exe", "node.exe", "npm.cmd", "powershell.exe"):
        if not shutil.which(tool):
            pytest.skip(f"Desktop prerequisite missing: {tool}")
    root = Path(__file__).resolve().parents[2]
    vc = tmp_path / "MSVC"
    sdk = tmp_path / "Windows Kits"
    for file in (
        vc / "bin/Hostx64/x64/cl.exe",
        vc / "bin/Hostx64/x64/link.exe",
        vc / "include/vector",
        vc / "lib/x64/libcpmt.lib",
        sdk / "bin/10.0.22621.0/x64/rc.exe",
        sdk / "Include/10.0.22621.0/ucrt/stdio.h",
        sdk / "Include/10.0.22621.0/um/Windows.h",
        sdk / "Lib/10.0.22621.0/ucrt/x64/ucrt.lib",
        sdk / "Lib/10.0.22621.0/um/x64/kernel32.lib",
    ):
        file.parent.mkdir(parents=True, exist_ok=True)
        file.touch()
    command = [
        "powershell.exe",
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(root / "scripts/setup-gear-worktree.ps1"),
        "-DryRun",
        "-ConfigSource",
        str(root / "config.gear-desktop.example.yaml"),
        "-MsvcRoot",
        str(vc),
        "-WindowsSdkRoot",
        str(sdk),
    ]
    result = subprocess.run(command, cwd=root, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert str(vc) in result.stdout
    assert "No files changed" in result.stdout
    (vc / "include/vector").unlink()
    failed = subprocess.run(command, cwd=root, capture_output=True, text=True)
    assert failed.returncode != 0
    assert "include" in failed.stderr and "vector" in failed.stderr
