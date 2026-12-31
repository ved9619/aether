# AETHER · Academic Evidence Toolkit for Higher Education and Research

[Open Aether](https://ved9619.github.io/aether/) · [Try a reading guide](https://ved9619.github.io/aether/discover.html#guide=0) · [Automated checks](https://github.com/ved9619/aether/actions/workflows/test.yml)
[Evidence pipeline, measured limitations and reproducible benchmarks](EVALUATION.md)


Start from the workspace to discover papers, save references, group sources into projects, ask questions, draft with citations, check individual references or compare essay claims with the papers you cite. No account, API key or software installation required.

![Aether homepage with essay checker](preview.png)

## [Check an essay against sources](https://ved9619.github.io/aether/essay.html)

On the [homepage](https://ved9619.github.io/aether/), paste an English essay including its **References**, **Bibliography** or **Works Cited** section. Select **Check essay** to find papers automatically. Choose **Use sample essay** for a sample. Open **Settings** to change sources or analysis mode. The preview shows what may be sent to research indexes. An inline DOI or arXiv identifier also works without a bibliography.

Automatic lookup sends detected reference entries or identifiers to Crossref, OpenAlex, DataCite, Europe PMC and NCBI. With **Read open full text** selected by default, the browser requests public article XML from Europe PMC and open PDFs from supported repositories and publishers. Aether verifies article DOIs or PDF titles, extracts text locally and links excerpts to sections or PDF pages. An abstract is used when a readable copy cannot be obtained. Each reference shows its coverage. Unmatched citations stay visible.

The checker searches extracted prose. It can miss tables, scans, figures, appendices or text in complex layouts. Downloads are limited to 25 MB and 200 pages per PDF, or 10 MB per XML article. Paywalls, browser cross-origin rules and timeouts limit coverage. Turn off full text to save bandwidth. Uncited sentences receive suggestions only. To use your own full papers or keep all reference data local, choose a project or Paste source text. Click a sentence to inspect its excerpts or export a report.

The checker segments English sentences and uses word overlap to shortlist up to 32 passages per claim. MiniLM reranks them locally and selects up to six for Deep check. It handles numeric citations such as [1] and simple parenthetical author-year references. Unrecognized formats may search the whole selection. An exact match means the wording appears in the source. For other close matches a browser worker uses DeBERTa Base. For incomplete evidence it can also evaluate a pair of excerpts from the same paper in both orders. A strongly supported alternative can move to the top unless competing evidence signals a contradiction. The report identifies both passages when they jointly support a claim. A changed count in an otherwise identical statement can be marked contradicted. Other numeric differences and negation trigger review. Simple evaluation claims can match reports of experiments on the same named tasks. Text matching can miss paraphrases, and the model can misread quantities, causal claims and context. Always verify the original.

Aether processes essay text locally. First use fetches model files from Hugging Face (about 122 MB for WebGPU or 50 MB for CPU) and a runtime of about 21 MB. If WebGPU fails it tries WebAssembly on the CPU. **Passages only** skips AI downloads. For a live inference smoke test on a machine with Chrome and Playwright, run `python tests/inference.py public`. The normal CI browser tests exercise draft import, source excerpts and report export without needing model downloads.

## [Check a reference](https://ved9619.github.io/aether/check.html)

Paste one DOI, paper title or reference. When you press Check reference, Aether sends the DOI alone when detected, otherwise the entered text, to Crossref and Semantic Scholar. The checker compares the returned metadata locally. Green means an indexed record matched, amber means review the details or retry an incomplete lookup, and red means neither index returned a close match. Coverage varies. This tool cannot establish whether a claim follows from a paper.

## Workspace pages

Use the sidebar or open **Menu** on smaller screens. [Discover](https://ved9619.github.io/aether/discover.html) handles paper search and [My Library](https://ved9619.github.io/aether/library.html) holds saved references. [Projects](https://ved9619.github.io/aether/projects.html), [Ask AI](https://ved9619.github.io/aether/ask.html) and [Writing](https://ved9619.github.io/aether/write.html) share the selected project. The essay and reference checkers each have their own page.

## Try a literature review

1. **Discover** a topic across disciplines with OpenAlex. Use Search filters for PubMed via Europe PMC, Europe PMC, Crossref, arXiv or Semantic Scholar. Results depend on provider availability and rate limits. Author and subject filters narrow the current page.
2. **My Library** stores papers, notes and collections. Import RIS or BibTeX, or choose More → Add to project from a search result.
3. **Projects** brings references, PDFs and text files together. Attach a PDF to a saved reference to retain citation metadata. Enable English OCR for image-only pages. Review sources lists selected papers by year and looks for wording about methods, findings and limitations.
4. **Ask AI** searches selected text for matching passages. Show passage opens the evidence in context. Pin useful excerpts to notes. Optionally enable Qwen for an AI draft. The first run downloads about 540 MB of model data from Hugging Face. Check each claim against the paper.
5. **Writing** autosaves drafts locally. Insert citations, switch between APA, Harvard, MLA, IEEE and Vancouver, save versions and export to Word or Markdown. Use print for PDF.

## Data and limitations

Search terms go to external indexes. Uploaded documents, notes, project history and drafts stay in this browser profile. Device changes and clearing site storage can lose work. Export important work regularly. Saved searches refresh when reopened. Neither a missing excerpt nor a missing abstract establishes that a paper lacks evidence. Check OCR, page numbers, source quality and bibliography metadata before submitting work.

## Development

With Python 3.12 and Node.js 22, run the following from the repository root.

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm ci --ignore-scripts --no-audit
python build_demo.py
python publish.py
python -m http.server 8741 --bind 127.0.0.1 --directory _public
```

Open [the local workspace](http://127.0.0.1:8741/). On macOS, Start Aether.command runs the same build and server.

## Architecture and testing

Native JavaScript modules use IndexedDB for project data and files, localStorage for preferences, saved papers and drafts, PDF.js for text extraction, Tesseract.js for OCR, and a Web Worker for optional local inference. Citation.js formats references using [CSL community styles](https://github.com/citation-style-language/styles). Styles retain their individual authorship and license notices.

GitHub Actions runs the Python suite, JavaScript checks and a Chrome workflow before deploying only the workspace from `_public`. For a local browser test, install Chrome and run `pip install playwright` followed by `python tests/browser.py` after building. The [original ranking benchmark](BENCHMARK.md) remains available for development.

### Live research regression checks

Run `python tests/live_research.py public --qwen` with Playwright and Chrome to test the deployed app. Omit `public` to serve a local build from `_public`. Omit `--qwen` to skip the optional 540 MB model. The test uses a fresh browser profile, public research indexes, three arXiv PDFs and local inference. Network availability and browser hardware can change the outcome. It checks seven claims, including reversed meaning, changed quantities and an unsupported topic. A review label is acceptable for the 152-layer paraphrase if the correct passage is retrieved. This is a regression test, not a general accuracy estimate.

### Cross-field paraphrase checks

Run `python tests/fields.py --all` after publishing locally, or add `public` for GitHub Pages. Requires Chrome, Playwright, httpx, internet access and model downloads. The runner fetches abstracts by DOI from Europe PMC and sends paired English claims to the same local worker used in the essay editor. Each source has one intended paraphrase and one misleading variation. Omit `--all` for the 18 development papers. The other 12 were reserved for evaluation. The fields cover medicine, psychology, criminal justice and sentencing, economics, education and environmental research.

On the development set, supported paraphrases increased from 6/18 to 13/18. On the reserved set they increased from 3/12 to 4/12. Misleading claims marked supported fell from 1/30 to 0/30 overall. These are hand-written cases from selected abstracts, with no independent label review. This test bypasses bibliography resolution and PDF extraction. It counts support decisions only. A review or missing result does not establish a contradiction. Scores may vary across devices and versions.

### Deep check and full-paper evaluation

**Deep check** is the default. It runs MiniLM and quantized DeBERTa on the CPU. The initial download is about 290 MB including the runtime. Select **Settings → Analysis → Quick check** for the lighter MobileBERT workflow on WebGPU or CPU. No model receives your essay over the network.

Run `python tests/fullpapers.py --mode deep` with Chrome, Playwright and httpx. Add `--confirmation` for the independent second set or `--public` to run the deployed worker. The harness downloads versioned open-access XML from PubMed Central via Python and supplies it to the app's article parser and worker. It excludes abstracts, figures and tables and tests numbered claims against body text. It bypasses live citation resolution and does not establish that all papers are browser-accessible.

| Sample | Valid claims supported | Misleading claims supported |
| --- | ---: | ---: |
| First 30 articles, original checker | 18/30 | 2/30 |
| First 30, initial deep model | 22/30 | 0/30 |
| First 30, after adjustments on those cases | 25/30 | 0/30 |
| Separate 16 articles, deep model | 10/16 | 0/16 |

The target of over 90% support recall was not met. Claims are manually constructed and labels are not independently adjudicated. These results do not guarantee safety on future claims. A review label does not mean the claim is false.

Footnotes separated by ↩ are processed individually. Check reference numbering in the preview, especially if copying from a browser removed inline numbers. Add numbered markers such as [1] after sourced sentences. Reports distinguish unlinked citations, unavailable sources and a search that found no passage. General web pages and books can require pasting source text. Direct PMC IDs may return only abstracts.

### Cross-field replication audit

Run `python tests/fullpapers.py --mode deep --replication --gate` after building the site. Replace the batch flag with any one below. The gate requires more than 90% of supported claims matched and zero misleading claims matched. Missing evidence and review decisions count as misses on positive examples. A missing source on a negative example does not count as a detected contradiction.

| Batch | First run supported | First run false matches | Revised checker supported | Revised false matches |
| --- | ---: | ---: | ---: | ---: |
| `--holdout` | 13/20 | 1/20 | 15/20 | 0/20 |
| `--validation` | 16/20 | 0/20 | 19/20 | 0/20 |
| `--prospective` | 17/20 | 0/20 | 18/20 | 0/20 |
| `--replication` | 16/20 | 0/20 | 16/20 | 0/20 |

The first runs used successive development versions. Each batch was committed before scoring. The last batch alone was fresh for the final checker. Revised results use saved model outputs replayed through the final decision rules for the first three batches. The first false match confused a mean with a standard deviation. Remaining misses include age restrictions, hypotheses, subgroup statistics and changes expressed per standard deviation. The strict gate failed. These hand-authored pairs measure verification given an article body, not end-to-end citation discovery or model pretraining novelty.

### Default checker audit

The benchmark reads the homepage mode when no override is supplied. For example, run
`python tests/fullpapers.py --holdout20 --gate` after building the site. The strict gate
requires more than 90% recall and zero misleading claims marked as supported.

| Batch flag | Supported on first run | False matches on first run | Supported on replay | False matches on replay |
| --- | ---: | ---: | ---: | ---: |
| `--prospective30` | 24/30 | 1/30 | 27/30 | 0/30 |
| `--independent30` | 25/30 | 1/30 | 28/30 | 0/30 |
| `--final20` | 19/20 | 1/20 | 19/20 | 0/20 |
| `--holdout20` | 16/20 | 1/20 | 16/20 | 0/20 |

Each batch used papers absent from earlier batches. First runs tested successive versions.
The final decision rules were developed using these examples and replayed on saved
model outputs. The resulting 90/100 replay does not measure performance on new papers.
The last first-run false match turned alternative eligibility criteria into simultaneous
requirements. The checker now flags this wording for human review. None of these first
runs passed the strict gate. Always check the cited passages.
