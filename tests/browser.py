from playwright.sync_api import sync_playwright
import threading, sys, http.server, functools, zipfile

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
    p.set_default_timeout(20000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda e: print(e.text[:400]) if e.type == "error" else None)
    p.goto(url + "#guide=0")
    for i in range(2):
        c = p.locator("article").nth(i)
        c.locator(".more summary").click()
        c.get_by_text("Add to project").click()
        if not i:
            p.fill(".projectPick input", "Literature review")
        p.click(".projectPick button")
        p.wait_for_selector(".projectPick a")
        if not i:
            p.click("#close")
    p.click(".projectPick a")
    p.wait_for_selector(".source")
    p.click("#writeNav")
    p.fill("#editor[contenteditable=true]", "My literature review. ")
    p.press("#editor", "End")
    print(p.inner_text("#citations"), p.inner_text("#editor"))
    for i in range(2):
        p.locator("#citations button").nth(i).click()
        print(p.locator("#editor").inner_html())
    for style in [
        "apa",
        "ieee",
        "harvard-cite-them-right",
        "modern-language-association",
        "vancouver",
    ]:
        p.select_option("#style", style)
        p.wait_for_function(
            "style=>document.querySelector('#editor span').innerText.includes(style)",
            arg={
                "apa": "2017",
                "ieee": "[1]",
                "harvard-cite-them-right": "2017",
                "modern-language-association": "Vaswani et al.",
                "vancouver": "(1)",
            }[style],
        )
        print(style, p.inner_text("#editor"), p.inner_text("#bibliography")[:80])
        assert p.locator("#bibliography p").count() == 2
    p.click("#snapshot")
    p.reload()
    p.wait_for_selector("#bibliography p")
    with p.expect_download() as dl:
        p.click("#docx")
    assert "My literature review." in p.inner_text("#editor")
    assert b"My literature review." in zipfile.ZipFile(dl.value.path()).read(
        "word/document.xml"
    )

    p.set_viewport_size(dict(width=390, height=830))
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    p.click("#askNav")
    p.wait_for_selector("#projects option", state="attached")
    p.set_input_files(
        "#files",
        dict(
            name="Study.txt",
            mimeType="text/plain",
            buffer=b"Methods included calibration. Results showed 37 degrees. Limitations included the small sample.",
        ),
    )
    p.wait_for_selector(".source:nth-child(3)")
    p.click("#review")
    p.locator("#rows summary").last.click()
    assert "37 degrees" in p.inner_text("#rows")
    p.click("#matrix form button")
    p.fill("#question", "calibration temperature")
    p.click("#submit")
    p.wait_for_selector("#answers article")
    assert "37 degrees" in p.inner_text("#answers")
    p.click("#checkNav")
    p.wait_for_selector("#ref")

    def mock_index(route):
        assert "Watson" not in route.request.url
        if "crossref" in route.request.url:
            route.fulfill(
                json={
                    "message": {
                        "DOI": "10.1038/171737a0",
                        "title": [
                            "Molecular Structure of Nucleic Acids: A Structure for Deoxyribose Nucleic Acid"
                        ],
                        "author": [{"family": "Watson"}],
                        "published": {"date-parts": [[1953]]},
                    }
                }
            )
        else:
            route.fulfill(status=429)

    p.route("https://api.crossref.org/**", mock_index)
    p.route("https://api.semanticscholar.org/**", mock_index)
    p.wait_for_function(
        "typeof document.querySelector('#example')?.onclick === 'function'"
    )
    p.click("#example")
    p.click("#checkButton")
    p.wait_for_selector("#result .found")
    p.fill("#ref", "Unrelated citation 10.1038/171737a0")
    p.click("#checkButton")
    p.wait_for_selector("#result .check")
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    p.goto(url + "essay.html#draft")
    p.wait_for_function(
        "document.querySelector('#essay').value.includes('My literature review.')"
    )
    assert "[1]" in p.input_value("#essay")
    p.once("dialog", lambda dialog: dialog.accept())
    p.click("#demo")
    p.select_option("#mode", "text")
    p.click("#start")
    p.wait_for_selector("#results summary")
    assert p.locator("#results summary").count() == 4
    p.locator("#results summary").first.click()
    assert "in winter" in p.locator("#results blockquote").first.inner_text()
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    with p.expect_download() as report:
        p.click("#download")
    assert "40 rooftops" in report.value.path().read_text()
    p.fill("#essay", "A different essay.")
    assert not p.is_visible("#report")
    assert not errors, errors
    print("PASS")
    # A blocked model host must leave usable excerpts and a clear status.
    p.route("https://huggingface.co/**", lambda route: route.abort())
    p.fill("#essay", "The solar panels produced more power during summer.")
    p.select_option("#mode", "wasm")
    p.click("#start")
    p.wait_for_function(
        "document.querySelector('#status').textContent.includes('AI unavailable')"
    )
    assert p.locator("#results blockquote").count() > 0
    print("Model outage fallback passed")

    p.goto(url + "essay.html")
    p.wait_for_function(
        "typeof document.querySelector('#reviewForm').onsubmit==='function'"
    )
    assert p.input_value("#collection") == "online"
    assert not p.is_visible("#evidence")
    lookups = []

    def automatic(route):
        lookups.append(route.request.url)
        route.fulfill(
            json={
                "doi": "https://doi.org/10.1234/solar",
                "title": "Solar power",
                "publication_year": 2020,
                "authorships": [{"author": {"display_name": "A Lee"}}],
                "abstract_inverted_index": {
                    "Solar": [0],
                    "power": [1],
                    "increased.": [2],
                },
            }
        )

    p.route("https://api.openalex.org/**", automatic)
    p.fill(
        "#essay",
        "Solar power increased [4]. Solar power increased [5]. Solar power increased (Lee, 2020). Secretcanary here.\nReferences\n[4] 10.1234/solar",
    )
    p.select_option("#mode", "text")
    assert not lookups
    p.click("#start")
    p.wait_for_selector("#results summary")
    assert len(lookups) == 1 and "secretcanary" not in lookups[0].lower()
    assert p.locator("#results .match").count() == 2
    assert p.locator("#results .missing").count() == 2
    assert "1 of 1" in p.inner_text("#papers")
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    assert not errors, errors
    print("Automatic lookup and citation isolation passed")
