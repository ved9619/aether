import threading
import time

import uvicorn
from playwright.sync_api import sync_playwright

from lab import app

server = uvicorn.Server(
    uvicorn.Config(app, host="127.0.0.1", port=8741, log_level="error")
)
threading.Thread(target=server.run, daemon=True).start()
while not server.started:
    time.sleep(0.05)
with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    p = b.new_page(viewport=dict(width=1350, height=1000))
    p.on("pageerror", lambda e: print(e))
    p.goto("http://127.0.0.1:8741")
    assert not p.locator("#topic").is_visible()
    p.click("#run")
    p.wait_for_selector("#chart a", timeout=8000)
    print(p.inner_text("#metrics"), p.locator("#papers div").count())
    p.screenshot(path="dashboard.png")
    p.fill("#filter", "nonexistentxyz")
    assert not p.locator("#papers div").count()
    p.locator("#chart a").first.click()
    assert p.locator("#papers div").count() == 40
    p.set_viewport_size(dict(width=390, height=850))
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    b.close()
server.should_exit = True
