"""Validate all downloadable demo bundles against the committed experiment."""

import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

from experiment import evaluate


def verify(folder):
    html = (folder / "index.html").read_text()
    if 'data-demo="true"' not in html or "/static/" in html or "/docs" in html:
        raise ValueError("Demo HTML still requires the local server")
    for method in ("Auto", "BM25", "TF-IDF"):
        for width in range(1, 9):
            name = f"{method}-{width}"
            state = json.loads((folder / f"{name}.json").read_text())
            with ZipFile(folder / f"{name}.zip") as archive:
                for line in archive.read("SHA256SUMS").decode().splitlines():
                    expected, filename = line.split()
                    if hashlib.sha256(archive.read(filename)).hexdigest() != expected:
                        raise ValueError(f"Checksum mismatch in {name}/{filename}")
                if archive.read("experiment.py") != Path("experiment.py").read_bytes():
                    raise ValueError(f"Stale code in {name}")
                data = json.loads(archive.read("input.json"))
                result = json.loads(archive.read("result.json"))
                if result != state["result"] or evaluate(data) != result:
                    raise ValueError(f"Replay failed for {name}")
                if len(result["rows"]) != (20 if method == "Auto" else 40):
                    raise ValueError(f"Unexpected query count for {name}")
    print("Verified 24 downloadable studies")


if __name__ == "__main__":
    verify(Path("_site"))
