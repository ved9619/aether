"""Opt-in integration tests. Requires public indexes, model downloads and Chrome."""

from playwright.sync_api import sync_playwright
import threading, sys, http.server, functools

url = "https://ved9619.github.io/aether/"
if "public" not in sys.argv:
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0),
        functools.partial(http.server.SimpleHTTPRequestHandler, directory="_public"),
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d/" % server.server_port
with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    p = b.new_page(viewport=dict(width=1440, height=930))
    p.goto(url)
    import json

    cases = json.load(open("tests/fields.json"))

    if "--all" not in sys.argv:
        cases = [c for c in cases if c["split"] == "dev"]
    import re, html, httpx

    data = {}
    for offset in range(0, len(cases), 6):
        query = " OR ".join(
            'DOI:"' + c["doi"] + '"' for c in cases[offset : offset + 6]
        )
        r = httpx.get(
            "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
            params=dict(query=query, resultType="core", format="json", pageSize=60),
            timeout=45,
        )
        r.raise_for_status()
        for x in r.json()["resultList"]["result"]:
            if x.get("abstractText") and x.get("doi"):
                data[x["doi"].lower()] = html.unescape(
                    re.sub("<[^>]+>", " ", x["abstractText"])
                )
    sources = [
        dict(number=i + 1, pages=[data[c["doi"].lower()]], auto=True)
        for i, c in enumerate(cases)
    ]
    essay = "\n".join(
        c[k] + f" [{i + 1}]."
        for i, c in enumerate(cases)
        for k in ["positive", "negative"]
    )
    results = p.evaluate(
        """payload=>new Promise((resolve,reject)=>{
    const w=new Worker('./claim-worker.mjs',{type:'module'});let results;
    w.onerror=e=>reject(Error(e.message));
    w.onmessage=({data})=>{if(data.claims)results=data.claims;if(data.done){w.terminate();resolve(results)};if(data.error||data.fallback)reject(Error("AI failed"))};w.postMessage(payload)})""",
        dict(essay=essay, sources=sources, mode="auto"),
    )
    assert len(results) == 2 * len(cases)
    for split in ["dev", "test"]:
        indices = [i for i, c in enumerate(cases) if c["split"] == split]
        if indices:
            print(
                split,
                len(indices),
                "papers, supported labels on positives and negatives:",
                *[
                    sum(results[i * 2 + k]["level"] == "match" for i in indices)
                    for k in range(2)
                ],
            )
    for i, c in enumerate(cases):
        print(c["field"], c["split"], *[x["level"] for x in results[i * 2 : i * 2 + 2]])
