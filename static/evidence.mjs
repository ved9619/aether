import { paperLink } from "./library.mjs";
const stop = new Set(
  "an a as at be by do does did for from is has have how it its of on the this these that those was were are and or with in into about what which when who where will would why to can could paper study papers please summarize compare explain authors describe their main they work using used methods".split(
    " ",
  ),
);
const tokens = (text) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(
    (t) => t.length > 1 && !stop.has(t),
  );
function chunks(text) {
  const out = [];
  for (let start = 0; start < text.length; ) {
    let end = Math.min(start + 680, text.length);
    if (end < text.length) {
      let last = text.lastIndexOf(". ", end);
      if (last - start < 300) last = text.lastIndexOf(" ", end);
      if (last > start + 300) end = last + 1;
    }
    out.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    const next = text.indexOf(" ", end - 90);
    start = next > start && next < end ? next + 1 : end;
  }
  return out;
}
export function retrieve(sources, question) {
  const prompt = question
    .trim()
    .replace(/[?.!]+$/, "")
    .toLowerCase();
  const general = [
    "compare methods",
    "what limitations are reported",
    "compare the main findings",
  ].includes(prompt);
  const keys = general
    ? []
    : [...new Set(tokens(question))]
        .filter(
          (k) =>
            ![
              "findings",
              "results",
              "key",
              "overview",
              "limitations",
              "conclusions",
            ].includes(k),
        )
        .slice(0, 24);
  const overview =
    /\b(summari[sz]e|overview|main findings|key findings|compare|methods|limitations|conclusions)\b/i.test(
      question,
    );
  const candidates = [];
  for (const source of sources) {
    if (source.excluded) continue;
    source.pages.forEach((page, i) => {
      for (const text of chunks(page)) {
        if (!text) continue;
        const words = tokens(text);
        const cue = /limitation/i.test(question)
          ? /limitations?|weakness|caveat/i
          : /method/i.test(question)
            ? /methods?|procedure|methodology/i
            : /findings|results|conclusions/i.test(question)
              ? /results?|conclusions?|found|findings?|demonstrate/i
              : /abstract|summary/i;
        const score = keys.reduce(
          (sum, k) =>
            sum +
            Math.min(
              3,
              words.filter(
                (w) =>
                  w === k ||
                  (k.length > 4 && w.startsWith(k.replace(/s$/, ""))),
              ).length,
            ),
          0,
        );
        if (!score && !(overview && keys.length === 0)) continue;
        candidates.push({
          id: source.id,
          title: source.title,
          page: source.file ? i + 1 : 0,
          text,
          score: score + (overview && cue.test(text) ? 0.5 : 0),
        });
      }
    });
  }
  candidates.sort((a, b) => b.score - a.score);
  const first = new Map();
  for (const c of candidates) if (!first.has(c.id)) first.set(c.id, c);
  const selected = [...first.values()].slice(0, 4);
  for (const c of candidates) {
    if (selected.length >= 4) break;
    if (
      !selected.includes(c) &&
      !selected.some((x) => x.page === c.page && x.id === c.id)
    )
      selected.push(c);
  }
  return selected.map(({ score, ...c }) => c);
}
export function citation(hit) {
  return hit.title + " · " + (hit.page ? "p. " + hit.page : "abstract");
}
export function markdown(p) {
  const text = ["# " + p.name, p.notes, "## Sources"];
  for (const s of p.sources)
    text.push(
      "### " + s.title,
      s.year ? paperLink(s) : "",
      [s.status, s.tags].filter(Boolean).join(" · "),
      s.note,
    );
  text.push("## Research questions");
  for (const h of p.history) {
    text.push(
      "### " + h.question,
      h.answer
        ? "AI draft — check against the passages below.\n\n" + h.answer
        : "",
    );
    for (const [i, e] of h.hits.entries())
      text.push(
        "[" +
          (i + 1) +
          "] " +
          citation(e) +
          "\n\n> " +
          e.text.replaceAll("\n", "\n> "),
      );
  }
  return text.filter(Boolean).join("\n\n");
}
