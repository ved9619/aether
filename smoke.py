import os
import tempfile
import threading
import time

import uvicorn
from playwright.sync_api import sync_playwright

tmp = tempfile.TemporaryDirectory()
os.environ["AETHER_DB"] = tmp.name + "/smoke.sqlite"
from lab import app

server = uvicorn.Server(
    uvicorn.Config(app, host="127.0.0.1", port=8741, log_level="error")
)
threading.Thread(target=server.run, daemon=True).start()
deadline = time.monotonic() + 10
while not server.started:
    assert time.monotonic() < deadline, "Server failed to start"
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
    assert p.locator("#papers div").count() == 40
    assert "0.805" in p.inner_text("#metrics")
    p.screenshot(path="dashboard.png")
    p.fill("#filter", "nonexistentxyz")
    assert not p.locator("#papers div").count()
    p.locator("#chart a").first.click()
    assert p.locator("#papers div").count() == 40
    p.select_option("#method", "Auto")
    p.click("#run")
    p.wait_for_selector("#selection", timeout=8000)
    assert p.locator("#chart a").count() == 20
    assert "TF-IDF" in p.inner_text("#selection")
    p.set_viewport_size(dict(width=390, height=850))
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    b.close()
server.should_exit = True
