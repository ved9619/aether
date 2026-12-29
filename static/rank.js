// The same scoring rules as experiment.py, applied to a visitor's own query.
function createRanker({ papers, stop }) {
  const ignored = new Set(stop),
    df = new Map(),
    n = papers.length;
  const lengths = papers.map(({ terms }) => {
    for (const t of Object.keys(terms)) df.set(t, (df.get(t) || 0) + 1);
    return Object.values(terms).reduce((a, b) => a + b, 0);
  });
  const avg = lengths.reduce((a, b) => a + b, 0) / n;
  const weight = (t) => Math.log((n + 1) / (1 + (df.get(t) || 0))) + 1;
  const norms = papers.map(
    ({ terms }) =>
      Math.sqrt(
        Object.entries(terms).reduce(
          (s, [t, f]) => s + (weight(t) * f) ** 2,
          0,
        ),
      ) || 1,
  );
  return (text) => {
    const query = [
      ...new Set(
        (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter(
          (t) => t.length > 1 && !ignored.has(t),
        ),
      ),
    ].sort();
    const norm = Math.sqrt(query.reduce((s, t) => s + weight(t) ** 2, 0)) || 1;
    const rows = papers.map(({ terms, id, title, year }, i) => {
      const matches = query.filter((t) => Object.hasOwn(terms, t));
      const k = 1.2 * (0.25 + (0.75 * lengths[i]) / avg);
      const BM25 = matches.reduce(
        (s, t) =>
          s +
          (Math.log(1 + (n - df.get(t) + 0.5) / (df.get(t) + 0.5)) *
            2.2 *
            terms[t]) /
            (terms[t] + k),
        0,
      );
      const cosine =
        matches.reduce((s, t) => s + weight(t) ** 2 * terms[t], 0) /
        (norms[i] * norm);
      return {
        id,
        title,
        year,
        complete: matches.length === query.length,
        matches: matches.map((t) => [t, terms[t]]),
        scores: { BM25, "TF-IDF": cosine, Overlap: matches.length },
        ranks: {},
      };
    });
    for (const key of ["BM25", "TF-IDF", "Overlap"]) {
      for (const row of rows)
        row.ranks[key] =
          1 +
          rows.filter((other) => other.scores[key] > row.scores[key]).length;
    }
    return rows;
  };
}
if (typeof module !== "undefined") module.exports = createRanker;
