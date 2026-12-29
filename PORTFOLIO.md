# Portfolio notes

## CV bullet

Built Aether, a FastAPI and SQLite research dashboard comparing BM25, TF-IDF and token overlap across 40 arXiv papers, with live progress, 2,000 paired bootstrap resamples and independently replayable Python experiments.

## Interview prompts

- Why average over tied ranks? Otherwise the order of papers returned by the API could determine the winner.
- Why resample pairs? Each ranker sees the same query. Subtracting within each query preserves that pairing.
- What would improve the study? Evaluate on human relevance judgments, freeze a separate test set, and compare against a dense retrieval baseline.
- What would change for deployment? Add authentication, durable jobs, request limits and isolated workers before accepting public traffic.

Explain your own contributions and AI assistance accurately. Run a new study and inspect its failure cases before presenting it.
