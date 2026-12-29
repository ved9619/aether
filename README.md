# Aether · AI research workspace

[**Find papers**](https://ved9619.github.io/aether/) · [**Open projects**](https://ved9619.github.io/aether/projects.html) · [Language models guide](https://ved9619.github.io/aether/#guide=0) · [AI lab](https://ved9619.github.io/aether/lab.html) · [Automated checks](https://github.com/ved9619/aether/actions/workflows/test.yml)

![Aether research discovery](preview.png)

## Quick start

Search a topic, choose **Ask these papers**, then choose **Main findings** or type a question. The passages link to papers on the current page with available abstracts. **Ask this paper** limits the question to one abstract. Optional AI drafts use only the displayed passages. Use Projects for full PDFs.

## Work on a research question

1. Choose **All disciplines** for OpenAlex or **arXiv only** for preprints. Set a year or order before searching. Follow **Cited by** to explore later research.
2. Use **More → Add to project** on a paper or import your Saved list from the workspace. Tags, reading stages and source notes are independent for each project.
3. **Attach PDF** keeps the reference metadata. **Add PDFs** imports standalone documents. PDF.js extracts searchable text locally. Scans need OCR first. Tables, formulas and multi-column layouts can be misread. Open the original to verify them.
4. Select the sources to include. **Find evidence** retrieves up to four passages using keyword overlap, prioritizing distinct sources. Use **Show passage** to verify the highlighted text or **Pin to notes** to save an excerpt. Page numbers count from the start of the PDF.
5. Optional Qwen answers run in your browser using only the retrieved excerpts. Drafts can contain mistakes. Check the passages before citing. The model loads approximately 540 MB on first use, and device memory can limit availability.
6. Export Markdown notes and question history or BibTeX for references with publication metadata. Standalone PDF files do not supply verified citation metadata.

Project files and notes use browser IndexedDB. They do not sync between devices. Keep original PDFs and export your work before clearing site data. Aether does not send document contents to a hosted model. External metadata requests and model downloads still require internet access.

## Build a reading list

1. Search for a topic or paste an arXiv identifier. Start with a curated guide to language models, computer vision or diffusion.
2. Select two or three papers to compare them. Open a PDF or read the abstract where available.
3. Save papers and add private notes. The Saved tab uses local browser storage. Export your notes before clearing site data.
4. Copy a link to a list of up to 40 papers or export BibTeX for a reference manager. Links contain public arXiv or OpenAlex IDs in reading order. Notes stay on the device. Verify author lists against the original paper before publication.

Discover sends subject queries to OpenAlex. The all-disciplines view pages through 20 records at a time and stops at 500 pages. The arXiv view uses up to six keywords and 40 candidates per page with a DataCite fallback. The local sort and text filter apply to the displayed page. The separate AI lab uses a bounded sample to run reproducible ranking experiments. The workspace and discovery UI are built by the Pages workflow. The local FastAPI server opens the experiment lab.

## Research online

Open [the AI lab](https://ved9619.github.io/aether/lab.html), enter a topic such as **graph neural networks** and select **Run live research**. No account or software installation is required. Choose **Search papers** to rerank your study, or **Export bundle** to save the report, matched excerpts, input data and replay code.

The AI lab sends up to five keywords to [DataCite](https://api.datacite.org/) and reads up to 40 arXiv DOI records. If the request fails or yields fewer than five usable abstracts, the same keywords go to [OpenAlex](https://openalex.org/) with a filter for arXiv. The report identifies the index used. Index coverage, ordering, versions and update times can differ from the direct arXiv feed used locally. At least five usable abstracts are required. On first use, the site loads a browser Python runtime (Pyodide) and runs the shared analysis in a Web Worker. The five most recent studies stay in session storage when space permits. Closing the tab clears that history. Optional Ollama commentary and persistent SQLite storage are local features.

[Explore the frozen sample](https://ved9619.github.io/aether/#demo) without a live metadata request.

## Browser AI commentary

After opening a study, use **AI commentary → Generate commentary**. Both reviewers run in a browser worker using Transformers.js and WebAssembly. No API key, account or Ollama installation is required on the website.

- **MiniLM** loads [23 MB of model weights](https://huggingface.co/Xenova/all-MiniLM-L6-v2) to find titles with similar meanings. A rule-based explanation connects that pair to its measured rank change. A close match does not establish that both papers are relevant.
- **Qwen** loads [about 520 MB](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct) to draft a summary from two abstract excerpts, or suggest a follow-up experiment when no excerpts are available. Check the linked sources. Generated statements can be inaccurate.

Both choices load an additional 21 MB inference runtime. Models are fetched from Hugging Face on demand and cached when browser storage allows. The review inputs stay in your browser. Use MiniLM on memory-constrained devices. Cancel a review at any time.

The report and export include completed reviews. The ZIP records model revisions in commentary.json. Replaying the experiment reproduces the scores independently of any commentary.

## Try your own search

[Search the 40-paper corpus](https://ved9619.github.io/aether/#search) in the browser. Type “query expansion”, compare the three ranks beside each paper, then filter for papers containing both terms. Rankings use abstract term frequencies. Queries stay on your device. CI compares 1,280 reciprocal rank values from the JavaScript scorer with the Python engine.

## Explore the results

The interactive chart compares token overlap, BM25 and TF-IDF at eight query lengths. Auto mode uses a different query set and is excluded from this chart. The public demo contains 24 precomputed studies. Pick a ranker and a query length from one to eight terms, select **View study**, then click a bar to inspect the corresponding paper. Every download includes the exact input vectors, scoring code, report, trace and checksums.

| Three-term experiment | Queries scored | Overlap MRR | Candidate MRR | Paired 95% interval for the difference |
| --- | ---: | ---: | ---: | ---: |
| BM25 | 40 | 0.754 | 0.805 | −0.0001 to +0.1057 |
| Auto selected TF-IDF | 20 | 0.794 | 0.813 | −0.0889 to +0.1150 |

Both intervals include zero. The experiment does not establish a reliable winner. The rows use different query sets, so compare each candidate with its own baseline.

**Auto** shuffles queries with seed 17, compares BM25 and TF-IDF on the first half, then scores the winner on the remaining queries. All 40 abstracts remain searchable. The tie breaker favors BM25. Once you use the test results to change settings, treat follow-up results as exploratory.

## Run locally

Use Python 3.12. On macOS double-click **Start Aether.command**, or run the following from the repository.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn lab:app --host 127.0.0.1 --port 8741
```

Open [the console](http://127.0.0.1:8741) or [API documentation](http://127.0.0.1:8741/docs).
Use Ctrl+C to stop. The frozen demo needs no API key or network after installation.
Live mode sends up to five keywords to arXiv. Space live requests at least three seconds apart.
For optional commentary start Ollama locally with llama3.2 installed, or set AETHER_MODEL
before starting Aether. The local model receives the hypothesis and aggregate results. Live mode also supplies the question and up to three matched abstract sentences for a provisional summary. It has no access to the experiment worker.

Choose **arXiv · Live search** and try “How does information retrieval work?” Aether ranks abstract sentences by distinct query terms matched and links each excerpt to the paper. It also proposes an exploratory question from underrepresented term pairs. The numerical experiment tests document retrieval, independently of the literature summary.

## A 90-second walkthrough

1. Run the frozen corpus with BM25 and three terms. Each of 40 papers contributes one title query. Rank all 40 abstract vectors, excluding titles from the index.
2. Click a coral bar. Inspect the source paper and query. Seven queries regress even though average reciprocal rank increases from 0.754 to 0.805.
3. Explain the uncertainty. The paired 95% interval for the difference runs from −0.0001 to +0.1057, so the demo is inconclusive. Queries share a corpus, and other relevant papers receive no credit.
4. Change query length or try TF-IDF. Use the history selector to revisit a result. Treat repeated comparisons as exploratory.
5. Export and unzip the bundle. From that directory run the following commands.

```sh
shasum -a 256 -c SHA256SUMS
python3 -I -S experiment.py < input.json > replay.json
python3 -c 'import json; assert json.load(open("result.json")) == json.load(open("replay.json"))'
```

## Design

```mermaid
flowchart LR
  UI[Browser] -->|POST /runs| API[FastAPI]
  API --> Queue[Single worker]
  Queue --> Search[arXiv or frozen features]
  Search --> Plan[Hypothesis and query plan]
  Plan --> Eval[Python subprocess]
  Eval --> Review[Paired bootstrap and review]
  Review --> ZIP[Report and replay ZIP]
  Queue --> DB[(SQLite)]
  DB -->|Server-sent events| UI
  Plan -.-> AI[Optional local Ollama]
  Review -.-> AI
```

- **Corpus** — demo.json stores titles, versioned identifiers, years and abstract term counts from the [arXiv sample](https://export.arxiv.org/api/query?search_query=all%3A%22information%20retrieval%22&max_results=40). Search results change over time. The bundle freezes exact inputs. Credit belongs to the linked paper authors.
- **Metrics** — unique token overlap versus BM25 (k1 1.2, b 0.75) or cosine TF-IDF. Ties average reciprocal ranks over the tied positions. Bootstrap query differences 2,000 times with seed 42. ASCII tokenization limits multilingual coverage.
- **Discovery** — rank title-term pairs by expected minus observed abstract co-occurrences under independence. Two source links illustrate the terms. This heuristic cannot establish a research gap.
- **Execution** — fixed, reviewed Python code receives JSON on stdin with a 12-second timeout. macOS uses sandbox-exec when available to deny writes, network and forks. Other hosts use Python isolated mode only. Never run untrusted code here. AI comments are unverified and cannot change the experiment.
- **Operations** — single-user localhost app, one server process, no authentication. SQLite retains studies. The queue is in memory, so an interrupted job must be submitted again. Keep the service private.

## Verification

```sh
python -m unittest discover -s tests -v
npm ci --ignore-scripts
python build_demo.py
python verify_demo.py
node tests/library.mjs
node tests/workspace.mjs
# Optional browser check with installed Google Chrome, port 8741 free
python -m pip install playwright
python smoke.py
```

The browser check writes dashboard.png and uses a temporary database. GitHub Actions tests the API, checks JavaScript syntax and replays all 24 bundles before deploying to GitHub Pages. Model tests simulate Ollama responses.
