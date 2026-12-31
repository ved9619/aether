# Evaluating the essay checker

Aether helps readers inspect sources. A conflict is a prompt to inspect the quote. A suggested paper is never added as a source automatically.

## Pipeline

```mermaid
flowchart LR
    A[Local essay] --> B[Parse citations]
    B -->|Reference metadata| C[Research indexes]
    C --> D[DOI-checked XML or title-checked PDF]
    C --> E[Abstract fallback]
    D --> F[Page and sentence index]
    E --> F
    F --> G[Overlap and BM25 rank fusion]
    G --> H[MiniLM shortlist]
    H --> I[Local NLI and consistency checks]
    I --> J[Verdict and verbatim excerpts]
    B -->|Uncited| K[Edit keywords locally]
    K -->|Explicit search| L[Discover suggestions]
```

Ranking uses binary term frequency and per-paper document frequencies. The top overlap result stays in the shortlist. Reciprocal rank fusion selects alternatives before embedding. Deep mode can also inspect adjacent sentences from one abstract when each contributes different query terms. Passage scores never count as proof on their own. Partial support requires a literal match for one independent clause in a two-part sentence under review.

## Results from this revision series

| Test | What it measured | Result |
| --- | --- | --- |
| Known PMC fixtures | Browser extraction from downloaded XML, excluding abstracts | 306/306 bodies parsed, 612/612 claims had candidates, 601 had lexical hits |
| SciFact dev | Complete annotated evidence set among first five distinct sentence IDs within the cited abstract | 185/209 before fusion, 187/209 after |
| SciFact dev | Same metric at ten | 205/209 both versions |
| final20 | Deep support recall before and after fusion | 19/20 both times, zero false supports in 20, 12 conflict flags |
| holdout20 | Deep support recall in another regression batch | 16/20, zero false supports in 20, 9 conflict flags |
| Psychology exercise | Three abstracts, 12 claims | Zero supports, 2 conflict flags, 6 reviews, 4 insufficient evidence |

The 306 papers were selected from known PMC identifiers. Fetching XML in Python bypasses browser availability constraints for the benchmark only. This does not estimate open-web retrieval. Repository claims are manually constructed, previously tested and not independently adjudicated. The two 20-paper batches had 35 correct supports and 21 useful conflict flags across 80 claims. Counting flags as decisions gives 70% agreement. The other 24 abstained. Zero false supports in 40 negatives does not establish a rate below 1%.

### Independent abstract labels

SciFact dev provided 209 labelled claim–paper pairs across 182 abstracts. Training measurements excluded papers cited in dev. Retrieval scoring uses one sentence per page to trace annotated sentence IDs. A hit requires every sentence of at least one annotated rationale. No neutral examples are included in these pair tests.

A fixed random sample of 40 dev pairs at revision 8037455 contained 23 supports and 17 contradictions. Abstentions count against agreement. Timings include worker initialization on one Chrome installation and are not portable.

| Model | True supports | False supports | Correct conflict flags | Incorrect flags | Abstentions | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MobileBERT CPU | 1 | 0 | 2 | 1 | 36 | 20.2 |
| DeBERTa base CPU | 5 | 0 | 3 | 3 | 29 | 103.2 |

Deep mode found more valid claims, at higher latency and with more mistaken flags. Neither achieved reliable verification. No 90% accuracy claim is warranted. The sample is now a development diagnostic. Future evaluations need an untouched, independently annotated full-paper test set and explicit neutral examples.

## Reproduction

Build the workspace following the README. Install Chrome, Playwright and httpx. Extract the [SciFact release](https://scifact.s3-us-west-2.amazonaws.com/release/latest/data.tar.gz) outside the repository. Pass its data directory as DATA below. The body audit downloads hundreds of public XML files. Keep CACHE outside the repository.

```sh
python publish.py
node tests/evidence.mjs "$DATA" train
node tests/evidence.mjs "$DATA" dev
python tests/scifact.py "$DATA" wasm 40
python tests/scifact.py "$DATA" deep 40
python tests/body_audit.py "$CACHE"
python tests/fullpapers.py --final20 --cache "$CACHE"
python tests/fullpapers.py --holdout20 --cache "$CACHE"
python tests/live_research.py --qwen
python tests/browser.py
python tests/browser.py --firefox
python tests/keyboard.py
```

Firefox and WebKit require their Playwright browsers. Chrome generates the PDF fixture for all engines. Review scores by field in the full-paper output. Keep failed lookups, segmentation failures and abstentions in the denominator. For contributions, include a minimal regression, a counterexample that should stay unverified, and the exact command and dataset used. Never commit private essays, cached models or corpus files.
