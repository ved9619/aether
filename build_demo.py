"""Build GitHub Pages from fresh offline studies, never from user history."""

import json
import os
import shutil
import tempfile
from pathlib import Path


def build():
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["AETHER_DB"] = str(Path(tmp) / "demo.sqlite")
        import lab

        out = Path("_site")
        out.mkdir(exist_ok=True)
        (out / "index.json").write_text(json.dumps(lab.corpus()))
        for filename in ["app.js", "style.css", "rank.js", "explore.js"]:
            shutil.copy(Path("static") / filename, out / filename)
        (out / "package.json").write_text(json.dumps({"type": "module"}))
        inference = out / "inference"
        inference.mkdir(exist_ok=True)
        for name in [
            "transformers.min.js",
            "ort-wasm-simd-threaded.jsep.wasm",
            "ort-wasm-simd-threaded.jsep.mjs",
        ]:
            shutil.copy(
                Path("node_modules/@huggingface/transformers/dist") / name,
                inference / name,
            )
        shutil.copy("node_modules/fflate/esm/browser.js", inference / "zip.js")
        for name in ["worker.js", "live.js", "reviewer.js", "commentary.js"]:
            shutil.copy(Path("static") / name, out / name)
        runtime = out / "pyodide"
        runtime.mkdir(exist_ok=True)
        for name in [
            "pyodide.js",
            "pyodide.asm.js",
            "pyodide.asm.wasm",
            "python_stdlib.zip",
            "pyodide-lock.json",
        ]:
            shutil.copy(Path("node_modules/pyodide") / name, runtime / name)
        (out / "engine.json").write_text(
            json.dumps(
                {
                    name: Path(name).read_text()
                    for name in [
                        "sources.py",
                        "browser_lab.py",
                        "research.py",
                        "discovery.py",
                        "experiment.py",
                    ]
                }
            )
        )
        html = (
            Path("static/index.html")
            .read_text()
            .replace("/static/", "./")
            .replace('<html lang="en">', '<html lang="en" data-demo="true">')
            .replace(
                'href="/docs">API docs',
                'href="https://github.com/ved9619/aether">GitHub',
            )
            .replace(
                '<script src="./app.js">',
                '<script src="./live.js"></script><script src="./app.js">',
            )
            .replace("Run experiment", "View study")
            .replace("ACTIVITY LOG", "ACTIVITY LOG")
            .replace("RETRIEVAL LAB", "RESEARCH LAB")
        )
        html = html.replace(
            "<strong><span>✳</span> Aether</strong>",
            '<a href="./" style="margin:0" aria-label="Aether home"><strong><span>✳</span> Aether</strong></a>',
        )
        (out / "lab.html").write_text(html)
        shutil.copy("static/discover.html", out / "index.html")
        for name in ("discover.mjs", "discover.css", "guides.json", "library.mjs"):
            shutil.copy(Path("static") / name, out / name)
        for name in [
            "projects.html",
            "projects.css",
            "projects.mjs",
            "evidence.mjs",
            "store.mjs",
        ]:
            shutil.copy(Path("static") / name, out / name)
        pdf = out / "pdf"
        pdf.mkdir(exist_ok=True)
        for name in ["pdf.min.mjs", "pdf.worker.min.mjs"]:
            shutil.copy(Path("node_modules/pdfjs-dist/build") / name, pdf / name)
        shutil.copy("node_modules/pdfjs-dist/LICENSE", pdf / "LICENSE")
        if Path("preview.png").exists():
            shutil.copy("preview.png", out / "preview.png")
        series = []
        for method in ("BM25", "TF-IDF", "Auto"):
            for width in range(1, 9):
                key = f"{method}-{width}"
                state = dict(
                    id=key,
                    title="Information retrieval",
                    plan=dict(method=method, width=width),
                    events=[],
                )
                lab.sql("insert into runs values(?,?)", key, json.dumps(state))
                lab.study(state)
                if state["events"][-1]["name"] != "Published":
                    raise RuntimeError(state["events"])
                (out / f"{key}.zip").write_bytes(lab.bundle(key).body)
                if method != "Auto":
                    series.append(
                        dict(
                            width=width,
                            method=method,
                            mrr=state["result"]["candidate"],
                            baseline=state["result"]["baseline"],
                        )
                    )
                del state["code"]
                for paper in state["data"]["papers"]:
                    del paper["terms"]
                (out / f"{key}.json").write_text(json.dumps(state))

        (out / "series.json").write_text(json.dumps(series))


if __name__ == "__main__":
    build()
