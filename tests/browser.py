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
    b = (pw.firefox.launch() if "--firefox" in sys.argv else
         pw.webkit.launch() if "--webkit" in sys.argv else
         pw.chromium.launch(channel="chrome"))
    p = b.new_page(viewport=dict(width=1440, height=930))
    p.set_default_timeout(20000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda e: print(e.text[:400]) if e.type == "error" else None)
    p.goto(url + "#guide=0")
    for i in range(2):
        c = p.locator("article").nth(i)
        c.locator(".more summary").evaluate("el => el.scrollIntoView({block: 'center', behavior: 'instant'})")
        if "--webkit" in sys.argv:
            c.locator(".more summary").press("Enter")
        else:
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
    p.click("#menu")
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
    p.click("#menu")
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
    assert p.locator("#results .unavailable").count() == 1
    assert p.locator("#results .uncited").count() == 1
    assert "1 of 4" in p.inner_text("#citationHelp")
    assert "1 of 1" in p.inner_text("#papers")
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    assert not errors, errors
    print("Automatic lookup and citation isolation passed")
    # The same bibliography can yield an article, a PDF or just an abstract.
    variant = "article"

    def metadata(route):
        route.fulfill(
            json={
                "title": "Solar power",
                "doi": "10.1234/solar",
                "ids": {"pmcid": "PMC12345"} if variant != "pdf" else {},
                "locations": [
                    {"is_oa": True, "pdf_url": "https://arxiv.org/pdf/1234.5678"}
                ]
                if variant == "pdf"
                else [],
                "abstract_inverted_index": {
                    "Solar": [0],
                    "power": [1],
                    "increased.": [2],
                },
            }
        )

    p.route("https://api.openalex.org/**", metadata)

    def article(route):
        doi = "10.1234/solar" if variant == "article" else "10.1234/unrelated"
        route.fulfill(
            content_type="application/xml",
            body=f"""<article><front><article-meta><article-id pub-id-type="doi">{doi}</article-id></article-meta></front>
        <body><sec><title>Measurements</title><p>Peak production occurred at noon.</p><p>{"Instruments were calibrated in the laboratory. " * 9}</p></sec></body></article>""",
        )

    p.route("https://www.ebi.ac.uk/**", article)
    p.route("https://pmc-oa-opendata.s3.amazonaws.com/**", article)
    p.fill(
        "#essay", "Peak production occurred at noon [1].\nReferences\n[1] 10.1234/solar"
    )
    p.click("#start")
    p.wait_for_selector("#results .match")
    p.click("#results > details > summary")
    assert "Measurements" in p.inner_text("#results")
    p.click(".context summary")
    assert "noon" in p.locator(".context mark").inner_text()
    variant = "mismatch"
    p.click("#start")
    p.wait_for_selector("#results .missing")
    assert "Abstract only" in p.inner_text("#papers")
    variant = "pdf"
    printer = pw.chromium.launch(channel="chrome")
    sample = printer.new_page()
    sample.set_content(
        "<h1>Solar power</h1><p>"
        + "A rooftop study in summer. " * 40
        + "</p><div style='break-before:page'>Peak production occurred at noon. "
        + "Instrument details. " * 20
        + "</div>"
    )
    pdf = sample.pdf()
    sample.close()
    printer.close()
    p.route(
        "https://arxiv.org/pdf/**",
        lambda route: route.fulfill(content_type="application/pdf", body=pdf),
    )
    p.click("#start")
    p.wait_for_selector("#results .match")
    p.click("#results > details > summary")
    assert "Page 2" in p.inner_text("#results")
    assert "#page=2" in p.locator("#results a").first.get_attribute("href")
    p.uncheck("#readFull")
    p.click("#start")
    p.wait_for_selector("#results .missing")
    assert "Abstract only" in p.inner_text("#papers")
    assert not errors, errors
    print("Open PDF, XML article, mismatched DOI and opt-out passed")
    # Discover and the embedded checker must not overwrite each other's results.
    p.unroute("https://api.openalex.org/**")
    p.route("https://api.openalex.org/**", automatic)
    p.goto(url)
    p.wait_for_function(
        "typeof document.querySelector('#reviewForm')?.onsubmit==='function'"
    )
    assert p.evaluate(
        "new Set([...document.querySelectorAll('[id]')].map(e=>e.id)).size===document.querySelectorAll('[id]').length"
    )
    assert p.evaluate(
        "document.querySelector('#start').getBoundingClientRect().bottom < innerHeight-70"
    )
    assert p.locator("#landing h1").inner_text() == "Your research workspace"
    assert set(p.locator("#toolbox a").evaluate_all("links => links.map(a => a.getAttribute('href'))")) == {
        f"./{name}.html" for name in ("discover", "library", "projects", "ask", "write", "check")
    }
    assert p.locator("#toolbox a:visible").count() == 6
    p.click("#marginNote summary")
    assert p.locator("#marginNote a").get_attribute("href").endswith("#page=3")
    assert p.locator("#marginNote mark").inner_text()=="N = 6"
    p.click("#marginNote summary")
    for width, height in [(320, 640), (390, 830), (768, 900), (1024, 768), (1440, 920)]:
        p.set_viewport_size(dict(width=width, height=height))
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert p.evaluate(
            "document.querySelector('#start').getBoundingClientRect().bottom<=innerHeight"
        )
        assert p.is_editable("#essay")
    p.click("#theme")
    assert p.evaluate(
        "getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()==='#111b2b'"
    )
    p.click("#theme")
    p.set_viewport_size(dict(width=390, height=830))
    p.click("#autoDemo")
    assert "12 identical layers" in p.input_value("#essay")
    assert "reference detected" in p.inner_text("#detected")
    assert p.inner_text("#wordCount") != "0 words"
    lookups.clear()
    essay = "Solar power increased [1]. Privatecanary.\nReferences\n[1] 10.1234/solar"
    p.fill("#essay", essay)
    assert not lookups
    p.click("#settingsToggle")
    p.select_option("#mode", "text")
    p.click("#settingsToggle")
    p.click("#start")
    p.wait_for_selector("#quickCheck #results .match")
    assert len(lookups) == 1 and "privatecanary" not in lookups[0].lower()
    assert p.url == url
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    assert not p.locator("#finder").count()
    p.wait_for_function("!document.querySelector('#start').disabled")
    p.click("#expandClaims")
    assert p.locator("#results > details:not([open])").count() == 0
    p.evaluate("window.open = url => {window.proposedSearch = url}")
    p.get_by_text("Find possible sources", exact=True).click()
    assert not p.evaluate("window.proposedSearch")
    p.get_by_label("Search keywords", exact=True).fill("solar energy")
    p.get_by_text("Send keywords to Discover ↗", exact=True).click()
    assert p.evaluate("window.proposedSearch") == "./discover.html#q=solar+energy"
    assert len(lookups) == 1
    p.click("#expandClaims")
    assert p.locator("#results > details[open]").count() == 0
    with p.expect_download() as review:
        p.click("#download")
    assert "Solar power" in review.value.path().read_text()
    p.set_viewport_size(dict(width=1164, height=900))
    assert p.evaluate("""document.querySelector('#status').getBoundingClientRect().top >
        document.querySelector('.privacyLine').getBoundingClientRect().bottom""")
    p.fill("#essay", "This draft lacks references.")
    assert not p.is_visible("#report")
    p.click("#start")
    assert "No references detected" in p.inner_text("#status")
    assert p.is_visible("#collection") and p.is_enabled("#start")
    p.set_viewport_size(dict(width=390, height=830))
    p.click("#clearEssay")
    assert not p.input_value("#essay") and not p.is_visible("#report")
    p.wait_for_function("document.querySelector('#wordCount').textContent==='0 words'")
    p.click("#menu")
    p.click("#browse")
    p.wait_for_selector("#finder")
    assert not p.locator("#essay").count()
    p.locator("#guides a, #guides button").first.click()
    p.wait_for_selector("#paperResults article")
    p.click("#menu")
    p.click("#library")
    p.wait_for_selector("#libraryIntro")
    assert not p.is_visible("#finder")
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    assert not errors, errors
    print("Dedicated essay, discovery and library pages passed")
    for route in ("", "check", "discover", "library", "projects", "ask", "write", "essay", "about"):
        p.goto(url + (route + ".html" if route else ""))
        p.wait_for_selector("main h1:visible")
        assert "Academic Evidence Toolkit for Higher Education and Research" in p.inner_text("body")
        assert p.locator('#rail [aria-current="page"]').count() == 1
        for width in (320, 940, 1380):
            p.set_viewport_size(dict(width=width, height=800))
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), (route, width)
    p.set_viewport_size(dict(width=390, height=830))
    p.click("#menu")
    p.wait_for_selector("#destinations #helpNav")
    assert not errors, errors
    print("Workspace branding, navigation and responsive layouts passed")
