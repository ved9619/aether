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
    p.set_default_timeout(6000)
    p.goto(url)
    for mode in ["wasm", "auto"]:
        result = p.evaluate(
            """async mode=>{
   const worker=new Worker('./claim-worker.mjs',{type:'module'})
   let levels
   try{
   return await new Promise((resolve,reject)=>{
    setTimeout(()=>reject(Error("Inference timeout")),180000)
    worker.onerror=e=>reject(Error(e.message))
    worker.onmessage=({data})=>{
     if(data.claims)levels=data.claims.map(c=>c.level)
     if(data.error||data.fallback) reject(Error("Inference failed"))
     if(data.done)resolve([data.used,levels])
    }
    worker.postMessage({mode,essay:'The solar panels generated more power in summer. The solar panels generated less power in summer.',sources:[{pages:['In summer the solar panels generated more power than in winter.']}]})
   })
   } finally {worker.terminate()}
  }""",
            mode,
        )
        print(mode, result)
        assert result[0] in (["wasm", "webgpu"] if mode == "auto" else ["wasm"])
        assert result[1] == ["match", "conflict"]
