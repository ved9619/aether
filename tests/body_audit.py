"""Measure full-body candidate coverage, not entailment. No model downloads."""
import concurrent.futures, functools, http.server, json, sys, threading
from collections import Counter
from pathlib import Path
import httpx
from playwright.sync_api import sync_playwright

cache = Path(sys.argv[1])
cache.mkdir(exist_ok=True, parents=True)
cases = [c for path in sorted(Path('tests').glob('*.json'))
         for c in json.loads(path.read_text()) if 'pmc' in c]
assert len(set(c['doi'].lower() for c in cases)) == len(cases)
server = http.server.ThreadingHTTPServer(('127.0.0.1',0),
    functools.partial(http.server.SimpleHTTPRequestHandler,directory='_public'))
threading.Thread(target=server.serve_forever,daemon=True).start()
def fetch(case):
    name = case['pmc'] + '.1'
    path = cache / (case['pmc'] + '.xml')
    if not path.exists():
        for attempt in range(2):
            try:
                data = client.get(f'https://pmc-oa-opendata.s3.amazonaws.com/{name}/{name}.xml')
                data.raise_for_status()
                path.write_bytes(data.content)
                break
            except httpx.HTTPError:
                if attempt: return None
    return path.read_text()

counts = Counter(papers=len(cases), claims=2*len(cases))
with sync_playwright() as pw, httpx.Client(timeout=20) as client, concurrent.futures.ThreadPoolExecutor(4) as pool:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page()
    page.goto('http://127.0.0.1:%d/' % server.server_port)
    for case,xml in zip(cases,pool.map(fetch,cases)):
        if not xml:
            counts['unavailable'] += 1
            continue
        result = page.evaluate("""async ([c,xml])=>{
          const {article}=await import('./fulltext.mjs');
          const {findClaim,indexSources}=await import('./claims.mjs');
          const paper=article(xml,c.doi.toLowerCase());
          if(!paper)return null;
          const pages=paper.pages.filter((_,i)=>paper.labels[i]!=='Abstract');
          if(pages.join('').length<1000)return null;
          const sources=[{auto:true,number:1,pages}], rows=indexSources(sources);
          return [c.positive,c.negative].map(t=>{
            const r=findClaim(t+' [1].',rows,sources,true,32);
            return [!!r.candidates?.length, !!r.hits.length];
          });
        }""",[case,xml])
        if not result:
            counts['rejected'] += 1
            continue
        counts['bodies'] += 1
        for candidates, hits in result:
            counts['any_candidate'] += candidates
            counts['lexical_hit'] += hits
    browser.close()
print(json.dumps(counts))
