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
    p.set_default_timeout(135000)
    p.fill(
        "#essay",
        """BERT learns from unlabeled text by combining context from both sides of a word during pretraining [1]. BERT relies exclusively on the words preceding each token [1]. Residual connections allow much deeper networks to be optimized more easily [2]. The researchers evaluated residual networks up to 152 layers deep on ImageNet [2]. GPT-3 has 175 billion parameters [3]. GPT-3 has 350 billion parameters [3]. BERT was trained on images of ocean currents [1].

References
[1] Devlin et al. (2018). BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding. arXiv:1810.04805
[2] He et al. (2015). Deep Residual Learning for Image Recognition. arXiv:1512.03385
[3] Brown et al. (2020). Language Models are Few-Shot Learners. arXiv:2005.14165""",
    )
    p.click("#start")
    p.wait_for_function("!document.querySelector('#start').disabled")
    print(p.inner_text("#papers"), p.inner_text("#status"))
    p.click("#expandClaims")
    levels = p.locator("#results > details > summary b").all_text_contents()
    print(levels)
    assert "3 full text" in p.inner_text("#papers")
    assert len(levels) == 7
    assert all(levels[i] != "Supported" for i in [1, 5, 6])
    assert all(levels[i] == "Supported" for i in [0, 2, 4])
    assert (
        "152"
        in p.locator("#results > details")
        .nth(3)
        .locator("blockquote")
        .first.inner_text()
    )
    if "--qwen" in sys.argv:
        p.goto(url + "ask.html")
        p.wait_for_selector("#projects option", state="attached")
        p.set_input_files(
            "#files",
            dict(
                name="Field study.txt",
                mimeType="text/plain",
                buffer=b"Methods: We monitored 24 plots. Results: Irrigation reduced water use by 18 percent. Limitations: Only one season was measured.",
            ),
        )
        p.wait_for_selector(".source")
        for button in ["methods", "limits", "overview"]:
            p.click("#" + button)
            p.wait_for_selector("#answers article")
        assert p.locator("#answers article").count() == 3
        p.check("#ai")
        p.fill("#question", "How many plots were monitored?")
        p.click("#submit")
        p.wait_for_selector("#answers article:first-child > p", timeout=240000)
        answer = p.locator("#answers article:first-child > p").first.inner_text()
        print(answer)
        assert "24" in answer
        assert (
            "24 plots"
            in p.locator("#answers article:first-child details").first.inner_text()
        )
