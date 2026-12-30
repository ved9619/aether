"""Package only end-user workspace assets. Benchmark fixtures stay internal."""

import shutil, subprocess
from pathlib import Path

out = Path("_public")
out.mkdir(exist_ok=True)
shutil.copy("static/catalog.mjs", out)
for name in [
    "index.html",
    "discover.mjs",
    "discover.css",
    "rank.js",
    "projects.html",
    "projects.mjs",
    "projects.css",
    "library.mjs",
    "evidence.mjs",
    "store.mjs",
    "reviewer.js",
    "guides.json",
    "preview.png",
]:
    shutil.copy(Path("_site") / name, out / name)
for name in ["pdf", "inference"]:
    shutil.copytree(Path("_site") / name, out / name, dirs_exist_ok=True)
for path in Path("workspace").iterdir():
    if path.is_file() and path.suffix in (".css", ".html", ".mjs", ".svg", ".txt", ".jpg"):
        shutil.copy(path, out / path.name)
(out / "lab.html").write_text(
    '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=./"><title>Aether</title><a href="./">Open Aether</a>'
)


def home_checker(html):
    # Reuse the standalone checker's controls and evidence report on the homepage.
    template = Path("workspace/essay.html").read_text()

    def fragment(name):
        start = template.index(f"<!-- {name}-start -->")
        end = template.index(f"<!-- {name}-end -->", start)
        return template[start : end + len(f"<!-- {name}-end -->")]

    options = (
        fragment("options")
        .replace(fragment("example"), "")
        .replace(fragment("preview"), "")
    )
    return (
        html.replace("<!-- checker-options -->", options)
        .replace("<!-- checker-preview -->", fragment("preview"))
        .replace("<!-- checker-report -->", fragment("report"))
        .replace(
            "</head>",
            '<link rel="stylesheet" href="./check.css"><link rel="stylesheet" href="./essay.css"><link rel="stylesheet" href="./home.css"></head>',
        )
        .replace("</body>", '<script type="module" src="./essay.mjs"></script></body>')
    )


for destination in ("discover.html", "library.html"):
    shutil.copy(out / "index.html", out / destination)
shutil.copy(out / "projects.html", out / "ask.html")
(out / "index.html").write_text(Path("workspace/home.page").read_text())

for name in [
    "index.html",
    "discover.html",
    "library.html",
    "ask.html",
    "projects.html",
    "write.html",
    "about.html",
    "check.html",
    "essay.html",
]:
    p = out / name
    if not p.exists():
        continue
    s = p.read_text()
    if name == "index.html":
        s = home_checker(s)
    if name == "library.html":
        s = s.replace("Discover papers · Aether", "My library · Aether")
    if name == "ask.html":
        s = s.replace("Research <em>projects</em>", "Ask <em>AI</em>").replace(
            "Projects · Aether", "Ask AI · Aether"
        )
    if "<header>" in s:
        s = s[: s.index("<header>")] + s[s.index("</header>") + 9 :]
    s = s.replace(
        "</head>",
        '<link rel="stylesheet" href="./shell.css"><link rel="icon" href="./mark.svg"></head>',
    ).replace("<body>", '<body><script src="./shell.mjs" type="module"></script>')
    if name not in ("index.html", "about.html"):
        s = s.replace(
            "</main>",
            '</main><div class="imprint"><a href="./about.html"><strong>AETHER</strong> · '
            "Academic Evidence Toolkit for Higher Education and Research</a></div>",
        )
    p.write_text(s)
shutil.copytree("static/csl", out / "csl", dirs_exist_ok=True)
for name in ["refs", "word", "ocr"]:
    src = Path("workspace") / (name + ".js")
    if src.exists():
        subprocess.run(
            [
                "node_modules/.bin/esbuild",
                str(src),
                "--bundle",
                "--minify",
                "--format=esm",
                "--outfile=" + str(out / (name + ".mjs")),
            ],
            check=True,
        )
ocr = out / "ocr"
ocr.mkdir(exist_ok=True)
shutil.copy("node_modules/tesseract.js/dist/worker.min.js", ocr)
shutil.copy(
    "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", ocr
)
for path in Path("node_modules/tesseract.js-core").glob("*-lstm.wasm.js"):
    shutil.copy(path, ocr)
