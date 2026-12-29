# Aether · Retrieval research lab

Can a search engine find a paper from three words of its title? Aether turns that
question into a reproducible experiment. Choose a corpus and a ranker, inspect
every regression, then replay the exported study with Python alone.

![Aether dashboard](dashboard.png)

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
before starting Aether. Only the hypothesis and aggregate scores go to the model.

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
# Optional browser check with installed Google Chrome, port 8741 free
python -m pip install playwright
python smoke.py
```

The browser check writes dashboard.png and creates a local demo run. GitHub Actions runs the offline suite and checks JavaScript syntax. Model tests simulate Ollama responses.
