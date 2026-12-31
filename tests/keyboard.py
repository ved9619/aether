"""WebKit keyboard smoke test for mobile layouts and local evidence."""
import functools, http.server, threading
from playwright.sync_api import sync_playwright
server = http.server.ThreadingHTTPServer(('127.0.0.1',0),
    functools.partial(http.server.SimpleHTTPRequestHandler,directory='_public'))
threading.Thread(target=server.serve_forever,daemon=True).start()
url = 'http://127.0.0.1:%d/' % server.server_port
with sync_playwright() as pw:
    b = pw.webkit.launch()
    p = b.new_page(viewport=dict(width=390,height=844))
    for slug in ('','check','library','projects','write','ask','about','discover'):
        p.goto(url + (slug+'.html' if slug else ''))
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),slug
    p.goto(url+'discover.html#guide=0')
    card=p.locator("article").first
    card.locator(".more summary").press("Enter")
    card.get_by_text("Add to project").press("Enter")
    p.select_option(".projectPick select", value="")
    p.wait_for_selector(".projectPick input")
    print("WebKit mobile pages and keyboard project picker passed")
    b.close()
