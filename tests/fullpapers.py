"""Evaluate unseen paper bodies with Aether's browser parser and claim worker."""

import argparse, json, http.server, threading, tempfile, functools, httpx
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--public", action="store_true")
parser.add_argument("--worker", default="claim-worker.mjs")
parser.add_argument("--cache", type=Path)
parser.add_argument("--mode", help="Override the published homepage default")
parser.add_argument("--gate", action="store_true", help="Require >90% recall and no false supports")
selection = parser.add_mutually_exclusive_group()
groups = ["fields", "fullpapers", "confirmation", "holdout", "validation", "prospective", "replication", "transfer", "combined", "adjudication", "verification", "prospective30", "independent30", "final20", "holdout20"]
for group in groups[2:]:
    selection.add_argument("--" + group, dest="batch", action="store_const", const=group)
parser.set_defaults(batch="fullpapers")
args = parser.parse_args()
datasets = {g: json.loads(Path(f"tests/{g}.json").read_text()) for g in groups}
cases = datasets[args.batch]
for name in groups[1:]:
    assert len({x["doi"].lower() for x in datasets[name]}) == len(datasets[name])
    assert not {x["doi"].lower() for x in datasets[name]}.intersection(
        x["doi"].lower() for g in groups if g != name for x in datasets[g]
    )
url = "https://ved9619.github.io/aether/"
if not args.public:
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0),
        functools.partial(http.server.SimpleHTTPRequestHandler, directory="_public"),
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:%d/" % server.server_port
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    cache = args.cache or Path(tmp)
    cache.mkdir(exist_ok=True, parents=True)
    with httpx.Client(timeout=45) as client:
        for c in cases:
            file = cache / (c["pmc"] + ".xml")
            if not file.exists():
                name = c["pmc"] + ".1"
                r = client.get(
                    f"https://pmc-oa-opendata.s3.amazonaws.com/{name}/{name}.xml"
                )
                r.raise_for_status()
                file.write_bytes(r.content)
            c["xml"] = file.read_text()
    b = pw.chromium.launch(channel="chrome")
    p = b.new_page()
    p.on("requestfailed", lambda req: print(req.failure, req.url.split("?")[0][:140]))
    p.on("response", lambda r: print(r.status,r.url.split("?")[0][:140]) if r.status>=400 else None)
    p.goto(url)
    if not args.mode:
        args.mode = p.input_value("#mode")
    print("Selected mode", args.mode, flush=True)
    p.on(
        "console",
        lambda m: print(m.text[:140]) if m.type in ("warning", "error") else None,
    )
    results = p.evaluate(
        r"""async ({cases,worker,mode})=>{
 const {article}=await import('./fulltext.mjs');
 const sources=cases.map(({xml,doi},i)=>{
 const paper=article(xml,doi.toLowerCase());
 if(!paper) throw Error('XML mismatch '+doi);
 const pages=paper.pages.filter((_,j)=>paper.labels[j]!=='Abstract');
 if(pages.join('').length<1000)throw Error('Short body '+doi);
 return {number:i+1,pages,auto:true};
 });
 const essay=cases.flatMap((c,i)=>[c.positive,c.negative].map(x=>x+' ['+(i+1)+'].')).join('\n');
 return new Promise((resolve,reject)=>{
 const w=new Worker('./'+worker,{type:'module'});let rows;
 w.onerror=e=>reject(Error(e.message));
 w.onmessage=({data})=>{
 if(data.claims)rows=data.claims;if(data.message && /of 60$/.test(data.message)) console.log(data.message);
 if(data.done){w.terminate();resolve(rows)}
 if(data.fallback||data.error) reject(Error("Inference failed"));
 };
 w.postMessage({sources,essay,mode})});
 }""",
        dict(cases=cases, worker=args.worker, mode=args.mode),
    )
    assert len(results) == len(cases) * 2
    if args.cache:
        (cache / ("scores-" + args.batch + "-" + args.mode + ".json")).write_text(json.dumps(results))
    for i, c in enumerate(cases):
        a, b = results[2 * i : 2 * i + 2]
        assert all(h["source"] == i for x in [a, b] for h in x["hits"])
        print(c["field"], c["pmc"], a["level"], b["level"])
    supported, false_supports = [
        sum(x["level"] == "match" for x in results[k::2]) for k in [0, 1]
    ]
    print(f"Supported {supported}/{len(cases)}, false supports {false_supports}/{len(cases)}")
    if args.gate and (10 * supported <= 9 * len(cases) or false_supports):
        raise SystemExit("Benchmark failed the support or false-positive requirement")
