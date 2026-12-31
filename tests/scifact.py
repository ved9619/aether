"""Run the real browser worker against cited SciFact abstracts. Provide extracted data directory."""
import collections, functools, http.server, json, random, sys, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

directory, mode = Path(sys.argv[1]), sys.argv[2]
assert mode in ("deep","wasm","large","text")
def read(name):
    return map(json.loads,(directory / (name + ".jsonl")).read_text().splitlines())

docs = {str(d["doc_id"]):d["abstract"] for d in read("corpus")}
pairs = [(c["claim"], doc, rationales[0]["label"]) for c in read("claims_dev")
         for doc,rationales in c["evidence"].items()]
random.Random(42).shuffle(pairs)
pairs = pairs[:int(sys.argv[3])] if len(sys.argv)>3 else pairs
sources = [dict(number=i,auto=True,pages=docs[d]) for i,(_,d,_) in enumerate(pairs,1)]
essay = "\n".join(f"{c.rstrip('.')} [{i}]." for i,(c,_,_) in enumerate(pairs,1))
server = http.server.ThreadingHTTPServer(("127.0.0.1",0),
    functools.partial(http.server.SimpleHTTPRequestHandler,directory="_public"))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    p = b.new_page()
    p.goto("http://127.0.0.1:%d/" % server.server_port)
    start = time.monotonic()
    result = p.evaluate("""data => new Promise((resolve,reject)=>{
      const w=new Worker('./claim-worker.mjs',{type:'module'});
      const timer=setTimeout(()=>reject(Error('timeout')),1200000);
      let rows;
      w.onmessage=({data:d})=>{
        if(d.claims) rows=d.claims;
        if(d.error||d.fallback) reject(Error('model unavailable'));
        if(d.done){clearTimeout(timer);w.terminate();resolve(rows)}
      };
      w.onerror=e=>reject(Error(e.message));w.postMessage(data);
    })""",dict(sources=sources,essay=essay,mode=mode))
    predictions = {r["raw"]:r["level"] for r in result}
    counts = collections.Counter()
    for line,(_,_,gold) in zip(essay.splitlines(),pairs):
        counts[gold, predictions.get(line,"segmentation failure")] += 1
    print(mode,len(pairs),round(time.monotonic()-start,1),counts)
    b.close()
