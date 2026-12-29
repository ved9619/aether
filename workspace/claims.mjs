// Keep the evidence verbatim. Normalization is only for retrieval.
const stop = new Set(
  "a an the to of and or for it as is was were at in by from with on are have has had that this these there using study paper showed found results after".split(
    " ",
  ),
);
const words = (text) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
      .filter((x) => !stop.has(x))
      .map((x) => (x.length > 4 ? x.replace(/s$/, "") : x)),
  );
const normalize = (t) =>
  t
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/, "")
    .trim();
const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "sentence" })
    : null;
function sentences(text) {
  return text
    .split(/\n+/)
    .flatMap((line) =>
      segmenter
        ? Array.from(segmenter.segment(line), (s) => s.segment)
        : line.split(/(?<=[.!?])\s+/),
    )
    .map((x) => x.trim())
    .filter(Boolean);
}
export function indexSources(sources) {
  const rows = [];
  sources.forEach((s, i) =>
    s.pages.forEach((page, n) => {
      for (const line of sentences(page)) {
        for (let start = 0; start < line.length; start += 600) {
          const text = line.slice(start, start + 660);
          rows.push({
            text,
            source: i,
            page: n + 1,
            keys: words(text),
            fragment: line.length > 660,
          });
          if (start + 660 >= line.length) break;
        }
      }
    }),
  );
  return rows;
}
export function splitEssay(text) {
  return sentences(
    text
      .trim()
      .replace(/([.!?])\s+(\[[\d,\s–-]+\])(?=\s|$)/g, " $2$1")
      .split(/^\s*(?:references|bibliography|works cited)\s*:?\s*$/im)[0],
  );
}
export function findClaim(raw, rows, sources) {
  const refs = [...raw.matchAll(/\[([\d,\s–-]+)\]/g)];
  const ids = refs.flatMap((m) =>
    m[1].split(",").flatMap((part) => {
      const [a, b] = part.split(/[–-]/).map(Number);
      if (b !== undefined && (b < a || b - a > sources.length)) return [-1];
      return Array.from({ length: (b ?? a) - a + 1 }, (_, n) =>
        sources.findIndex((s, i) => (s.number ?? i + 1) === a + n),
      );
    }),
  );
  const authorRefs = [...raw.matchAll(/\(([^()]*?\b(?:19|20)\d{2}[a-z]?)\)/gi)];
  for (const ref of authorRefs) {
    for (const part of ref[1].split(";")) {
      const year = part.match(/\d{4}/)?.[0];
      const author = /^\d{4}[a-z]?$/i.test(part.trim())
        ? raw
            .slice(0, ref.index)
            .trim()
            .replace(/ et al\.$/i, "")
            .split(/\s+/)
            .at(-1) || ""
        : part;
      const candidates = sources
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => {
          const family = s.authors?.[0]?.split(",")[0]?.split(" ").at(-1);
          return (
            family &&
            String(s.year) === year &&
            words(author).has([...words(family)][0])
          );
        });
      ids.push(candidates.length === 1 ? candidates[0].i : -1);
    }
  }
  const clean = [...refs, ...authorRefs]
    .reduce((t, m) => t.replace(m[0], ""), raw)
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
  const keys = words(clean);
  const base = { raw, clean, hits: [], multiple: new Set(ids).size > 1 };
  if (ids.some((i) => !sources[i]))
    return {
      ...base,
      reason:
        "Citation could not be mapped. Check the source numbers or author and year.",
    };
  const blocked = ids.map((i) => sources[i]).find((s) => s.issue);
  if (blocked)
    return {
      ...base,
      reason: "Reference [" + blocked.number + "] · " + blocked.issue,
    };
  base.uncited = !ids.length && sources.some((s) => s.auto);
  if (keys.size < 2 || clean.length > 650)
    return {
      ...base,
      reason: "Use a complete, shorter sentence for this check.",
    };
  const hits = [];
  for (const row of rows) {
    if (ids.length && !ids.includes(row.source)) continue;
    let common = 0;
    for (const k of keys) if (row.keys.has(k)) common++;
    const exact = !row.fragment && normalize(row.text) === normalize(clean);
    const coverage = common / keys.size;
    if (!exact && (common < 2 || coverage < 0.25)) continue;
    const { text, source, page, fragment } = row;
    hits.push({
      source,
      page,
      text,
      exact,
      coverage,
      fragment,
      score: exact ? 2 : coverage + (0.2 * common) / row.keys.size,
    });
  }
  hits.sort((a, b) => b.score - a.score);
  return {
    ...base,
    hits: hits.slice(0, 3),
    reason: hits.length
      ? ""
      : "No close passage in the selected text. Check the source or try its full text.",
  };
}
export function verdict(claim) {
  if (!claim.hits.length) return { level: "missing", reason: claim.reason };
  const best = claim.hits[0];
  const unsure = (reason) => ({ level: "review", reason });
  if (claim.uncited)
    return unsure(
      "No mapped citation. These passages are suggestions from your bibliography.",
    );
  if (claim.multiple)
    return unsure("Several references cited. Review each source separately.");
  if (best.exact)
    return {
      level: "match",
      reason: "Same sentence in the source. Check the surrounding context.",
    };
  const numbers = (t) => t.match(/[-+]?\d+(?:[.,]\d+)*%?/g) || [];
  const neg = (t) =>
    /\b(no|never|not|without|neither|none|cannot|failed to)\b|n['’]t\b/i.test(
      t,
    );
  const mismatch = numbers(claim.clean).some(
    (n) => !numbers(best.text).includes(n),
  );
  if (mismatch)
    return unsure("A number or percentage differs from the closest passage.");
  if (neg(claim.clean) !== neg(best.text))
    return unsure(
      "Negation differs. Check whether the claim reverses the finding.",
    );
  if (best.contradiction >= 0.85)
    return {
      level: "conflict",
      reason:
        "Local AI flagged a possible contradiction. Read both passages carefully.",
    };
  if (
    best.support >= 0.9 &&
    best.coverage >= 0.55 &&
    !best.fragment &&
    !claim.hits.some((h) => h.contradiction >= 0.7)
  )
    return {
      level: "match",
      reason:
        "Local AI found likely support in the first passage. Verify before citing.",
    };
  return unsure(
    best.support == null
      ? "Related wording found. Compare the source with your claim."
      : "The model and text overlap do not establish clear support.",
  );
}
