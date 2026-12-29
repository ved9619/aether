import json
import shutil
import subprocess
import sys
from pathlib import Path

from research import prepare as prepare


def run(data):
    code = Path(__file__).with_name("experiment.py").read_text()
    cmd = [sys.executable, "-I", "-S", "-B", "-c", code]
    mode = "isolated interpreter"
    if sys.platform == "darwin" and shutil.which("sandbox-exec"):
        cmd = [
            "sandbox-exec",
            "-p",
            "(version 1)(allow default)(deny network*)(deny file-write*)(deny process-fork)",
        ] + cmd
        mode = "macOS sandbox"
    result = subprocess.run(
        cmd,
        input=json.dumps(data),
        text=True,
        capture_output=True,
        env={},
        cwd="/",
        timeout=12,
        check=True,
    )
    return dict(code=code, mode=mode, result=json.loads(result.stdout))
